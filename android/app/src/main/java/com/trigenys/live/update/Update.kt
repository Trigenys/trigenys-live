package com.trigenys.live.update

import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONException
import org.json.JSONObject

/** Une version publiée : décrite par `latest.json`, produit par le workflow de release. */
data class UpdateInfo(
    val versionCode: Int,
    val versionName: String,
    val apkUrl: String,
    val sha256: String,
    val notes: String,
)

sealed interface UpdateCheck {
    data object UpToDate : UpdateCheck
    data class Available(val info: UpdateInfo) : UpdateCheck
    data class Failed(val reason: String) : UpdateCheck
}

interface UpdateSource {
    suspend fun check(installedVersionCode: Int): UpdateCheck

    /** Télécharge l'APK et refuse tout fichier dont l'empreinte SHA-256 diffère de celle annoncée. */
    suspend fun download(info: UpdateInfo, onProgress: (Float) -> Unit): File
}

private val HEX64 = Regex("[0-9a-fA-F]{64}")

/** Manifeste invalide ou non https : une erreur, jamais une version à moitié lue. */
fun parseManifest(json: String): UpdateInfo {
    val o = try { JSONObject(json) } catch (e: JSONException) { throw IOException("Manifeste illisible") }
    val url = o.optString("apkUrl")
    val sha = o.optString("sha256")
    val code = o.optInt("versionCode", -1)
    if (code < 1 || !url.startsWith("https://") || !HEX64.matches(sha)) throw IOException("Manifeste invalide")
    return UpdateInfo(code, o.optString("versionName", code.toString()), url, sha.lowercase(), o.optString("notes"))
}

fun sha256Hex(file: File): String {
    val md = MessageDigest.getInstance("SHA-256")
    file.inputStream().use { input ->
        val buf = ByteArray(64 * 1024)
        while (true) { val n = input.read(buf); if (n < 0) break; md.update(buf, 0, n) }
    }
    return md.digest().joinToString("") { "%02x".format(it) }
}

/** Manifestes https, dans l'ordre de `BuildConfig.UPDATE_MIRRORS` (séparés par `;` ou des blancs). */
fun parseMirrors(spec: String): List<String> =
    spec.split(';', ' ', '\n', '\t').map { it.trim() }.filter { it.startsWith("https://") }.distinct()

/**
 * APK à essayer : celui du manifeste, puis le même nom de fichier à côté des manifestes des autres
 * miroirs. Le SHA-256 du manifeste reste la seule garantie d'intégrité, quel que soit le miroir.
 */
fun apkCandidates(info: UpdateInfo, manifests: List<String>): List<String> {
    val name = info.apkUrl.substringAfterLast('/')
    return (listOf(info.apkUrl) + manifests.map { it.substringBeforeLast('/') + "/" + name }).distinct()
}

class HttpUpdateSource(private val manifests: List<String>, private val dir: File) : UpdateSource {

    override suspend fun check(installedVersionCode: Int): UpdateCheck = withContext(Dispatchers.IO) {
        for (url in manifests) {
            val info = try {
                parseManifest(open(url).inputStream.bufferedReader().use { it.readText() })
            } catch (e: IOException) {
                continue
            }
            return@withContext if (info.versionCode > installedVersionCode) UpdateCheck.Available(info) else UpdateCheck.UpToDate
        }
        UpdateCheck.Failed("Impossible de joindre le serveur de mises à jour.")
    }

    override suspend fun download(info: UpdateInfo, onProgress: (Float) -> Unit): File = withContext(Dispatchers.IO) {
        dir.mkdirs()
        dir.listFiles()?.forEach { it.delete() }
        val out = File(dir, "prisme-${info.versionName}.apk")
        var last: IOException = IOException("Aucun miroir disponible.")
        for (url in apkCandidates(info, manifests)) {
            try {
                fetch(url, out, onProgress)
                if (sha256Hex(out) == info.sha256) return@withContext out
                last = IOException("Fichier corrompu : l'empreinte ne correspond pas, installation annulée.")
            } catch (e: IOException) {
                last = IOException("Échec du téléchargement.", e)
            }
            out.delete()
        }
        throw last
    }

    private fun fetch(url: String, out: File, onProgress: (Float) -> Unit) {
        val conn = open(url)
        val total = conn.contentLengthLong
        var done = 0L
        conn.inputStream.use { input ->
            out.outputStream().use { sink ->
                val buf = ByteArray(64 * 1024)
                while (true) {
                    val n = input.read(buf)
                    if (n < 0) break
                    sink.write(buf, 0, n)
                    done += n
                    if (total > 0) onProgress(done.toFloat() / total)
                }
            }
        }
    }

    private fun open(url: String): HttpURLConnection {
        val c = URL(url).openConnection() as HttpURLConnection
        c.connectTimeout = 15_000
        c.readTimeout = 30_000
        if (c.responseCode !in 200..299) { c.disconnect(); throw IOException("HTTP ${c.responseCode}") }
        return c
    }
}

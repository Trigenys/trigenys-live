package com.trigenys.live.update

import android.content.pm.PackageInstaller
import com.sun.net.httpserver.HttpServer
import java.io.File
import java.io.IOException
import java.net.InetSocketAddress
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.assertThrows
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class UpdateTest {
    private val sha = "a".repeat(64)
    private fun json(url: String = "https://x.test/p.apk", s: String = sha, code: Int = 5) =
        """{"versionCode":$code,"versionName":"0.5.0","apkUrl":"$url","sha256":"$s","notes":"n"}"""

    @Test
    fun parsesValidManifest() {
        val i = parseManifest(json())
        assertEquals(5, i.versionCode)
        assertEquals("0.5.0", i.versionName)
    }

    @Test
    fun rejectsNonHttpsShortHashAndGarbage() {
        assertThrows(IOException::class.java) { parseManifest(json(url = "http://x.test/p.apk")) }
        assertThrows(IOException::class.java) { parseManifest(json(s = "abc")) }
        assertThrows(IOException::class.java) { parseManifest(json(code = 0)) }
        assertThrows(IOException::class.java) { parseManifest("pas du json") }
    }

    @Test
    fun hashesFileContent() {
        val f = File.createTempFile("apk", ".bin").apply { writeText("abc"); deleteOnExit() }
        assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", sha256Hex(f))
    }

    @Test
    fun mirrorsKeepHttpsInOrder() {
        assertEquals(
            listOf("https://a.test/r/latest.json", "https://b.test/latest.json"),
            parseMirrors(" https://a.test/r/latest.json ; http://x.test/latest.json;https://b.test/latest.json;https://a.test/r/latest.json"),
        )
    }

    @Test
    fun apkFallsBackToSameFileOnOtherMirrors() {
        val info = parseManifest(json(url = "https://a.test/r/Prisme-v0.5.0.apk"))
        assertEquals(
            listOf("https://a.test/r/Prisme-v0.5.0.apk", "https://b.test/dl/Prisme-v0.5.0.apk"),
            apkCandidates(info, listOf("https://a.test/r/latest.json", "https://b.test/dl/latest.json")),
        )
    }

    @Test
    fun checkAndDownloadSkipDeadMirror() = runBlocking {
        val apk = "apk-bytes".toByteArray()
        val f = File.createTempFile("apk", ".bin").apply { writeBytes(apk); deleteOnExit() }
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        val base = "http://127.0.0.1:${server.address.port}"
        val manifest = """{"versionCode":7,"versionName":"0.7.0","apkUrl":"https://127.0.0.1:1/Prisme.apk","sha256":"${sha256Hex(f)}"}"""
        server.createContext("/") { ex ->
            val body = when (ex.requestURI.path) {
                "/good/latest.json" -> manifest.toByteArray()
                "/good/Prisme.apk" -> apk
                else -> null
            }
            ex.sendResponseHeaders(if (body == null) 404 else 200, body?.size?.toLong() ?: -1)
            body?.let { ex.responseBody.write(it) }
            ex.close()
        }
        server.start()
        try {
            val dir = File.createTempFile("upd", "").apply { delete(); mkdirs(); deleteOnExit() }
            val source = HttpUpdateSource(listOf("$base/dead/latest.json", "$base/good/latest.json"), dir)
            val r = source.check(installedVersionCode = 6)
            assertTrue(r is UpdateCheck.Available)
            // L'APK annoncé (port fermé) échoue, le même fichier sur le miroir vivant passe le SHA-256.
            val got = source.download((r as UpdateCheck.Available).info) {}
            assertEquals(apk.toList(), got.readBytes().toList())
            assertEquals(UpdateCheck.UpToDate, source.check(installedVersionCode = 7))
        } finally {
            server.stop(0)
        }
    }

    @Test
    fun installStatusMessages() {
        assertNull(SessionInstaller.failureMessage(PackageInstaller.STATUS_SUCCESS))
        assertNull(SessionInstaller.failureMessage(PackageInstaller.STATUS_PENDING_USER_ACTION))
        assertEquals("Installation annulée.", SessionInstaller.failureMessage(PackageInstaller.STATUS_FAILURE_ABORTED))
        assertTrue(SessionInstaller.failureMessage(PackageInstaller.STATUS_FAILURE_CONFLICT)!!.contains("signature"))
    }
}

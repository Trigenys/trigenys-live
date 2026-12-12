package com.trigenys.live.netlogger

import java.io.File
import java.io.Writer

/** Place totale des journaux sur l'appareil. À recalibrer avec les traces netlogger (volume réel par heure). */
const val MAX_TOTAL_BYTES = 20L * 1024 * 1024

/** Plafond d'une séance (environ 3 h à 1,6 Mo/h) : au-delà, la séance n'écrit plus rien. */
const val MAX_SESSION_BYTES = 5L * 1024 * 1024

/**
 * Stockage local borné : un fichier `netlog-NNNNNN.tsv` par séance de lecture. À l'ouverture d'une séance, les plus
 * anciens fichiers sont supprimés jusqu'à laisser la place d'une séance pleine, si bien que le total ne dépasse
 * jamais [maxTotal]. Aucun envoi réseau.
 */
class NetLogStore(
    private val dir: File,
    private val maxTotal: Long = MAX_TOTAL_BYTES,
    private val maxSession: Long = MAX_SESSION_BYTES,
) {
    init {
        require(maxSession <= maxTotal) { "une séance doit tenir dans la place totale" }
    }

    /** Journaux du plus ancien au plus récent. */
    fun files(): List<File> =
        dir.listFiles { f -> NAME.matches(f.name) }?.sortedBy { it.name }.orEmpty()

    fun openSession(): Writer {
        dir.mkdirs()
        val existing = files()
        var total = existing.sumOf { it.length() }
        for (f in existing) {
            if (total + maxSession <= maxTotal) break
            total -= f.length()
            f.delete()
        }
        val next = (existing.lastOrNull()?.let { NAME.find(it.name)!!.groupValues[1].toInt() } ?: 0) + 1
        return CappedWriter(File(dir, "netlog-%06d.tsv".format(next)).bufferedWriter(), maxSession)
    }

    private companion object {
        val NAME = Regex("""netlog-(\d{6})\.tsv""")
    }
}

/** Écrit tant que le plafond n'est pas atteint, puis ignore la suite (fichiers en ASCII : caractères = octets). */
private class CappedWriter(private val inner: Writer, private val max: Long) : Writer() {
    private var written = 0L

    override fun write(cbuf: CharArray, off: Int, len: Int) {
        if (written + len > max) return
        inner.write(cbuf, off, len)
        written += len
    }

    override fun flush() = inner.flush()
    override fun close() = inner.close()
}

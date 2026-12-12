package com.trigenys.live.netlogger

import java.io.Writer
import java.util.Locale

/** Réseau actif au moment de la mesure : `wifi`, `cell_<MCC-MNC>`, `ethernet`… et force du signal si lisible sans permission. */
data class NetInfo(val reseau: String, val signalDbm: Int?)

/** Durée d'une fenêtre de mesure. */
const val WINDOW_S = 0.1

/** Fenêtres entre deux lectures du réseau (1 s : lecture système, inutile à 10 Hz). */
const val NET_REFRESH_WINDOWS = 10

/** Lignes écrites entre deux vidages sur disque (1 s de mesures). */
const val FLUSH_EVERY_LINES = 10

const val HEADER = "# netlogger v1\tt_s\tmbit_s\toctets\tactif_s\tttfb_ms\tcoupure_s\treseau\tsignal_dbm\n"

/**
 * Journal réseau d'une séance de lecture : une ligne par fenêtre de 100 ms.
 *
 * Les deux premières colonnes (temps en s, débit en Mbit/s) sont le format de `rd/traces_reelles` : le fichier se
 * rejoue tel quel dans le simulateur (`real_trace`). Le débit est celui des octets reçus rapporté au temps où un
 * transfert était ouvert (`actif_s`) ; une fenêtre sans transfert reprend le dernier débit mesuré (`actif_s` = 0 permet
 * de les écarter). `ttfb_ms` : plus long délai requête → premier octet des segments dont le premier octet est arrivé
 * dans la fenêtre. `coupure_s` : temps mort signalé par le détecteur de coupures dans la fenêtre.
 *
 * Aucune donnée personnelle : ni identifiant d'appareil, ni position, ni adresse, ni URL. Les appels viennent de
 * plusieurs fils du lecteur, d'où la synchronisation.
 */
class NetLogger(
    private val out: Writer,
    private val startS: Double,
    algo: String? = null, // bras A/B de la séance (exo_default | v6), écrit dans l'en-tête
    private val network: () -> NetInfo,
) {
    private class Transfer(val requestS: Double, val segment: Boolean, var firstByte: Boolean = false)

    private val transfers = HashMap<Any, Transfer>()
    private var open = 0
    private var k = 0L
    private var mark = startS
    private var bytes = 0L
    private var activeS = 0.0
    private var ttfbMs: Double? = null
    private var outageS = 0.0
    private var lastMbps = 0.0
    private var net: NetInfo? = null
    private var netAt = 0L
    private var lines = 0
    private var closed = false

    init {
        out.write(HEADER)
        if (algo != null) out.write("# algo=$algo\n")
    }

    /** Requête envoyée (avant la connexion) : point de départ du délai jusqu'au premier octet. */
    @Synchronized
    fun onTransferInitializing(key: Any, nowS: Double, segment: Boolean) {
        advance(nowS)
        transfers[key] = Transfer(nowS, segment)
    }

    /** Réponse reçue : le transfert compte comme actif jusqu'à sa fin. */
    @Synchronized
    fun onTransferStart(key: Any, nowS: Double) {
        advance(nowS)
        open++
    }

    @Synchronized
    fun onBytes(key: Any, nowS: Double, n: Int) {
        advance(nowS)
        bytes += n
        val tr = transfers[key] ?: return
        if (!tr.firstByte) {
            tr.firstByte = true
            if (tr.segment) ttfbMs = maxOf(ttfbMs ?: 0.0, (nowS - tr.requestS) * 1000)
        }
    }

    @Synchronized
    fun onTransferEnd(key: Any, nowS: Double) {
        advance(nowS)
        if (open > 0) open--
        transfers.remove(key)
    }

    @Synchronized
    fun onOutage(nowS: Double, deadS: Double) {
        advance(nowS)
        outageS += deadS
    }

    /** Écrit la fenêtre en cours et ferme le fichier. Sans effet au second appel. */
    @Synchronized
    fun close(nowS: Double) {
        if (closed) return
        advance(nowS)
        if (activeS > 0 || bytes > 0 || outageS > 0) emit()
        closed = true
        out.close()
    }

    private fun windowEnd() = startS + (k + 1) * WINDOW_S

    private fun account(toS: Double) {
        if (open > 0 && toS > mark) activeS += toS - mark
        mark = maxOf(mark, toS)
    }

    private fun advance(nowS: Double) {
        if (closed) return
        while (nowS >= windowEnd()) {
            account(windowEnd())
            emit()
            k++
        }
        account(nowS)
    }

    private fun emit() {
        val t = k * WINDOW_S
        if (net == null || k - netAt >= NET_REFRESH_WINDOWS) {
            net = runCatching(network).getOrDefault(NetInfo("inconnu", null))
            netAt = k
        }
        if (activeS > 0) lastMbps = bytes * 8 / 1e6 / activeS
        val n = net!!
        out.write(
            String.format(
                Locale.ROOT, "%.1f\t%.3f\t%d\t%.3f\t%s\t%.2f\t%s\t%s\n",
                t, lastMbps, bytes, activeS, ttfbMs?.let { "%.0f".format(Locale.ROOT, it) } ?: "-", outageS,
                n.reseau.ifBlank { "inconnu" }.replace(Regex("\\s"), "_"), n.signalDbm?.toString() ?: "-",
            ),
        )
        if (++lines % FLUSH_EVERY_LINES == 0) out.flush()
        bytes = 0
        activeS = 0.0
        ttfbMs = null
        outageS = 0.0
    }
}

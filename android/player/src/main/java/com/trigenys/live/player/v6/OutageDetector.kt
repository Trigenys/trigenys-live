package com.trigenys.live.player.v6

/** Débit sous lequel un transfert est considéré à l'arrêt (kbit/s). À recalibrer avec les traces netlogger. */
const val OUTAGE_THRESHOLD_KBPS = 50.0

/** Fenêtre glissante d'observation d'une panne (s). À recalibrer avec les traces netlogger. */
const val OUTAGE_WINDOW_S = 1.0

/**
 * Détecte les pannes pendant un transfert à partir des arrivées d'octets : un intervalle d'au moins
 * [OUTAGE_WINDOW_S] dont le débit moyen reste sous [OUTAGE_THRESHOLD_KBPS] est un temps mort ; le cumul est
 * signalé au premier intervalle qui repart normalement (même convention que `dead` du simulateur Python).
 * Pur (l'horloge est passée en argument) ; appelé depuis le fil de chargement, un transfert à la fois.
 */
class OutageDetector(private val onOutage: (nowS: Double, deadS: Double) -> Unit) {
    private var last: Double? = null
    private var dead = 0.0

    fun onTransferStart(nowS: Double) {
        last = nowS
        dead = 0.0
    }

    fun onBytes(nowS: Double, bytes: Int) {
        val prev = last ?: return
        last = nowS
        val dt = nowS - prev
        if (dt <= 0) return
        val kbps = bytes * 8 / 1000.0 / dt
        if (dt >= OUTAGE_WINDOW_S && kbps < OUTAGE_THRESHOLD_KBPS) {
            dead += dt
        } else if (dead > 0) {
            onOutage(nowS, dead)
            dead = 0.0
        }
    }

    /** Fin de transfert : une panne en cours est signalée avec le temps mort cumulé. */
    fun onTransferEnd(nowS: Double) {
        if (dead > 0) onOutage(nowS, dead)
        last = null
        dead = 0.0
    }
}

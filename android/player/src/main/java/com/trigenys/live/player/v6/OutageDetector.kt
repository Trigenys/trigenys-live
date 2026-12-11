package com.trigenys.live.player.v6

import kotlin.math.max
import kotlin.math.min

/** Débit sous lequel un transfert est considéré à l'arrêt (kbit/s). À recalibrer avec les traces netlogger. */
const val OUTAGE_THRESHOLD_KBPS = 50.0

/** Fenêtre glissante d'observation d'une panne (s). À recalibrer avec les traces netlogger. */
const val OUTAGE_WINDOW_S = 1.0

/**
 * Détecte les pannes pendant un transfert à partir des arrivées d'octets, sur une vraie fenêtre glissante de
 * [OUTAGE_WINDOW_S] : tant que les octets reçus sur la dernière fenêtre donnent moins de [OUTAGE_THRESHOLD_KBPS],
 * le transfert est en panne (un filet continu à 30 kbit/s en est une). Le temps mort est l'union des fenêtres lentes ;
 * il est signalé quand le débit repart ou que le transfert se termine (même convention que `dead` du simulateur).
 * Pur (l'horloge est passée en argument) ; appelé depuis le fil de chargement, un transfert à la fois.
 */
class OutageDetector(private val onOutage: (nowS: Double, deadS: Double) -> Unit) {
    private val window = ArrayDeque<Pair<Double, Int>>() // (instant d'arrivée, octets)
    private var start = 0.0
    private var last: Double? = null
    private var dead = 0.0
    private var covered = 0.0 // fin de la dernière période déjà comptée comme morte

    fun onTransferStart(nowS: Double) {
        window.clear()
        start = nowS
        last = nowS
        dead = 0.0
        covered = nowS
    }

    private fun kbps(bytes: Long) = bytes * 8 / 1000.0 / OUTAGE_WINDOW_S

    /** Parcourt [a, b) : entre deux arrivées, la fenêtre ne fait que se vider, par paliers aux sorties d'octets. */
    private fun advance(a: Double, b: Double) {
        var s = a
        while (s < b) {
            val live = window.filter { it.first + OUTAGE_WINDOW_S > s }
            val next = min(b, live.minOfOrNull { it.first + OUTAGE_WINDOW_S } ?: b)
            if (kbps(live.sumOf { it.second.toLong() }) < OUTAGE_THRESHOLD_KBPS) {
                val from = max(s, start + OUTAGE_WINDOW_S) // la fenêtre n'est évaluable qu'une fois pleine
                if (from < next) {
                    dead += max(0.0, next - max(from - OUTAGE_WINDOW_S, covered))
                    covered = max(covered, next)
                }
            }
            s = next
        }
    }

    fun onBytes(nowS: Double, bytes: Int) {
        val prev = last ?: return
        if (nowS > prev) advance(prev, nowS)
        window.addLast(nowS to bytes)
        while (window.isNotEmpty() && window.first().first + OUTAGE_WINDOW_S <= nowS) window.removeFirst()
        last = nowS
        if (dead > 0 && kbps(window.sumOf { it.second.toLong() }) >= OUTAGE_THRESHOLD_KBPS) {
            onOutage(nowS, dead)
            dead = 0.0
        }
    }

    /** Fin de transfert : une panne en cours est signalée avec le temps mort cumulé. */
    fun onTransferEnd(nowS: Double) {
        val prev = last ?: return
        if (nowS > prev) advance(prev, nowS)
        if (dead > 0) onOutage(nowS, dead)
        last = null
        dead = 0.0
        window.clear()
    }
}

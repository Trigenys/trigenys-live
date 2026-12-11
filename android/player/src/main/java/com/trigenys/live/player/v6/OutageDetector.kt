package com.trigenys.live.player.v6

import kotlin.math.max
import kotlin.math.min

/** Débit sous lequel un transfert est considéré à l'arrêt (kbit/s). À recalibrer avec les traces netlogger. */
const val OUTAGE_THRESHOLD_KBPS = 50.0

/** Fenêtre glissante d'observation d'une panne (s). À recalibrer avec les traces netlogger. */
const val OUTAGE_WINDOW_S = 1.0

/** Temps sans débit en deçà duquel un trou entre deux arrivées n'est pas compté (s). À recalibrer avec les traces netlogger. */
const val OUTAGE_GAP_MIN_S = 0.2

private const val SPAN_MIN_S = 0.1 // sous cette durée, le débit de la fenêtre n'est pas mesurable
private const val STEPS_KEPT = 10 // intervalles entre arrivées retenus pour la médiane du temps actif

/**
 * Détecte les pannes pendant un transfert à partir des arrivées d'octets ; le temps mort est le temps réel sans
 * débit suffisant (comme `dead` du simulateur Python : pas de débit < [OUTAGE_THRESHOLD_KBPS]) :
 * - trou entre deux arrivées (>= [OUTAGE_GAP_MIN_S] sans débit) : intervalle moins le temps actif, médiane des
 *   derniers intervalles entre arrivées (indépendante de la taille d'une rafale de rattrapage) ; la fenêtre
 *   n'intervient pas, elle retarderait la datation ;
 * - filet continu (arrivées rapprochées) : tout intervalle dont le débit instantané, ou celui de la dernière
 *   fenêtre de [OUTAGE_WINDOW_S], est sous le seuil ; la fenêtre sert à le détecter, pas à dater.
 * On ne remonte jamais avant la dernière arrivée. Le cumul est signalé quand le débit repart ou à la fin du
 * transfert. Pur (l'horloge est passée en argument) ; appelé depuis le fil de chargement, un transfert à la fois.
 */
class OutageDetector(private val onOutage: (nowS: Double, deadS: Double) -> Unit) {
    private val window = ArrayDeque<Pair<Double, Int>>() // (instant d'arrivée, octets)
    private val steps = ArrayDeque<Double>() // derniers intervalles entre arrivées (s)
    private var epoch = 0.0 // instant où le débit a repris après un trou : la fenêtre ne remonte pas avant
    private var start = 0.0
    private var last: Double? = null
    private var dead = 0.0
    private var rateAtLast: Double? = null // débit de la fenêtre à la dernière arrivée (kbit/s)

    fun onTransferStart(nowS: Double) {
        window.clear()
        steps.clear()
        start = nowS
        epoch = nowS
        last = nowS
        dead = 0.0
        rateAtLast = null
    }

    private fun median(xs: Collection<Double>): Double {
        val s = xs.sorted()
        return if (s.size % 2 == 1) s[s.size / 2] else (s[s.size / 2 - 1] + s[s.size / 2]) / 2
    }

    private fun kbps(bytes: Long, seconds: Double) = bytes * 8 / 1000.0 / seconds

    private fun windowRate(now: Double): Double? {
        val from = max(now - OUTAGE_WINDOW_S, epoch)
        val span = now - from
        if (span < SPAN_MIN_S) return null
        return kbps(window.sumOf { if (it.first > from) it.second.toLong() else 0L }, span)
    }

    fun onBytes(nowS: Double, bytes: Int) {
        val prev = last ?: return
        val dt = nowS - prev
        val before = rateAtLast
        if (dt <= 0) { // arrivées simultanées : pas d'intervalle à juger
            window.addLast(nowS to bytes)
            rateAtLast = windowRate(nowS)
            return
        }
        val inst = kbps(bytes.toLong(), dt)
        var wholeDead = false
        if (dt >= OUTAGE_GAP_MIN_S) {
            if (before != null && before >= OUTAGE_THRESHOLD_KBPS && steps.isNotEmpty()) {
                // pas d'arrivée habituel, pas la taille des octets : une rafale de rattrapage ne doit pas effacer le trou
                val active = min(dt, median(steps))
                if (dt - active >= OUTAGE_GAP_MIN_S) {
                    dead += dt - active
                    epoch = nowS - active
                }
            } else if (inst < OUTAGE_THRESHOLD_KBPS) {
                dead += dt
                wholeDead = true
            }
        }
        steps.addLast(dt)
        if (steps.size > STEPS_KEPT) steps.removeFirst()
        window.addLast(nowS to bytes)
        while (window.isNotEmpty() && window.first().first <= max(nowS - OUTAGE_WINDOW_S, epoch)) window.removeFirst()
        val now = windowRate(nowS)
        if (dt < OUTAGE_GAP_MIN_S && (inst < OUTAGE_THRESHOLD_KBPS || (now != null && now < OUTAGE_THRESHOLD_KBPS))) {
            dead += dt
            wholeDead = true
        }
        rateAtLast = now
        last = nowS
        if (dead > 0 && !wholeDead && now != null && now >= OUTAGE_THRESHOLD_KBPS) {
            onOutage(nowS, dead)
            dead = 0.0
        }
    }

    /** Fin de transfert : un silence d'au moins [OUTAGE_GAP_MIN_S] avant la fermeture compte ; la panne en cours est signalée. */
    fun onTransferEnd(nowS: Double) {
        val prev = last ?: return
        if (nowS - prev >= OUTAGE_GAP_MIN_S) dead += nowS - prev
        if (dead > 0) onOutage(nowS, dead)
        last = null
        dead = 0.0
        window.clear()
    }
}

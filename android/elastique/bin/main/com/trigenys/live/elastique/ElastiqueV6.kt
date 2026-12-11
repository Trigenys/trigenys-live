package com.trigenys.live.elastique

import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sqrt

/** Durée d'un segment HLS (s). */
const val SEG = 4.0

/** Échelle de qualités par défaut (kbit/s). */
val LADDER_PAR_DEFAUT: List<Int> = listOf(145, 365, 730, 1100, 2000, 3000)

private const val FLOOR = 12.0 // retard cible minimal (s)
private const val MAX_LATENCY = 60.0 // retard cible maximal (s)
private const val A_RISK = 30.0 // poids de la variabilité du débit dans le retard voulu
private const val CALM = 90.0 // s de calme avant de redescendre la cible
private const val TAU = 300.0 // s : constante de temps du poids des coupures
private const val RAMP = 0.02 // variation maximale de la vitesse (par s)
private const val UP_GAP = 8.0 // s minimum entre deux montées de qualité
private const val DOWN_MARGIN = 0.3
private const val K_SPEED = 0.01
private const val DEAD = 0.02
private const val GENTLE_SLOW = 0.96
private const val GENTLE_FAST = 1.04
private const val EMERGENCY = 0.92
private const val REPLACE_MARGIN = 1.5 // un segment n'est remplaçable qu'à 1,5 segment au moins de la tête de lecture

/** Segment du tampon : position de début (s) et débit de sa qualité (kbit/s). */
data class Segment(val start: Double, var r: Int)

/** Segment à remplacer et qualité de remplacement. */
data class Remplacement(val segment: Segment, val rate: Int)

/** Coupure mémorisée : poids (décroît avec l'âge) et durée (s). */
data class Coupure(val poids: Double, val duree: Double)

/** Mémoire d'une session sur un réseau, rejouée à la session suivante (poids divisés par 2, sauf reprise). */
data class Memoire(val target: Double, val gaps: List<Coupure>)

/**
 * Cœur de l'algorithme de lecture v6 (« direct élastique ») : sans lecteur, horloge, réseau ni stockage, tout est
 * passé en argument. Jumeau de `web/src/lib/elastique/coeur.ts` ; référence : `rd/simulateur_v6.py`
 * (cf. docs/algorithme/ALGORITHME_V6.md). Conformité : rd/conformite/vecteurs_v6.json. Non thread-safe.
 */
class ElastiqueV6(
    ladder: List<Int> = LADDER_PAR_DEFAUT,
    memoire: Memoire? = null,
    private val minGain: Int = 1,
    reprise: Boolean = false, // vrai : même session réseau, les poids ne sont pas divisés par 2
) {
    private var ladder: List<Int> = ladder

    private val samples = ArrayDeque<Double>() // seuls les 8 derniers servent (risque)
    private var fast: Double? = null
    private var slow: Double? = null
    private val stallTimes = mutableListOf<Double>()
    private var lastStall = -1e9
    private var calmSince = 0.0
    private var lastUp = -1e9
    private var rate = 1.0
    private var now = 0.0
    private val oldGaps: List<Coupure> =
        (memoire?.gaps ?: emptyList()).map { Coupure(if (reprise) it.poids else it.poids / 2, it.duree) }.filter { it.poids > 0.05 }
    private val newGaps = mutableListOf<Pair<Double, Double>>() // (instant, durée)

    /** Retard cible courant (s). */
    var target: Double = max(FLOOR, min(MAX_LATENCY, memoire?.target ?: FLOOR))
        private set

    /** Qualité du dernier choix (kbit/s), null avant le premier. */
    var cur: Int? = null
        private set

    fun startLatency(): Double = target

    fun observe(kbps: Double) {
        samples.addLast(kbps)
        if (samples.size > 8) samples.removeFirst()
        fast = fast?.let { 0.5 * kbps + 0.5 * it } ?: kbps
        slow = slow?.let { 0.1 * kbps + 0.9 * it } ?: kbps
    }

    fun onStall(t: Double) {
        stallTimes.add(t)
        lastStall = t
    }

    /** Coupure réseau (débit sous le seuil pendant un transfert), durée connue à la reprise. */
    fun onOutage(now: Double, seconds: Double) {
        this.now = now
        newGaps.add(now to seconds)
    }

    /** Forcer la qualité courante (hors choix). */
    fun setCur(r: Int) {
        cur = r
    }

    /**
     * Change l'échelle de qualités sans toucher à l'état réseau (estimation, échantillons, coupures, cible, montée) ;
     * la qualité courante est ramenée au palier valide le plus proche.
     */
    fun setLadder(kbps: List<Int>) {
        val next = kbps.distinct().sorted()
        require(next.isNotEmpty()) { "échelle vide" }
        ladder = next
        cur = cur?.let { c -> next.minByOrNull { abs(it - c) } }
    }

    /** Téléchargement abandonné : le débit observé alimente l'estimateur et on repasse au palier le plus bas. */
    fun onAbandon(speedKbps: Double) {
        observe(max(speedKbps, 1.0))
        cur = ladder.first()
    }

    private fun risk(): Double {
        if (samples.size < 3) return 0.3
        val m = samples.average()
        if (m <= 0) return 1.0
        val sd = sqrt(samples.sumOf { (it - m) * (it - m) } / samples.size)
        return (sd / m).coerceIn(0.0, 1.0)
    }

    fun estimate(): Double? {
        val f = fast ?: return null
        val s = slow ?: return null
        return min(f, s)
    }

    fun factor(buffer: Double): Double =
        (0.5 + 0.45 * ((buffer - SEG) / (4 * SEG)).coerceIn(0.0, 1.0)) * (1 - 0.25 * risk())

    private fun weightedGaps(): List<Coupure> =
        (oldGaps + newGaps.map { (tg, g) -> Coupure(exp(-(now - tg) / TAU), g) }).filter { it.poids > 0.05 }

    private fun gapNeed(): Double {
        val wg = weightedGaps()
        if (wg.isEmpty()) return 0.0
        val total = wg.sumOf { it.poids }
        if (total < 1.0) return 1.5 * wg.maxOf { it.duree }
        val m = wg.sumOf { it.poids * it.duree } / total
        val variance = wg.sumOf { it.poids * (it.duree - m).pow(2) } / total
        return m + 3 * sqrt(variance)
    }

    private fun snap(x: Double): Double = max(FLOOR, min(MAX_LATENCY, ceil(x)))

    /** Un segment vient d'être ajouté au tampon : met à jour le retard cible. */
    @Suppress("UNUSED_PARAMETER")
    fun onSegmentAppended(t: Double, buffer: Double, latency: Double) {
        now = t
        val recent = stallTimes.count { t - it < 180 }
        val need = gapNeed() + 2 * SEG + 1.0
        val wanted = snap(max(need, FLOOR + A_RISK * risk() + 15 * recent))
        if (wanted > target) {
            target = wanted
            calmSince = t
        } else if (wanted < target && t - lastStall > CALM && t - calmSince > CALM) {
            target = max(wanted, target - 1.0)
        }
    }

    private fun highestUnder(limit: Double): Int = ladder.lastOrNull { it <= limit } ?: ladder.first()

    private fun targetRate(buffer: Double): Int {
        val est = estimate() ?: return ladder.first()
        return highestUnder(factor(buffer) * est)
    }

    fun chooseBitrate(t: Double, buffer: Double, latency: Double): Int {
        now = t
        val est = estimate() ?: return ladder.first()
        val f = factor(buffer)
        var r = highestUnder(f * est)
        val c = cur
        if (c != null) {
            if (r > c) {
                val need = min(10.0, 0.75 * max(0.0, latency - SEG))
                if (buffer >= need && t - lastUp >= UP_GAP) {
                    r = ladder[ladder.indexOf(c) + 1]
                    lastUp = t
                } else {
                    r = c
                }
            } else if (r < c && buffer >= 2 * SEG && c <= (f + DOWN_MARGIN) * est) {
                r = c
            }
        }
        cur = r
        return r
    }

    /** Vrai si le téléchargement en cours ne finira pas avant que le tampon soit vide. */
    fun shouldAbandon(buffer: Double, remainingSeconds: Double): Boolean = remainingSeconds > buffer

    /** Segment du tampon à remplacer pendant une pause du direct (du plus proche au plus lointain), ou null. */
    @Suppress("UNUSED_PARAMETER")
    fun pickReplacement(t: Double, play: Double, segs: List<Segment>, buffer: Double): Remplacement? {
        val est = estimate() ?: return null
        val b = targetRate(buffer)
        for (seg in segs) {
            val ahead = seg.start - play
            if (ahead < REPLACE_MARGIN * SEG || ladder.indexOf(b) - ladder.indexOf(seg.r) < minGain) continue
            if (b * SEG / max(0.7 * est, 1.0) < ahead - SEG) return Remplacement(seg, b)
        }
        return null
    }

    /** Vitesse de lecture (rampe de 0,02/s) ; à appeler à chaque pas dt. */
    fun playbackRate(buffer: Double, latency: Double, dt: Double): Double {
        val want = if (buffer < 1.5 * SEG) {
            EMERGENCY
        } else {
            val err = latency - target
            when {
                abs(err) <= max(1.0, DEAD * target) -> 1.0
                err < 0 -> max(GENTLE_SLOW, 1 + K_SPEED * err)
                else -> min(GENTLE_FAST, 1 + K_SPEED * err)
            }
        }
        val step = RAMP * dt
        rate += max(-step, min(step, want - rate))
        return rate
    }

    fun memoryOut(): Memoire = Memoire(target, weightedGaps().takeLast(30))
}

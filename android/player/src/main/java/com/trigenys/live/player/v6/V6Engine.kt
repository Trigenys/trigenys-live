package com.trigenys.live.player.v6

import com.trigenys.live.elastique.ElastiqueV6
import com.trigenys.live.elastique.Memoire

/** Valeurs affichées par le panneau de débogage caché. */
data class V6Debug(
    val tierKbps: Int?,
    val estimateKbps: Int?,
    val targetS: Double,
    val speed: Float,
    val latencyS: Double,
    val bufferS: Double,
)

/**
 * Colle entre le cœur v6 (pur) et Media3 : tient le cœur, convertit les unités et les horloges, applique le
 * plafond d'économie de données comme palier maximal de l'échelle. Aucun type Media3 ici (testable en JVM).
 * Tous les accès passent par le verrou de l'instance : Media3 appelle depuis le fil de lecture, le fil de
 * chargement et le fil principal.
 */
class V6Engine(
    private val clockS: () -> Double,
    private val memory: Memoire? = null, // mémoire d'un réseau déjà connu (nouvelle session : poids divisés par 2)
    private val reprise: Boolean = false, // même session réseau qu'un lecteur précédent : poids gardés
    private val onDebug: (V6Debug) -> Unit = {},
) {
    private var tracks: List<Int> = emptyList()
    private var capKbps: Int? = null
    private var core: ElastiqueV6? = null
    private val t0 = clockS()
    private var lastSpeedAt: Double? = null
    private var speed = 1f
    private var lastDebugAt = -1e9
    private var latencyS = 0.0
    private var bufferS = 0.0

    private fun t() = clockS() - t0

    private fun ladder(): List<Int> {
        val sorted = tracks.distinct().sorted()
        val capped = capKbps?.let { c -> sorted.filter { it <= c } } ?: sorted
        return capped.ifEmpty { sorted.take(1) } // plafond sous le palier le plus bas : on garde le plus bas
    }

    /**
     * Nouvelle lecture (changement de chaîne) : le cœur est gardé tel quel, le réseau n'est pas oublié (estimation,
     * coupures, retard cible) ; seuls le pas de vitesse et la vitesse affichée repartent.
     */
    @Synchronized
    fun reset() {
        lastSpeedAt = null
        speed = 1f
    }

    @Synchronized
    fun setTracks(kbps: List<Int>) {
        if (kbps.sorted() == tracks.sorted()) return
        tracks = kbps
        rebuild()
    }

    @Synchronized
    fun setCap(kbps: Int?) {
        if (kbps == capKbps) return
        capKbps = kbps
        rebuild()
    }

    /** Nouvelle échelle (pistes ou plafond) : le cœur garde tout son état réseau, seule l'échelle change. */
    private fun rebuild() {
        if (tracks.isEmpty()) return
        core?.setLadder(ladder())
    }

    private fun core(): ElastiqueV6? = core ?: if (tracks.isEmpty()) null else ElastiqueV6(ladder(), memory, reprise = reprise).also { core = it }

    /** Mémoire à garder pour ce réseau ; null si le cœur n'a jamais tourné (rien appris). */
    @Synchronized
    fun memoryOut(): Memoire? = core?.memoryOut()

    /** Retard cible (s) que le lecteur doit viser. */
    @Synchronized
    fun targetLatencyS(): Double = core()?.target ?: memory?.target ?: ElastiqueV6().target

    @Synchronized
    fun onLiveStats(latency: Double, buffer: Double) {
        latencyS = latency
        bufferS = buffer
    }

    @Synchronized
    fun lowestKbps(): Int = ladder().firstOrNull() ?: 0

    /** Palier (kbit/s) pour le prochain segment. */
    @Synchronized
    fun choose(bufferS: Double): Int? {
        val c = core() ?: return null
        val r = c.chooseBitrate(t(), bufferS, latencyS)
        publish(force = true)
        return r
    }

    @Synchronized
    fun onSegmentAppended(bufferS: Double) {
        core()?.onSegmentAppended(t(), bufferS, latencyS)
    }

    /** Débit mesuré d'un segment terminé. */
    @Synchronized
    fun observe(kbps: Double) {
        core()?.observe(kbps)
    }

    @Synchronized
    fun onStall() {
        core()?.onStall(t())
    }

    @Synchronized
    fun onOutage(deadS: Double) {
        core()?.onOutage(t(), deadS)
    }

    @Synchronized
    fun shouldAbandon(bufferS: Double, remainingS: Double): Boolean = core()?.shouldAbandon(bufferS, remainingS) ?: false

    @Synchronized
    fun onAbandon(speedKbps: Double) {
        core()?.onAbandon(speedKbps)
    }

    /** Vitesse de lecture ; le pas `dt` est le temps écoulé depuis l'appel précédent (borné à 1 s). */
    @Synchronized
    fun playbackSpeed(latency: Double, buffer: Double): Float {
        latencyS = latency
        bufferS = buffer
        val c = core() ?: return 1f
        val now = t()
        val dt = (now - (lastSpeedAt ?: now)).coerceIn(0.0, 1.0)
        lastSpeedAt = now
        speed = c.playbackRate(buffer, latency, dt).toFloat()
        publish(force = false)
        return speed
    }

    private fun publish(force: Boolean) {
        val now = t()
        if (!force && now - lastDebugAt < 0.5) return
        lastDebugAt = now
        val c = core ?: return
        onDebug(V6Debug(c.cur, c.estimate()?.toInt(), c.target, speed, latencyS, bufferS))
    }
}

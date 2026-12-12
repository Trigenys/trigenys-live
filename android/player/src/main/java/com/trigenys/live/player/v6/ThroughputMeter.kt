package com.trigenys.live.player.v6

/** Sous cette durée, la seconde moitié est trop courte pour mesurer : on retombe sur le transfert entier (s). */
const val HALF_MIN_S = 0.05

private const val MAX_PENDING = 16

/**
 * Débit « en régime » d'un transfert : octets de la seconde moitié / durée de la seconde moitié (hors démarrage
 * lent de TCP), repli sur le transfert entier si cette moitié dure [HALF_MIN_S] ou moins (règle 3, comme le
 * simulateur Python). Les arrivées d'octets viennent du `TransferListener` ; le transfert est rattaché au chargement
 * par son URI. Pur et synchronisé : les arrivées viennent du fil de chargement, la réclamation du fil de lecture.
 */
class ThroughputMeter {
    private class Record(val start: Double) {
        val times = ArrayList<Double>()
        val cumulative = ArrayList<Long>()
        var end = start
    }

    private val open = HashMap<String, Record>()
    private val done = LinkedHashMap<String, Record>()

    @Synchronized
    fun onTransferStart(uri: String, nowS: Double) {
        open[uri] = Record(nowS)
    }

    @Synchronized
    fun onBytes(uri: String, nowS: Double, bytes: Int) {
        val r = open[uri] ?: return
        r.times.add(nowS)
        r.cumulative.add((r.cumulative.lastOrNull() ?: 0L) + bytes)
        r.end = nowS
    }

    @Synchronized
    fun onTransferEnd(uri: String, nowS: Double) {
        val r = open.remove(uri) ?: return
        r.end = maxOf(r.end, nowS)
        done[uri] = r
        while (done.size > MAX_PENDING) done.remove(done.keys.first()) // non réclamés : audio, manifestes…
    }

    /** Débit (kbit/s) du transfert terminé de cet URI, retiré de la file ; null s'il est inconnu ou vide. */
    @Synchronized
    fun claim(uri: String): Double? {
        val r = done.remove(uri) ?: return null
        val total = r.cumulative.lastOrNull() ?: return null
        if (total <= 0) return null
        val i = r.cumulative.indexOfFirst { it * 2 >= total } // premier point à mi-octets
        val dtHalf = r.end - r.times[i]
        if (dtHalf > HALF_MIN_S) return (total - r.cumulative[i]) * 8 / 1000.0 / dtHalf
        val dtAll = r.end - r.start
        return if (dtAll > 0) total * 8 / 1000.0 / dtAll else null
    }
}

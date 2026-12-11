package com.trigenys.live.elastique

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow

// Port du moteur `simulate()` de rd/simulateur_v6.py (connexion TCP simplifiée à démarrage lent, tampon par
// segment, abandon, remplacement). Sert uniquement à rejouer des traces complètes contre le cœur : code de test.

class Moteur(
    val rtt: Double, val dt: Double, val duration: Double, val live0: Double,
    val idleReset: Double, val cwnd0: Double, val lambda: Double, val stallPenalty: Double, val ladder: List<Int>,
)

class Resultat(val valeurs: Map<String, Double>)

private class Dl(val r: Int, var left: Double, val size: Double, var wait: Double, val t0: Double, val rep: Segment?) {
    var half: Double? = null
    var dead = 0.0
}

private class SegPlus(val seg: Segment, val lat: Double)

fun simuler(m: Moteur, st: ElastiqueV6, trace: List<Double>): Resultat {
    val dt = m.dt
    var t = 0.0
    var live = m.live0
    var segIdx = Math.floor((live - st.startLatency()) / SEG).toInt()
    var play = segIdx * SEG
    var downloadedEnd = play
    var playing = false
    var stalled = false
    var dl: Dl? = null
    var cwnd = m.cwnd0
    var lastActive = -1e9
    fun connStart(now: Double) { if (now - lastActive > m.idleReset) cwnd = m.cwnd0 }
    fun connRate(bw: Double): Double {
        val r = min(bw, cwnd / m.rtt)
        if (cwnd / m.rtt < bw) cwnd *= 2.0.pow(dt / m.rtt) else cwnd = min(cwnd, 2 * bw * m.rtt + m.cwnd0)
        return r
    }
    var stallTime = 0.0
    var stalls = 0
    var wasted = 0.0
    var total = 0.0
    var replaced = 0
    val segs = mutableListOf<SegPlus>()
    val lat = mutableListOf<Double>()
    fun nouveau(r: Int, rep: Segment?) = Dl(r, r * SEG, r * SEG, m.rtt, t, rep)

    while (t < m.duration) {
        val bw = trace[t.toInt()]
        val latency = live - play
        var buffer = downloadedEnd - play
        var d = dl
        if (d == null) {
            if (live >= (segIdx + 1) * SEG) {
                d = nouveau(st.chooseBitrate(t, buffer, latency), null)
                connStart(t)
            } else if (playing && !stalled && (t / dt).toInt() % 5 == 0) {
                val pick = st.pickReplacement(t, play, segs.map { it.seg }.filter { it.start >= play }, buffer)
                if (pick != null) {
                    d = nouveau(pick.rate, pick.segment)
                    connStart(t)
                }
            }
        } else {
            if (d.wait > 0) {
                d.wait -= dt
            } else {
                val got = connRate(bw)
                d.left -= got * dt
                total += got * dt
                if (d.half == null && d.left <= d.size / 2) d.half = t
                if (bw < 50) d.dead += dt
                else if (d.dead > 0) { st.onOutage(t, d.dead); d.dead = 0.0 }
            }
            lastActive = t
            val el = t - d.t0
            val low = m.ladder[0]
            val rep = d.rep
            var cur: Dl? = d
            if (rep != null) {
                if (rep.start - play < SEG) { wasted += d.size - d.left; cur = null }
            } else if (d.r > low && d.left > 0 && playing && el > 1.0) {
                val speed = (d.size - d.left) / max(el, 1e-6)
                if (st.shouldAbandon(buffer, d.left / max(speed, 1e-6))) {
                    st.onAbandon(speed)
                    wasted += d.size - d.left
                    cur = nouveau(low, null)
                    connStart(t)
                }
            }
            d = cur
            if (d != null && d.left <= 0) {
                val dur = max(t - d.t0, 1e-3)
                val h = d.half
                if (h != null && t - h > 0.05) st.observe(d.size / 2 / (t - h)) else st.observe(d.size / dur)
                val r2 = d.rep
                if (r2 != null) {
                    if (r2.start >= play) { wasted += r2.r * SEG; r2.r = d.r; replaced++ } else wasted += d.size
                } else {
                    segs.add(SegPlus(Segment(downloadedEnd, d.r), latency))
                    downloadedEnd += SEG
                    segIdx++
                    st.onSegmentAppended(t, downloadedEnd - play, latency)
                }
                d = null
            }
        }
        dl = d
        buffer = downloadedEnd - play
        if (!playing && buffer >= SEG) playing = true
        if (playing) {
            if (stalled) {
                stallTime += dt
                if (buffer >= min(SEG, 2.0)) stalled = false
            } else {
                val rate = st.playbackRate(buffer, latency, dt)
                if (rate * dt >= buffer) { play = downloadedEnd; stalled = true; stalls++; st.onStall(t) }
                else play += rate * dt
            }
            lat.add(live - play)
        }
        t += dt
        live += dt
    }
    var played = segs.filter { it.seg.start < play }
    if (played.isEmpty()) played = segs.take(1)
    val rs = played.map { it.seg.r }
    var qoe = rs.sumOf { it / 1000.0 }
    for (i in 1 until rs.size) qoe -= abs(rs[i] - rs[i - 1]) / 1000.0
    qoe -= m.stallPenalty * stallTime
    val n = max(1, rs.size)
    val latPen = played.sumOf { m.lambda * it.lat }
    var switches = 0
    for (i in 1 until rs.size) if (rs[i] != rs[i - 1]) switches++
    fun moy(xs: List<Double>) = if (xs.isEmpty()) 0.0 else xs.sum() / xs.size
    return Resultat(mapOf(
        "qoe_lat" to (qoe - latPen) / n, "qoe" to qoe / n, "stall_pct" to 100 * stallTime / m.duration,
        "stalls" to stalls.toDouble(), "bitrate" to moy(rs.map { it.toDouble() }), "switches" to switches.toDouble(),
        "latency" to moy(lat), "waste_pct" to 100 * wasted / max(total, 1.0), "replaced" to replaced.toDouble(),
    ))
}

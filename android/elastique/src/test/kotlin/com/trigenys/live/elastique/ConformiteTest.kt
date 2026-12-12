package com.trigenys.live.elastique

import java.io.File
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.double
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Rejoue rd/conformite/vecteurs_v6.json : décisions discrètes identiques, valeurs continues à 1e-9. */
class ConformiteTest {
    private val tol = 1e-9

    private fun lire(nom: String): JsonObject =
        Json.parseToJsonElement(File(System.getProperty("conformite.dir"), nom).readText()).jsonObject

    private fun proche(a: Double?, b: JsonElement, msg: String) {
        if (b is JsonNull || a == null) {
            assertTrue("$msg : $a != $b", a == null && b is JsonNull)
            return
        }
        val e = b.jsonPrimitive.double
        assertTrue("$msg : $a != $e", abs(a - e) <= tol)
    }

    private fun abs(x: Double) = Math.abs(x)

    private fun memoire(e: JsonElement): Memoire? {
        if (e is JsonNull) return null
        val o = e.jsonObject
        return Memoire(
            o["target"]!!.jsonPrimitive.double,
            o["gaps"]!!.jsonArray.map { Coupure(it.jsonArray[0].jsonPrimitive.double, it.jsonArray[1].jsonPrimitive.double) },
        )
    }

    @Test
    fun sessions() {
        val sessions = lire("vecteurs_v6.json")["sessions"]!!.jsonArray
        assertTrue(sessions.isNotEmpty())
        sessions.forEachIndexed { n, sj ->
            val s = sj.jsonObject
            val nom = "session $n ${s["name"]!!.jsonPrimitive.content}"
            val st = ElastiqueV6(
                s["ladder"]!!.jsonArray.map { it.jsonPrimitive.int },
                memoire(s["memory_in"]!!),
                s["min_gain"]!!.jsonPrimitive.int,
            )
            proche(st.startLatency(), s["start_latency"]!!, "$nom start_latency")
            s["events"]!!.jsonArray.forEachIndexed { i, ej ->
                val e = ej.jsonArray
                val kind = e[0].jsonPrimitive.content
                val m = "$nom #$i $kind"
                fun d(k: Int) = e[k].jsonPrimitive.double
                when (kind) {
                    "observe" -> st.observe(d(1))
                    "stall" -> st.onStall(d(1))
                    "outage" -> st.onOutage(d(1), d(2))
                    "set_cur" -> st.setCur(e[1].jsonPrimitive.int)
                    "segment" -> {
                        st.onSegmentAppended(d(1), d(2), d(3))
                        proche(st.target, e[4], m)
                    }
                    "choose" -> {
                        val r = st.chooseBitrate(d(1), d(2), d(3))
                        val est = st.estimate()
                        assertEquals(m, e[4].jsonPrimitive.int, r)
                        proche(est, e[5], "$m estimation")
                        proche(if (est == null) null else st.factor(d(2)), e[6], "$m facteur")
                    }
                    "abandon" -> assertEquals(m, e[3].jsonPrimitive.boolean, st.shouldAbandon(d(1), d(2)))
                    "pick" -> {
                        val segs = e[3].jsonArray.map { Segment(it.jsonArray[0].jsonPrimitive.double, it.jsonArray[1].jsonPrimitive.int) }
                        val out = st.pickReplacement(d(1), d(2), segs, d(4))
                        val exp = e[5]
                        if (exp is JsonNull) assertEquals(m, null, out)
                        else {
                            assertTrue(m, out != null)
                            proche(out!!.segment.start, exp.jsonArray[0], m)
                            assertEquals(m, exp.jsonArray[1].jsonPrimitive.int, out.rate)
                        }
                    }
                    "rate_run" -> {
                        val count = e[1].jsonPrimitive.int
                        val dt = d(2)
                        var buf = d(3)
                        var lat = d(4)
                        val every = e[5].jsonPrimitive.int
                        val outs = e[6].jsonArray
                        var j = 0
                        for (q in 0 until count) {
                            val v = st.playbackRate(buf, lat, dt)
                            if (q % every == 0 || q == count - 1) proche(v, outs[j++], "$m pas $q")
                            buf -= v * dt
                            lat += dt - v * dt
                        }
                        assertEquals("$m sorties", outs.size, j)
                    }
                    else -> throw AssertionError("évènement inconnu $kind")
                }
            }
            val out = st.memoryOut()
            val exp = s["memory_out"]!!.jsonObject
            proche(out.target, exp["target"]!!, "$nom mémoire cible")
            val eg = exp["gaps"]!!.jsonArray
            assertEquals("$nom mémoire taille", eg.size, out.gaps.size)
            out.gaps.forEachIndexed { k, g ->
                proche(g.poids, eg[k].jsonArray[0], "$nom mémoire poids $k")
                proche(g.duree, eg[k].jsonArray[1], "$nom mémoire durée $k")
            }
        }
    }

    /** Rejoue 3 traces de 600 s (qoe_v6.json) : la QoE doit retrouver celle du simulateur Python à 0,5 %. */
    @Test
    fun qoeDeBoutEnBout() {
        val q = lire("qoe_v6.json")
        val e = q["engine"]!!.jsonObject
        val ladder = e["LADDER"]!!.jsonArray.map { it.jsonPrimitive.int }
        val moteur = Moteur(
            e["RTT"]!!.jsonPrimitive.double, e["DT"]!!.jsonPrimitive.double, e["DURATION"]!!.jsonPrimitive.double,
            e["LIVE0"]!!.jsonPrimitive.double, e["IDLE_RESET"]!!.jsonPrimitive.double, e["CWND0"]!!.jsonPrimitive.double,
            e["LAMBDA"]!!.jsonPrimitive.double, e["STALL_PENALTY"]!!.jsonPrimitive.double, ladder,
        )
        val tolRel = q["tolerance_relative"]!!.jsonPrimitive.double
        val runs = q["runs"]!!.jsonArray
        assertTrue(runs.isNotEmpty())
        for (rj in runs) {
            val run = rj.jsonObject
            val nom = run["name"]!!.jsonPrimitive.content
            val trace = run["trace"]!!.jsonArray.map { it.jsonPrimitive.double }
            val got = simuler(moteur, ElastiqueV6(ladder, null, 1), trace).valeurs
            for ((k, v) in run["expected"]!!.jsonObject) {
                val exp = v.jsonPrimitive.double
                val tolerance = Math.max(tolRel * abs(exp), 1e-9)
                assertTrue("$nom $k : ${got[k]} != $exp", abs(got.getValue(k) - exp) <= tolerance)
            }
        }
    }
}

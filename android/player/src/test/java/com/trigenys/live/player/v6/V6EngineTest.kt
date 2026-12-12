package com.trigenys.live.player.v6

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class V6EngineTest {
    private var now = 100.0
    private val debugs = mutableListOf<V6Debug>()
    private val e = V6Engine({ now }, onDebug = { debugs += it })

    @Test fun sansPisteAucunChoix() {
        assertNull(e.choose(10.0))
        assertEquals(1f, e.playbackSpeed(10.0, 10.0), 0f)
    }

    @Test fun lePlafondDevientLePalierMax() {
        e.setTracks(listOf(400, 1200, 3000))
        e.observe(100_000.0)
        e.setCap(1500)
        now += 10
        val r = e.choose(30.0)
        assertNotNull(r)
        assertTrue("palier ${r} > plafond", r!! <= 1500)
    }

    @Test fun plafondSousLePalierLePlusBasGardeLePlusBas() {
        e.setTracks(listOf(400, 1200))
        e.setCap(100)
        assertEquals(400, e.lowestKbps())
        assertEquals(400, e.choose(30.0))
    }

    @Test fun retardCibleConserveApresReset() {
        e.setTracks(listOf(400, 1200))
        val t = e.targetLatencyS()
        e.onStall()
        val apres = e.targetLatencyS()
        e.reset()
        assertEquals(apres, e.targetLatencyS(), 0.0)
        assertTrue(apres >= t)
    }

    @Test fun vitesseProcheDeUnAuNominal() {
        e.setTracks(listOf(400, 1200))
        val v = e.playbackSpeed(e.targetLatencyS(), 20.0)
        assertTrue("vitesse $v", v in 0.9f..1.1f)
    }

    @Test fun lePanneauRecoitPalierEtCible() {
        e.setTracks(listOf(400, 1200))
        e.observe(5000.0)
        e.choose(20.0)
        val d = debugs.last()
        assertNotNull(d.tierKbps)
        assertEquals(e.targetLatencyS(), d.targetS, 0.0)
    }

    @Test fun leReseauNEstPasOublieAuChangementDeChaine() {
        e.setTracks(listOf(400, 1200, 3000))
        e.observe(2000.0)
        e.onOutage(6.0)
        val cible = e.targetLatencyS()
        repeat(6) { e.reset() }
        e.setTracks(listOf(400, 900)) // autre chaîne
        e.setCap(900)
        e.setCap(null)
        now += 10
        assertEquals(cible, e.targetLatencyS(), 0.0)
        assertEquals(900, e.choose(30.0)) // l'estimation 2000 est toujours là : plus haut palier = 900
    }
}

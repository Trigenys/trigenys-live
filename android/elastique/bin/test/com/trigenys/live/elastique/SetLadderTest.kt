package com.trigenys.live.elastique

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Test

class SetLadderTest {
    private fun vecu(): ElastiqueV6 {
        val c = ElastiqueV6(listOf(400, 1200, 3000))
        listOf(2500.0, 3000.0, 800.0, 2800.0).forEach { c.observe(it) }
        c.onOutage(50.0, 6.0)
        c.onStall(60.0)
        c.onSegmentAppended(70.0, 20.0, 20.0)
        c.chooseBitrate(80.0, 30.0, 20.0)
        return c
    }

    @Test fun setLadderNeTouchePasLEtatReseau() {
        val c = vecu()
        val est = c.estimate()
        val mem = c.memoryOut()
        val cible = c.target
        val risque = c.factor(30.0)
        c.setLadder(listOf(400, 900))
        assertEquals(est, c.estimate())
        assertEquals(mem, c.memoryOut())
        assertEquals(cible, c.target, 0.0)
        assertEquals(risque, c.factor(30.0), 0.0)
    }

    @Test fun curRamenePalierValideLePlusProche() {
        val c = ElastiqueV6(listOf(400, 1200, 3000))
        c.setCur(3000)
        c.setLadder(listOf(400, 900))
        assertEquals(900, c.cur)
        c.setLadder(listOf(500, 1000, 5000))
        assertEquals(1000, c.cur) // 900 : 1000 est à 100, 500 à 400
    }

    @Test fun chooseApresSetLadderResteDansLEchelle() {
        val c = vecu()
        c.setLadder(listOf(400, 900))
        assertNotNull(c.chooseBitrate(100.0, 30.0, 20.0).takeIf { it in listOf(400, 900) })
    }

    @Test fun repriseSansDivisionContreNouvelleSession() {
        val m = Memoire(20.0, listOf(Coupure(1.0, 8.0)))
        assertEquals(1.0, ElastiqueV6(memoire = m, reprise = true).memoryOut().gaps[0].poids, 0.0)
        assertEquals(0.5, ElastiqueV6(memoire = m).memoryOut().gaps[0].poids, 0.0)
    }
}

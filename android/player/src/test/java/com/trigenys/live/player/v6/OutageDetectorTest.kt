package com.trigenys.live.player.v6

import org.junit.Assert.assertEquals
import org.junit.Test

class OutageDetectorTest {
    private val events = mutableListOf<Pair<Double, Double>>()
    private val d = OutageDetector { now, dead -> events += now to dead }

    @Test fun constantesDocumentees() {
        assertEquals(50.0, OUTAGE_THRESHOLD_KBPS, 0.0)
        assertEquals(1.0, OUTAGE_WINDOW_S, 0.0)
        assertEquals(0.2, OUTAGE_GAP_MIN_S, 0.0)
    }

    /** Flux à 200 kbit/s (2 500 o / 0,1 s) pendant 1 s, trou net de g s, reprise du même flux pendant 1 s. */
    private fun fluxAvecTrou(g: Double) {
        d.onTransferStart(0.0)
        for (i in 1..10) d.onBytes(i * 0.1, 2_500)
        val reprise = 1.0 + g
        for (i in 1..10) d.onBytes(reprise + i * 0.1, 2_500)
        d.onTransferEnd(reprise + 1.0)
    }

    private fun assertTempsMort(attendu: Double) {
        assertEquals(1, events.size)
        assertEquals(attendu, events[0].second, 0.1)
    }

    @Test fun trouNetDe0_3s() { fluxAvecTrou(0.3); assertTempsMort(0.3) }
    @Test fun trouNetDe0_9s() { fluxAvecTrou(0.9); assertTempsMort(0.9) }
    @Test fun trouNetDe2s() { fluxAvecTrou(2.0); assertTempsMort(2.0) }
    @Test fun trouNetDe5s() { fluxAvecTrou(5.0); assertTempsMort(5.0) }

    @Test fun rafaleDeRattrapageNEffacePasLeTrou() { // octets retenus par la radio, livrés d'un coup
        d.onTransferStart(0.0)
        for (i in 1..10) d.onBytes(i * 0.1, 2_500)
        d.onBytes(3.1, 50_000)
        for (i in 1..10) d.onBytes(3.1 + i * 0.1, 2_500)
        d.onTransferEnd(4.1)
        assertTempsMort(2.0)
    }

    @Test fun trouSousLeMinimumNEstPasCompte() {
        fluxAvecTrou(0.1)
        assertEquals(emptyList<Pair<Double, Double>>(), events)
    }

    @Test fun trouAvecArriveesRapprochees() { // lectures de 10 ms à 800 kbit/s
        d.onTransferStart(0.0)
        for (i in 1..100) d.onBytes(i * 0.01, 1_000)
        for (i in 1..100) d.onBytes(1.0 + 1.5 + i * 0.01, 1_000)
        d.onTransferEnd(3.5)
        assertTempsMort(1.5)
    }

    @Test fun filetContinuA30KbpsPendant3s() {
        d.onTransferStart(0.0)
        for (i in 1..30) d.onBytes(i * 0.1, 375) // 30 kbit/s, jamais un trou >= 1 s
        d.onTransferEnd(3.0)
        assertTempsMort(3.0)
    }

    @Test fun debitContinuA80KbpsNEstPasUnePanne() {
        d.onTransferStart(0.0)
        for (i in 1..50) d.onBytes(i * 0.1, 1_000)
        d.onTransferEnd(5.0)
        assertEquals(emptyList<Pair<Double, Double>>(), events)
    }

    @Test fun transfertNormalSansPanne() {
        d.onTransferStart(0.0)
        for (i in 1..20) d.onBytes(i * 0.1, 25_000)
        d.onTransferEnd(2.0)
        assertEquals(emptyList<Pair<Double, Double>>(), events)
    }

    @Test fun panneEnCoursALaFinDuTransfert() {
        d.onTransferStart(0.0)
        d.onBytes(2.0, 0)
        d.onTransferEnd(2.0)
        assertEquals(1, events.size)
        assertEquals(2.0, events[0].second, 0.1)
    }

    @Test fun finNormaleSansSilenceNeSignaleRien() {
        d.onTransferStart(0.0)
        for (i in 1..10) d.onBytes(i * 0.1, 25_000)
        d.onTransferEnd(1.1) // 0,1 s entre le dernier octet et la fermeture
        assertEquals(emptyList<Pair<Double, Double>>(), events)
    }
}

package com.trigenys.live.player.v6

import org.junit.Assert.assertEquals
import org.junit.Test

class OutageDetectorTest {
    private val events = mutableListOf<Pair<Double, Double>>()
    private val d = OutageDetector { now, dead -> events += now to dead }

    @Test fun constantesDocumentees() {
        assertEquals(50.0, OUTAGE_THRESHOLD_KBPS, 0.0)
        assertEquals(1.0, OUTAGE_WINDOW_S, 0.0)
    }

    @Test fun transfertNormalSansPanne() {
        d.onTransferStart(0.0)
        d.onBytes(1.0, 500_000)
        d.onBytes(2.0, 500_000)
        d.onTransferEnd(2.0)
        assertEquals(emptyList<Pair<Double, Double>>(), events)
    }

    @Test fun pannePuisReprise() {
        d.onTransferStart(0.0)
        d.onBytes(1.0, 100_000)
        d.onBytes(3.0, 100)      // 2 s à 0,4 kbit/s : temps mort
        d.onBytes(4.0, 100_000)  // reprise : cumul signalé
        assertEquals(1, events.size)
        assertEquals(4.0, events[0].first, 1e-9)
        assertEquals(3.0, events[0].second, 1e-9) // 1 s -> 4 s sans débit utile
    }

    @Test fun panneEnCoursALaFinDuTransfert() {
        d.onTransferStart(0.0)
        d.onBytes(2.0, 0)
        d.onTransferEnd(2.0)
        assertEquals(listOf(2.0 to 2.0), events)
    }

    @Test fun intervalleCourtLentNEstPasUnePanne() {
        d.onTransferStart(0.0)
        d.onBytes(0.5, 0)
        d.onTransferEnd(0.5)
        assertEquals(emptyList<Pair<Double, Double>>(), events)
    }

    @Test fun filetContinuA30KbpsEstUnePanne() {
        d.onTransferStart(0.0)
        for (i in 1..50) d.onBytes(i * 0.1, 375) // 375 o / 0,1 s = 30 kbit/s, jamais un trou >= 1 s
        d.onTransferEnd(5.0)
        assertEquals(1, events.size)
        assertEquals(5.0, events[0].second, 0.15)
    }

    @Test fun debitSousLeSeuilMaisHorsFenetreNEstPasUnePanne() {
        d.onTransferStart(0.0)
        for (i in 1..50) d.onBytes(i * 0.1, 1_000) // 80 kbit/s : au-dessus du seuil
        d.onTransferEnd(5.0)
        assertEquals(emptyList<Pair<Double, Double>>(), events)
    }
}

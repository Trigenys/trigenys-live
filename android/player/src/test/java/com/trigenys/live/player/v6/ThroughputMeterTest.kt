package com.trigenys.live.player.v6

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ThroughputMeterTest {
    private val m = ThroughputMeter()
    private val u = "https://x/seg1.ts"

    @Test fun demarrageLentExclu() {
        m.onTransferStart(u, 0.0)
        m.onBytes(u, 2.0, 20_000)    // démarrage lent : 80 kbit/s pendant 2 s
        m.onBytes(u, 3.0, 500_000)   // régime : 4 000 kbit/s
        m.onBytes(u, 4.0, 500_000)
        m.onTransferEnd(u, 4.0)
        // total 1 020 000 o en 4 s = 2 040 kbit/s ; seconde moitié : 500 000 o en 1 s
        assertEquals(4000.0, m.claim(u)!!, 1e-6)
    }

    @Test fun repliSurLeTotalSiLaMoitieEstTropCourte() {
        m.onTransferStart(u, 0.0)
        m.onBytes(u, 1.0, 100_000)
        m.onBytes(u, 1.04, 100_000)  // moitié : 0,04 s <= 0,05 s
        m.onTransferEnd(u, 1.04)
        assertEquals(200_000 * 8 / 1000.0 / 1.04, m.claim(u)!!, 1e-6)
    }

    @Test fun rattacheParUriEtReclameUneSeuleFois() {
        m.onTransferStart(u, 0.0)
        m.onBytes(u, 1.0, 1000)
        m.onBytes(u, 2.0, 1000)
        m.onTransferEnd(u, 2.0)
        assertNull(m.claim("https://x/autre.ts"))
        assertEquals(8.0, m.claim(u)!!, 1e-6)
        assertNull(m.claim(u))
    }

    @Test fun transfertSansOctetOuNonTermineNEstPasMesure() {
        m.onTransferStart(u, 0.0)
        assertNull(m.claim(u))
        m.onTransferEnd(u, 1.0)
        assertNull(m.claim(u))
    }
}

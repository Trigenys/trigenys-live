package com.trigenys.live.netlogger

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.StringWriter

class NetLoggerTest {
    private fun rows(out: StringWriter) =
        out.toString().lines().filter { it.isNotEmpty() && !it.startsWith("#") }.map { it.split("\t") }

    @Test
    fun `fenetres de 100 ms au format rd, debit sur le temps actif`() {
        val out = StringWriter()
        var calls = 0
        val log = NetLogger(out, startS = 100.0) { calls++; NetInfo("cell_62401", -95) }
        log.onTransferInitializing("a", 100.00, segment = true)
        log.onTransferStart("a", 100.02)
        log.onBytes("a", 100.05, 12_500) // TTFB 50 ms
        log.onBytes("a", 100.08, 12_500)
        log.onTransferEnd("a", 100.12) // actif 100.02 → 100.12
        log.onOutage(100.25, 0.4)
        log.close(100.35)

        assertTrue(out.toString().startsWith(HEADER))
        val r = rows(out)
        assertEquals(3, r.size) // fenêtres 0.0, 0.1, 0.2 ; la fenêtre 0.3, entamée et vide, n.est pas écrite
        assertEquals(listOf("0.0", "2.500", "25000", "0.080", "50", "0.00", "cell_62401", "-95"), r[0])
        assertEquals("0.020", r[1][3])
        assertEquals("0.000", r[1][1]) // connexion ouverte sans octet : débit nul
        assertEquals("-", r[1][4])
        assertEquals("0.40", r[2][5])
        assertEquals(1, calls) // réseau relu au plus une fois par seconde
        r.forEach { it[0].toDouble(); it[1].toDouble() } // relisible par rd/simulateur_v2.real_trace
    }

    @Test
    fun `manifestes sans TTFB, signal absent, fermeture idempotente`() {
        val out = StringWriter()
        val log = NetLogger(out, startS = 0.0, algo = "v6") { NetInfo("wifi", null) }
        assertTrue(out.toString().startsWith(HEADER + "# algo=v6\n"))
        log.onTransferInitializing(1, 0.0, segment = false)
        log.onTransferStart(1, 0.01)
        log.onBytes(1, 0.03, 1000)
        log.onTransferEnd(1, 0.05)
        log.close(0.05)
        log.close(1.0)
        val r = rows(out).single()
        assertEquals("-", r[4])
        assertEquals("-", r[7])
        assertEquals("wifi", r[6])
    }

    @Test
    fun `fenetre sans transfert, le dernier debit est repris avec actif nul`() {
        val out = StringWriter()
        val log = NetLogger(out, startS = 0.0) { NetInfo("wifi", null) }
        log.onTransferStart(1, 0.0)
        log.onBytes(1, 0.05, 12_500)
        log.onTransferEnd(1, 0.1)
        log.close(0.25)
        val r = rows(out)
        assertEquals("1.000", r[0][1])
        assertEquals(listOf("1.000", "0", "0.000"), r[1].subList(1, 4))
    }

    @Test
    fun `un reseau illisible ne casse pas le journal`() {
        val out = StringWriter()
        val log = NetLogger(out, startS = 0.0) { error("boom") }
        log.onTransferStart(1, 0.0)
        log.close(0.15)
        assertEquals("inconnu", rows(out)[0][6])
    }
}

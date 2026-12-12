package com.trigenys.live.player.v6

import com.trigenys.live.elastique.Coupure
import com.trigenys.live.elastique.Memoire
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class V6MemoryTest {
    private val m = Memoire(4.5, listOf(Coupure(1.0, 2.5), Coupure(0.5, 0.75)))

    @Test fun allerRetour() {
        assertEquals(m, MemoireCodec.decode(MemoireCodec.encode(m)))
        assertEquals(Memoire(3.0, emptyList()), MemoireCodec.decode(MemoireCodec.encode(Memoire(3.0, emptyList()))))
    }

    @Test fun entreeIllisibleIgnoree() {
        listOf(null, "", "abc", "4.5", "4.5;1.0", "NaN;", "-1;", "4.5;1.0:x", "4.5;-1:2").forEach {
            assertNull(it, MemoireCodec.decode(it))
        }
    }

    @Test fun nouvelleSessionAuDemarrageEtAuChangementDeReseau() {
        val s = V6MemorySession()
        var reads = 0
        val disk = { reads++; m }
        assertEquals(MemoireDepart(m, false), s.open("wifi", disk))
        assertEquals(MemoireDepart(m, false), s.open("wifi", disk)) // pas encore de lecteur terminé : même départ
        assertEquals(1, reads)
        val out = Memoire(6.0, emptyList())
        assertTrue(s.close("wifi", "wifi", out))
        assertEquals(MemoireDepart(out, true), s.open("wifi", disk)) // même session : reprise sans division
        assertEquals(MemoireDepart(m, false), s.open("cell_62401", disk)) // changement de réseau
        assertEquals(MemoireDepart(m, false), s.open("wifi", disk)) // retour : nouvelle session, relue du disque
        assertEquals(3, reads)
    }

    @Test fun memoireApprisePendantUnChangementDeReseauNonGardee() {
        val s = V6MemorySession()
        s.open("wifi") { null }
        assertFalse(s.close("wifi", "cell", m))
        assertEquals(MemoireDepart(null, false), s.open("wifi") { null })
    }
}

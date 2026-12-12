package com.trigenys.live.netlogger

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class NetLogStoreTest {
    @get:Rule val tmp = TemporaryFolder()

    @Test
    fun `rotation, le total reste sous le plafond, les plus anciens partent`() {
        val dir = tmp.newFolder("netlog")
        val store = NetLogStore(dir, maxTotal = 1000, maxSession = 300)
        repeat(6) { i -> store.openSession().use { it.write("x".repeat(300)) }; assertTrue("séance $i", store.files().sumOf { it.length() } <= 1000) }
        assertEquals(listOf("netlog-000004.tsv", "netlog-000005.tsv", "netlog-000006.tsv"), store.files().map { it.name })
    }

    @Test
    fun `une seance s'arrete au plafond sans couper une ecriture`() {
        val store = NetLogStore(tmp.newFolder("netlog"), maxTotal = 1000, maxSession = 25)
        store.openSession().use { w -> repeat(5) { w.write("0123456789") } }
        assertEquals("01234567890123456789", store.files().single().readText())
    }

    @Test
    fun `fichiers etrangers ignores, dossier absent cree`() {
        val dir = tmp.root.resolve("absent")
        val store = NetLogStore(dir)
        assertEquals(emptyList<Any>(), store.files())
        store.openSession().close()
        dir.resolve("autre.txt").writeText("garder")
        store.openSession().close()
        assertEquals(2, store.files().size)
        assertTrue(dir.resolve("autre.txt").exists())
    }
}

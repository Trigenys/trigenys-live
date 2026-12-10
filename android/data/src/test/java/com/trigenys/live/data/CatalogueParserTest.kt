package com.trigenys.live.data

import com.trigenys.live.data.catalogue.CatalogueException
import com.trigenys.live.data.catalogue.CatalogueParser
import com.trigenys.live.data.catalogue.Genre
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

class CatalogueParserTest {

    private val sample = File("src/main/assets/catalogue/channels.json").readText()

    @Test
    fun `le catalogue embarqué est valide et ne contient que des flux de démo`() {
        val catalogue = CatalogueParser.parse(sample)
        assertTrue(catalogue.demo)
        assertEquals(10, catalogue.activeChannels.size)
        catalogue.channels.flatMap { it.streams }.forEach { stream ->
            assertTrue(stream.url, stream.url.startsWith("https://test-streams.mux.dev/") ||
                stream.url.startsWith("https://devstreaming-cdn.apple.com/"))
            assertTrue("source manquante pour ${stream.url}", !stream.source.isNullOrBlank())
        }
        catalogue.channels.flatMap { it.genres }.forEach { assertTrue(Genre.fromId(it) != null) }
    }

    @Test
    fun `les chaînes inactives sont écartées`() {
        val json = catalogue("""{"id":"a","name":"A","mono":"A","color":"#000000","country":"CM","languages":["fr"],"genres":["info"],"streams":[{"url":"https://x/a.m3u8"}],"active":false}""")
        assertEquals(0, CatalogueParser.parse(json).activeChannels.size)
    }

    @Test
    fun `un identifiant en double est refusé avec un message clair`() {
        val ch = """{"id":"a","name":"A","mono":"A","color":"#000000","country":"CM","languages":["fr"],"genres":["info"],"streams":[{"url":"https://x/a.m3u8"}]}"""
        expectError(catalogue("$ch,$ch"), "double")
    }

    @Test
    fun `un flux non HTTPS est refusé`() {
        expectError(catalogue("""{"id":"a","name":"A","mono":"A","color":"#000000","country":"CM","languages":["fr"],"genres":["info"],"streams":[{"url":"http://x/a.m3u8"}]}"""), "HTTPS")
    }

    @Test
    fun `un genre inconnu est refusé`() {
        expectError(catalogue("""{"id":"a","name":"A","mono":"A","color":"#000000","country":"CM","languages":["fr"],"genres":["cuisine"],"streams":[{"url":"https://x/a.m3u8"}]}"""), "cuisine")
    }

    @Test
    fun `une version de schéma inconnue est refusée`() {
        expectError("""{"schemaVersion":2,"channels":[]}""", "schemaVersion")
    }

    @Test
    fun `un JSON cassé donne une CatalogueException`() {
        expectError("""{"schemaVersion":1,"channels":[""", "illisible")
    }

    @Test
    fun `le mode tolérant écarte les chaînes invalides et garde les autres`() {
        val good = """{"id":"a","name":"A","mono":"A","color":"#000000","country":"CM","languages":["fr"],"genres":["info"],"streams":[{"url":"https://x/a.m3u8"}]}"""
        val http = good.replace("\"a\",\"name", "\"b\",\"name").replace("https://x/a", "http://x/b")
        val missingField = """{"id":"c"}"""
        val duplicate = good.replace("https://x/a", "https://x/dup")
        val result = CatalogueParser.parseLenient(catalogue("$good,$http,$missingField,$duplicate"))

        assertEquals(listOf("a"), result.catalogue.channels.map { it.id })
        assertEquals(3, result.skipped.size)
        assertTrue(result.skipped.joinToString(), result.skipped.any { it.contains("HTTPS") })
        assertTrue(result.skipped.any { it.contains("en double") })
    }

    @Test
    fun `le mode tolérant reste strict sur la structure du fichier`() {
        try {
            CatalogueParser.parseLenient("""{"schemaVersion":2,"channels":[]}""")
            fail("CatalogueException attendue")
        } catch (e: CatalogueException) {
            assertTrue(e.message, e.message!!.contains("schemaVersion"))
        }
    }

    private fun catalogue(channels: String) = """{"schemaVersion":1,"channels":[$channels]}"""

    private fun expectError(json: String, fragment: String) {
        try {
            CatalogueParser.parse(json)
            fail("CatalogueException attendue")
        } catch (e: CatalogueException) {
            assertTrue(e.message, e.message!!.contains(fragment))
        }
    }
}

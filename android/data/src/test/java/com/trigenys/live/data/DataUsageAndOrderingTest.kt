package com.trigenys.live.data

import com.trigenys.live.data.catalogue.Channel
import com.trigenys.live.data.catalogue.FeedOrdering
import com.trigenys.live.data.catalogue.Stream
import com.trigenys.live.data.usage.DataSaverMode
import com.trigenys.live.data.usage.DataUsage
import org.junit.Assert.assertEquals
import org.junit.Test

class DataUsageAndOrderingTest {

    @Test
    fun `estimation Mo par heure`() {
        assertEquals(164, DataUsage.megabytesPerHour(365))
        assertEquals(329, DataUsage.megabytesPerHour(730))
        assertEquals(1350, DataUsage.megabytesPerHour(3000))
        assertEquals(164, DataSaverMode.MAX_SAVING.megabytesPerHour)
        assertEquals(1350, DataSaverMode.AUTO.megabytesPerHour)
    }

    @Test
    fun `mode inconnu retombe sur le défaut`() {
        assertEquals(DataSaverMode.DEFAULT, DataSaverMode.fromName("TURBO"))
        assertEquals(DataSaverMode.DEFAULT, DataSaverMode.fromName(null))
    }

    @Test
    fun `le feed met en avant genres aimés et langues choisies, ordre stable sinon`() {
        val a = channel("a", listOf("info"), listOf("en"))
        val b = channel("b", listOf("sport"), listOf("fr"))
        val c = channel("c", listOf("musique"), listOf("fr"))
        val d = channel("d", listOf("sport"), listOf("en"))
        val ranked = FeedOrdering.rank(listOf(a, b, c, d), setOf("sport"), setOf("fr"))
        assertEquals(listOf("b", "d", "c", "a"), ranked.map { it.id })
    }

    private fun channel(id: String, genres: List<String>, langs: List<String>) = Channel(
        id = id, name = id, mono = id, color = "#000000", country = "CM",
        languages = langs, genres = genres, streams = listOf(Stream("https://x/$id.m3u8")),
    )
}

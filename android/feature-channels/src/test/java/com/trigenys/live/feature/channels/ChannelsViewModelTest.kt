package com.trigenys.live.feature.channels

import com.trigenys.live.data.catalogue.Genre
import com.trigenys.live.testing.InMemoryPreferencesRepository
import com.trigenys.live.testing.MainDispatcherRule
import com.trigenys.live.testing.TestChannels
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

class ChannelsViewModelTest {

    @get:Rule
    val main = MainDispatcherRule()

    private val active = TestChannels.sample.filter { it.active }

    private fun ids(query: String, genre: Genre? = null) =
        ChannelsViewModel.filter(active, query, genre).map { it.id }

    @Test
    fun `catalogue failure is reported, not shown as an empty list`() {
        val vm = ChannelsViewModel(TestChannels.failingRepository(), InMemoryPreferencesRepository())
        with(vm.state.value) {
            assertFalse(loading)
            assertTrue(error)
            assertTrue(channels.isEmpty())
        }
        val ok = ChannelsViewModel(TestChannels.repository(), InMemoryPreferencesRepository())
        assertFalse(ok.state.value.error)
    }

    @Test
    fun `search ignores case and accents`() {
        assertEquals(listOf("delta"), ids("DELTA CINE"))
        assertEquals(listOf("delta"), ids("  délta  "))
    }

    @Test
    fun `search matches genre and language labels`() {
        assertEquals(listOf("bravo"), ids("sport"))
        assertEquals(listOf("bravo", "charlie"), ids("english"))
    }

    @Test
    fun `results are sorted by name`() {
        assertEquals(listOf("alpha", "bravo", "charlie", "delta"), ids(""))
    }

    @Test
    fun `genre filter combines with search`() {
        assertEquals(listOf("charlie"), ids("", Genre.MUSIQUE))
    }

    @Test
    fun `state lists active channels and toggles the genre chip`() {
        val prefs = InMemoryPreferencesRepository()
        val vm = ChannelsViewModel(TestChannels.repository(), prefs)
        with(vm.state.value) {
            assertFalse(loading)
            assertEquals(4, total)
            assertFalse(channels.any { it.id == "echo" })
        }
        val sport = Genre.fromId("sport")!!
        vm.selectGenre(sport)
        assertEquals(listOf("bravo"), vm.state.value.channels.map { it.id })
        vm.selectGenre(sport)
        assertNull(vm.state.value.genre)

        vm.toggleFavorite("delta")
        assertEquals(setOf("delta"), vm.state.value.favorites)
    }
}

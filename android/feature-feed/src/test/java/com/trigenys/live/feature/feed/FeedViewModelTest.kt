package com.trigenys.live.feature.feed

import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.ViewModelStore
import com.trigenys.live.data.catalogue.CatalogueRepository
import com.trigenys.live.data.prefs.UserPreferences
import com.trigenys.live.data.usage.DataSaverMode
import com.trigenys.live.player.PlaybackAlgo
import com.trigenys.live.testing.FakeConnectivity
import com.trigenys.live.testing.FakeLivePlayer
import com.trigenys.live.testing.InMemoryPreferencesRepository
import com.trigenys.live.testing.MainDispatcherRule
import com.trigenys.live.testing.TestChannels
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class FeedViewModelTest {

    @get:Rule
    val main = MainDispatcherRule()

    private val player = FakeLivePlayer()
    private val prefs = InMemoryPreferencesRepository()
    private val network = FakeConnectivity()

    private fun viewModel(repository: CatalogueRepository = TestChannels.repository()) =
        FeedViewModel(repository, prefs, network) { player }

    private fun FeedViewModel.ids() = state.value.channels.map { it.id }

    @Test
    fun `toggling v6 then opening a channel plays on a new player of the right type`() {
        val made = mutableListOf<FakeLivePlayer>()
        val vm = FeedViewModel(TestChannels.repository(), prefs, network) {
            FakeLivePlayer(if (prefs.current.value.algoV6) PlaybackAlgo.V6 else PlaybackAlgo.ExoDefault).also { made += it }
        }
        vm.setActive(true)
        vm.setActive(false) // passage par les Réglages
        prefs.current.value = prefs.current.value.copy(algoV6 = true)
        assertEquals("pas de recréation tant que le fil est caché", 1, made.size)

        vm.setActive(true)
        vm.next()

        assertEquals(2, made.size)
        assertTrue("l'ancien lecteur est libéré", made[0].released)
        assertEquals(PlaybackAlgo.V6, vm.player.value.algo)
        assertEquals(listOf("play:alpha", "play:bravo"), made[1].calls)
    }

    @Test
    fun `active feed plays the first channel with sound on`() {
        val vm = viewModel()
        assertEquals(listOf("alpha", "bravo", "charlie", "delta"), vm.ids())
        assertTrue("rien ne joue tant que l'écran n'est pas visible", player.calls.isEmpty())

        vm.setActive(true)

        assertEquals(listOf("play:alpha"), player.calls)
        assertFalse(vm.state.value.player.muted)
    }

    @Test
    fun `leaving the screen pauses, coming back resumes`() {
        val vm = viewModel()
        vm.setActive(true)
        vm.setActive(false)
        vm.setActive(true)
        assertEquals(listOf("play:alpha", "pause", "resume"), player.calls)
    }

    @Test
    fun `next and previous wrap around the feed`() {
        val vm = viewModel()
        vm.setActive(true)
        vm.previous()
        assertEquals("delta", vm.state.value.current?.id)
        vm.next()
        vm.next()
        assertEquals("bravo", vm.state.value.current?.id)
        assertEquals(listOf("play:alpha", "play:delta", "play:alpha", "play:bravo"), player.calls)
    }

    @Test
    fun `favorites tab keeps only favorite channels`() {
        prefs.current.value = UserPreferences(favorites = setOf("charlie"))
        val vm = viewModel()
        vm.selectTab(FeedTab.FAVORITES)
        assertEquals(listOf("charlie"), vm.ids())
    }

    @Test
    fun `selecting a non favorite from the favorites tab returns to the main feed`() {
        prefs.current.value = UserPreferences(favorites = setOf("charlie"))
        val vm = viewModel()
        vm.selectTab(FeedTab.FAVORITES)
        vm.selectChannel("bravo")
        assertEquals(FeedTab.FOR_YOU, vm.state.value.tab)
        assertEquals("bravo", vm.state.value.current?.id)
    }

    @Test
    fun `toggle favorite writes the current channel`() {
        val vm = viewModel()
        vm.toggleFavorite()
        assertEquals(setOf("alpha"), prefs.current.value.favorites)
        assertTrue(vm.state.value.isFavorite)
    }

    @Test
    fun `offline start waits for the network before playing`() {
        network.online.value = false
        val vm = viewModel()
        vm.setActive(true)
        assertTrue(player.calls.isEmpty())
        assertFalse(vm.state.value.online)

        network.online.value = true
        assertEquals(listOf("play:alpha"), player.calls)
    }

    @Test
    fun `data saver caps the player bitrate`() {
        val vm = viewModel()
        assertEquals(DataSaverMode.DEFAULT.maxKbps, player.state.value.maxBitrateKbps)
        vm.setDataSaver(DataSaverMode.MAX_SAVING)
        assertEquals(DataSaverMode.MAX_SAVING, vm.state.value.dataSaver)
        assertEquals(DataSaverMode.MAX_SAVING.maxKbps, player.state.value.maxBitrateKbps)
    }

    @Test
    fun `backup streams are handed to the player as fallbacks`() {
        val vm = viewModel(TestChannels.repository(listOf(TestChannels.channel("alpha", backupStreams = 2))))
        vm.setActive(true)

        val source = player.sources.single()
        assertEquals("https://streams.invalid/alpha/index.m3u8", source.url)
        assertEquals(
            listOf("https://streams.invalid/alpha/backup1/index.m3u8", "https://streams.invalid/alpha/backup2/index.m3u8"),
            source.fallbackUrls,
        )
    }

    @Test
    fun `catalogue failure shows an error and plays nothing`() {
        val vm = viewModel(TestChannels.failingRepository())
        vm.setActive(true)
        with(vm.state.value) {
            assertTrue(catalogueError)
            assertFalse(loading)
            assertTrue(channels.isEmpty())
        }
        assertEquals(listOf("stop"), player.calls)
    }

    @Test
    fun `controls hide after four seconds`() = runTest {
        val vm = viewModel()
        assertTrue(vm.state.value.controlsVisible)
        advanceTimeBy(3_999)
        runCurrent()
        assertTrue(vm.state.value.controlsVisible)
        advanceTimeBy(2)
        runCurrent()
        assertFalse(vm.state.value.controlsVisible)
        vm.toggleControls()
        assertTrue(vm.state.value.controlsVisible)
    }

    @Test
    fun `mute and pause toggle the player`() {
        val vm = viewModel()
        vm.setActive(true)
        vm.toggleMute()
        assertTrue(vm.state.value.player.muted)
        vm.togglePause()
        vm.togglePause()
        assertEquals(listOf("play:alpha", "pause", "resume"), player.calls)
    }

    @Test
    fun `clearing the view model releases the player`() {
        val store = ViewModelStore()
        ViewModelProvider.create(
            store,
            FeedViewModel.factory(TestChannels.repository(), prefs, network) { player },
        )[FeedViewModel::class]
        store.clear()
        assertTrue(player.released)
    }
}

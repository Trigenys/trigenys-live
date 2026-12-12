package com.trigenys.live.feature.feed

import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.github.takahirom.roborazzi.captureRoboImage
import com.trigenys.live.coreui.theme.TrigenysTheme
import com.trigenys.live.data.catalogue.CatalogueRepository
import com.trigenys.live.player.PlaybackStatus
import com.trigenys.live.testing.FakeConnectivity
import com.trigenys.live.testing.FakeLivePlayer
import com.trigenys.live.testing.InMemoryPreferencesRepository
import com.trigenys.live.testing.TestChannels
import kotlinx.coroutines.CompletableDeferred
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@OptIn(ExperimentalTestApi::class)
@RunWith(AndroidJUnit4::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w360dp-h780dp-xhdpi")
class FeedScreenTest {

    @get:Rule
    val compose = createComposeRule()

    private val player = FakeLivePlayer()
    private val prefs = InMemoryPreferencesRepository()
    private val network = FakeConnectivity()
    private lateinit var vm: FeedViewModel

    private fun launch() {
        vm = FeedViewModel(TestChannels.repository(), prefs, network) { player }
        compose.setContent { TrigenysTheme { FeedRoute(vm) } }
        compose.waitForIdle()
    }

    private fun currentId() = vm.state.value.current?.id

    @Test
    fun tappingAChannelInTheListPlaysIt() {
        launch()
        assertEquals("alpha", currentId())
        compose.onNodeWithTag("channel-row-alpha").assertDoesNotExist()
        compose.onNodeWithTag("channel-row-bravo").performClick()
        compose.waitForIdle()
        assertEquals("bravo", currentId())
        compose.onNodeWithTag("channel-row-alpha").assertExists()
    }

    @Test
    fun fullscreenButtonOpensFullscreen() {
        launch()
        compose.onNodeWithTag("fullscreen").performClick()
        compose.waitForIdle()
        assertEquals(true, vm.state.value.fullscreen)
    }

    @Test
    fun favoriteButtonTogglesCurrentChannel() {
        launch()
        compose.onNodeWithTag("favorite").performClick()
        compose.waitForIdle()
        assertEquals(setOf("alpha"), prefs.current.value.favorites)
    }

    @Test
    fun screenshotPlaying() {
        launch()
        player.emit(PlaybackStatus.Playing)
        compose.waitForIdle()
        compose.onRoot().captureRoboImage("feed_playing.png")
    }

    @Test
    fun screenshotLoading() {
        launch()
        compose.onRoot().captureRoboImage("feed_loading.png")
    }

    @Test
    fun screenshotError() {
        launch()
        player.emit(PlaybackStatus.Error("source"))
        compose.waitForIdle()
        compose.onRoot().captureRoboImage("feed_error.png")
    }

    @Test
    fun screenshotOffline() {
        network.online.value = false
        launch()
        compose.onNodeWithTag("feed-offline").assertExists()
        compose.onNodeWithTag("feed-loading").assertDoesNotExist()
        compose.onRoot().captureRoboImage("feed_offline.png")
    }

    @Test
    @Config(qualifiers = "w780dp-h360dp-xhdpi")
    fun screenshotFullscreen() {
        launch()
        player.emit(PlaybackStatus.Playing)
        compose.runOnIdle { vm.setFullscreen(true) }
        compose.waitForIdle()
        compose.onRoot().captureRoboImage("feed_fullscreen.png")
    }

    @Test
    @Config(qualifiers = "w780dp-h360dp-xhdpi")
    fun screenshotFullscreenOffline() {
        launch()
        compose.runOnIdle { vm.setFullscreen(true) }
        network.online.value = false
        compose.waitForIdle()
        compose.onNodeWithTag("feed-offline").assertExists()
        compose.onNodeWithTag("feed-loading").assertDoesNotExist()
        compose.onRoot().captureRoboImage("feed_fullscreen_offline.png")
    }

    @Test
    fun skeletonWhileCatalogueLoadsThenPlayer() {
        val gate = CompletableDeferred<Unit>()
        val slow = CatalogueRepository {
            gate.await()
            TestChannels.repository().load()
        }
        vm = FeedViewModel(slow, prefs, network) { player }
        compose.setContent { TrigenysTheme { FeedRoute(vm) } }
        compose.onNodeWithTag("feed-skeleton").assertExists()
        compose.onNodeWithTag("feed-player").assertDoesNotExist()
        compose.onRoot().captureRoboImage("feed_skeleton.png")

        gate.complete(Unit)
        compose.waitForIdle()
        compose.onNodeWithTag("feed-skeleton").assertDoesNotExist()
        compose.onNodeWithTag("feed-player").assertExists()
    }

    @Test
    fun screenshotCatalogueError() {
        vm = FeedViewModel(TestChannels.failingRepository(), prefs, network) { player }
        compose.setContent { TrigenysTheme { FeedRoute(vm) } }
        compose.waitForIdle()
        compose.onNodeWithText("Impossible de charger les chaînes").assertExists()
        compose.onRoot().captureRoboImage("feed_catalogue_error.png")
    }
}

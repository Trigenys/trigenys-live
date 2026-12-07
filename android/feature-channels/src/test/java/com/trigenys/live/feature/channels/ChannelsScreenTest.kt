package com.trigenys.live.feature.channels

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.github.takahirom.roborazzi.captureRoboImage
import com.trigenys.live.coreui.theme.TrigenysTheme
import com.trigenys.live.testing.InMemoryPreferencesRepository
import com.trigenys.live.testing.TestChannels
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(AndroidJUnit4::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w360dp-h780dp-xhdpi")
class ChannelsScreenTest {

    @get:Rule
    val compose = createComposeRule()

    @Test
    fun searchThenSelect() {
        val vm = ChannelsViewModel(TestChannels.repository(), InMemoryPreferencesRepository())
        var selected: String? = null
        compose.setContent {
            TrigenysTheme { ChannelsRoute(vm, onBack = {}, onSelect = { selected = it }, onOpenSettings = {}) }
        }
        compose.onRoot().captureRoboImage("channels_list.png")
        compose.onNodeWithTag("search").performTextInput("cine")
        compose.waitForIdle()
        compose.onNodeWithText("Délta Ciné").performClick()
        assertEquals("delta", selected)
    }
}

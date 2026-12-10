package com.trigenys.live.coreui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsNotSelected
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.github.takahirom.roborazzi.captureRoboImage
import com.trigenys.live.coreui.icons.LiveIcons
import com.trigenys.live.coreui.theme.LiveColors
import com.trigenys.live.coreui.theme.TrigenysTheme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(AndroidJUnit4::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w360dp-h780dp-xhdpi")
class BottomBarTest {

    @get:Rule
    val compose = createComposeRule()

    private val items = listOf(
        BottomBarItem("feed", "Direct", LiveIcons.Tv),
        BottomBarItem("channels", "Chaînes", LiveIcons.List),
        BottomBarItem("settings", "Réglages", LiveIcons.Settings),
    )

    @Test
    fun selectingATabMovesTheSelection() {
        compose.setContent {
            var selected by remember { mutableStateOf("feed") }
            TrigenysTheme {
                Box(Modifier.fillMaxSize().background(LiveColors.Background), contentAlignment = Alignment.BottomCenter) {
                    LiveBottomBar(items = items, selected = selected, onSelect = { selected = it })
                }
            }
        }
        compose.onNodeWithTag("tab-feed").assertIsSelected()
        compose.onRoot().captureRoboImage("bottom_bar.png")

        compose.onNodeWithTag("tab-channels").performClick()
        compose.onNodeWithTag("tab-channels").assertIsSelected()
        compose.onNodeWithTag("tab-feed").assertIsNotSelected()
    }
}

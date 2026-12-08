package com.trigenys.live.settings

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.github.takahirom.roborazzi.captureRoboImage
import com.trigenys.live.coreui.theme.TrigenysTheme
import com.trigenys.live.data.usage.DataSaverMode
import com.trigenys.live.testing.InMemoryPreferencesRepository
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(AndroidJUnit4::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w360dp-h780dp-xhdpi")
class SettingsScreenTest {

    @get:Rule
    val compose = createComposeRule()

    @Test
    fun dataSaverAndConsent() {
        val prefs = InMemoryPreferencesRepository()
        val vm = SettingsViewModel(prefs)
        compose.setContent { TrigenysTheme { SettingsRoute(vm, onBack = {}) } }
        compose.onRoot().captureRoboImage("settings.png")
        compose.onNodeWithTag("saver-${DataSaverMode.MAX_SAVING.name}").performClick()
        compose.onNodeWithTag("telemetry").performClick()
        compose.waitForIdle()
        assertEquals(DataSaverMode.MAX_SAVING, prefs.current.value.dataSaver)
        assertEquals(true, prefs.current.value.telemetryConsent)
    }

    @Test
    fun skeletonWhilePreferencesLoad() {
        compose.setContent {
            TrigenysTheme {
                SettingsScreen(state = SettingsUiState(loading = true), onBack = {}, onDataSaver = {}, onTelemetryConsent = {})
            }
        }
        compose.onNodeWithTag("settings-skeleton").assertExists()
        compose.onNodeWithTag("telemetry").assertDoesNotExist()
        compose.onRoot().captureRoboImage("settings_loading.png")
    }
}

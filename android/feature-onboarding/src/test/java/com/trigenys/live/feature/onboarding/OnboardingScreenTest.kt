package com.trigenys.live.feature.onboarding

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performCustomAccessibilityActionWithLabel
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeLeft
import androidx.compose.ui.test.swipeRight
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.github.takahirom.roborazzi.captureRoboImage
import com.trigenys.live.coreui.theme.TrigenysTheme
import com.trigenys.live.data.catalogue.Genre
import com.trigenys.live.testing.InMemoryPreferencesRepository
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@OptIn(ExperimentalTestApi::class)
@RunWith(AndroidJUnit4::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w360dp-h780dp-xhdpi")
class OnboardingScreenTest {

    @get:Rule
    val compose = createComposeRule()

    private val prefs = InMemoryPreferencesRepository()
    private val vm = OnboardingViewModel(prefs)
    private var finished = false

    private fun launch() {
        compose.setContent { TrigenysTheme { OnboardingRoute(vm, onFinished = { finished = true }) } }
        compose.waitForIdle()
    }

    @Test
    fun fullFlowSavesChoices() {
        launch()
        compose.onRoot().captureRoboImage("onboarding_welcome.png")
        compose.onNodeWithText("Commencer").performClick()
        compose.waitForIdle()
        compose.onRoot().captureRoboImage("onboarding_genre.png")

        // Glissement à droite = J'aime, à gauche = Bof ; le reste via les actions TalkBack.
        compose.onNodeWithTag("genre-card").performTouchInput { swipeRight(startX = width * 0.3f, endX = width * 0.95f) }
        compose.waitForIdle()
        compose.onNodeWithTag("genre-card").performTouchInput { swipeLeft(startX = width * 0.7f, endX = width * 0.05f) }
        compose.waitForIdle()
        assertEquals(listOf(true, false), vm.state.value.decisions)
        repeat(Genre.entries.size - 2) {
            compose.onNodeWithTag("genre-card").performCustomAccessibilityActionWithLabel("Bof")
            compose.waitForIdle()
        }
        compose.onNodeWithText("C'est noté !").assertIsDisplayed()

        compose.onNodeWithText("Continuer vers les langues").performClick()
        compose.waitForIdle()
        compose.onRoot().captureRoboImage("onboarding_languages.png")
        compose.onNodeWithText("C'est parti avec 1 langue").performClick()
        compose.waitForIdle()
        compose.onRoot().captureRoboImage("onboarding_consent.png")
        compose.onNodeWithText("Refuser").performClick()
        compose.waitForIdle()

        assertTrue(finished)
        with(prefs.current.value) {
            assertTrue(onboardingDone)
            assertEquals(false, telemetryConsent)
            assertEquals(setOf(Genre.entries.first().id), likedGenres)
        }
    }
}

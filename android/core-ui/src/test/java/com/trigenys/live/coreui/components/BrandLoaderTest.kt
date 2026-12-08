package com.trigenys.live.coreui.components

import android.provider.Settings
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.github.takahirom.roborazzi.captureRoboImage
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
class BrandLoaderTest {

    @get:Rule
    val compose = createComposeRule()

    private fun show() {
        compose.setContent {
            TrigenysTheme {
                Box(Modifier.fillMaxSize().background(LiveColors.Background), contentAlignment = Alignment.Center) {
                    BrandLoader()
                }
            }
        }
    }

    @Test
    fun brandLoaderIsAnnouncedOnce() {
        show()
        compose.onNodeWithTag("brand-loader").assert(
            SemanticsMatcher.expectValue(SemanticsProperties.ContentDescription, listOf("Chargement de Trigenys Live")),
        )
        compose.onRoot().captureRoboImage("brand_loader.png")
    }

    @Test
    fun reducedMotionShowsStaticArc() {
        val resolver = ApplicationProvider.getApplicationContext<android.content.Context>().contentResolver
        Settings.Global.putFloat(resolver, Settings.Global.ANIMATOR_DURATION_SCALE, 0f)
        show()
        compose.onNodeWithTag("brand-loader").assertExists()
        compose.onRoot().captureRoboImage("brand_loader_reduced_motion.png")
    }
}

package com.trigenys.live

import android.graphics.Color
import android.os.Bundle
import android.os.SystemClock
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.trigenys.live.coreui.components.BrandLoader
import com.trigenys.live.coreui.theme.LiveColors
import com.trigenys.live.coreui.theme.TrigenysTheme
import kotlinx.coroutines.flow.map

/** Plafond du splash système : au-delà, le loader de marque prend le relais, l'écran n'est jamais bloqué. */
internal const val SPLASH_MAX_MILLIS = 1_200L

class MainActivity : ComponentActivity() {
    /** Vrai dès que la destination de départ est connue (préférences lues). Lu et écrit sur le thread principal. */
    private var startResolved = false

    override fun onCreate(savedInstanceState: Bundle?) {
        // Avant super.onCreate : remplace le thème de démarrage par Theme.TrigenysLive.
        val splash = installSplashScreen()
        // Barres système transparentes et icônes claires : la vidéo occupe tout l'écran.
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
        )
        super.onCreate(savedInstanceState)
        val shownAt = SystemClock.uptimeMillis()
        splash.setKeepOnScreenCondition {
            !startResolved && SystemClock.uptimeMillis() - shownAt < SPLASH_MAX_MILLIS
        }
        val container = (application as TrigenysLiveApp).container
        setContent {
            TrigenysTheme {
                AppRoot(container, onStartResolved = { startResolved = true })
            }
        }
    }
}

@Composable
private fun AppRoot(container: AppContainer, onStartResolved: () -> Unit) {
    // La destination de départ dépend de l'onboarding : on attend la première lecture des préférences.
    val onboardingFlow = remember(container) {
        container.preferences.preferences.map<_, Boolean?> { it.onboardingDone }
    }
    val onboardingDone by onboardingFlow.collectAsStateWithLifecycle(initialValue = null)
    when (val done = onboardingDone) {
        // Lecture plus longue que le splash : le loader de marque, dans la continuité du splash.
        null -> StartupLoader()
        else -> {
            SideEffect { onStartResolved() }
            LiveNavHost(container = container, startOnFeed = done)
        }
    }
}

/** Même fond que le splash système et loader de marque centré. */
@Composable
internal fun StartupLoader() {
    Box(Modifier.fillMaxSize().background(LiveColors.Background), contentAlignment = Alignment.Center) {
        BrandLoader()
    }
}

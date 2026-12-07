package com.trigenys.live

import android.graphics.Color
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.trigenys.live.coreui.theme.LiveColors
import com.trigenys.live.coreui.theme.TrigenysTheme
import kotlinx.coroutines.flow.map

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        // Barres système transparentes et icônes claires : la vidéo occupe tout l'écran.
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
        )
        super.onCreate(savedInstanceState)
        val container = (application as TrigenysLiveApp).container
        setContent {
            TrigenysTheme {
                AppRoot(container)
            }
        }
    }
}

@Composable
private fun AppRoot(container: AppContainer) {
    // La destination de départ dépend de l'onboarding : on attend la première lecture des préférences.
    val onboardingFlow = remember(container) {
        container.preferences.preferences.map<_, Boolean?> { it.onboardingDone }
    }
    val onboardingDone by onboardingFlow.collectAsStateWithLifecycle(initialValue = null)
    when (val done = onboardingDone) {
        null -> Box(Modifier.fillMaxSize().background(LiveColors.Background))
        else -> LiveNavHost(container = container, startOnFeed = done)
    }
}

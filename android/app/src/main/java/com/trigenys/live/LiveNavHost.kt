package com.trigenys.live

import androidx.activity.ComponentActivity
import androidx.activity.compose.LocalActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import com.trigenys.live.coreui.components.BottomBarItem
import com.trigenys.live.coreui.components.LiveBottomBar
import com.trigenys.live.coreui.icons.LiveIcons
import com.trigenys.live.coreui.theme.LiveColors
import com.trigenys.live.feature.channels.ChannelsRoute
import com.trigenys.live.feature.channels.ChannelsViewModel
import com.trigenys.live.feature.feed.FeedRoute
import com.trigenys.live.feature.feed.FeedViewModel
import com.trigenys.live.feature.onboarding.OnboardingRoute
import com.trigenys.live.feature.onboarding.OnboardingViewModel
import com.trigenys.live.settings.SettingsRoute
import com.trigenys.live.settings.SettingsViewModel
import com.trigenys.live.update.SessionInstaller

internal object Routes {
    const val ONBOARDING = "onboarding"
    const val FEED = "feed"
    const val CHANNELS = "channels"
    const val SETTINGS = "settings"
}

private val Tabs = listOf(
    BottomBarItem(Routes.FEED, "Direct", LiveIcons.Tv),
    BottomBarItem(Routes.CHANNELS, "Chaînes", LiveIcons.List),
    BottomBarItem(Routes.SETTINGS, "Réglages", LiveIcons.Settings),
)

@Composable
internal fun LiveNavHost(container: AppContainer, startOnFeed: Boolean) {
    val nav = rememberNavController()
    // Décidée une seule fois : terminer l'onboarding ne doit pas reconstruire le graphe.
    val start = remember { if (startOnFeed) Routes.FEED else Routes.ONBOARDING }
    val route = nav.currentBackStackEntryAsState().value?.destination?.route
    val onTab = route != null && Tabs.any { it.key == route }
    // Lu seulement sur le Direct, pour ne pas créer le lecteur pendant l'onboarding.
    val showBar = onTab && !(route == Routes.FEED && feedFullscreen(container))

    Column(Modifier.fillMaxSize().background(LiveColors.Background)) {
        NavHost(
            navController = nav,
            startDestination = start,
            // La barre du bas porte la marge des boutons système : les écrans ne l'ajoutent pas en double.
            modifier = Modifier
                .weight(1f)
                .then(if (showBar) Modifier.consumeWindowInsets(WindowInsets.navigationBars) else Modifier),
        ) {
            composable(Routes.ONBOARDING) {
                OnboardingRoute(
                    viewModel = viewModel(factory = OnboardingViewModel.factory(container.preferences)),
                    onFinished = {
                        nav.navigate(Routes.FEED) { popUpTo(Routes.ONBOARDING) { inclusive = true } }
                    },
                )
            }
            composable(Routes.FEED) {
                FeedRoute(viewModel = feedViewModel(container))
            }
            composable(Routes.CHANNELS) {
                val feed = feedViewModel(container)
                ChannelsRoute(
                    viewModel = viewModel(factory = ChannelsViewModel.factory(container.catalogue, container.preferences)),
                    onSelect = { id ->
                        feed.selectChannel(id)
                        nav.goToTab(Routes.FEED)
                    },
                )
            }
            composable(Routes.SETTINGS) {
                SettingsRoute(
                    viewModel = viewModel(factory = SettingsViewModel.factory(container.preferences, container.updates, BuildConfig.VERSION_NAME, BuildConfig.VERSION_CODE, SessionInstaller.failures)),
                    netLogFiles = container.netLogs::files,
                )
            }
        }
        if (showBar) LiveBottomBar(items = Tabs, selected = route, onSelect = nav::goToTab)
    }
}

/** Un seul exemplaire par onglet ; Retour depuis un onglet ramène au Direct. */
private fun NavHostController.goToTab(route: String) = navigate(route) {
    popUpTo(Routes.FEED)
    launchSingleTop = true
}

@Composable
private fun feedFullscreen(container: AppContainer): Boolean {
    val state by feedViewModel(container).state.collectAsStateWithLifecycle()
    return state.fullscreen
}

/**
 * Le fil vit à l'échelle de l'activité : la liste des chaînes y sélectionne une chaîne
 * puis revient au fil, qui garde son lecteur sans le recréer.
 */
@Composable
private fun feedViewModel(container: AppContainer): FeedViewModel {
    val activity = LocalActivity.current as ComponentActivity
    return viewModel(
        viewModelStoreOwner = activity,
        factory = FeedViewModel.factory(
            catalogueRepository = container.catalogue,
            preferences = container.preferences,
            connectivity = container.connectivity,
            playerFactory = container::newPlayer,
        ),
    )
}

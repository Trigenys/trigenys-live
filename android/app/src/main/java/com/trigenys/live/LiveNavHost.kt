package com.trigenys.live

import androidx.activity.ComponentActivity
import androidx.activity.compose.LocalActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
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

@Composable
internal fun LiveNavHost(container: AppContainer, startOnFeed: Boolean) {
    val nav = rememberNavController()
    // Décidée une seule fois : terminer l'onboarding ne doit pas reconstruire le graphe.
    val start = remember { if (startOnFeed) Routes.FEED else Routes.ONBOARDING }
    NavHost(navController = nav, startDestination = start) {
        composable(Routes.ONBOARDING) {
            OnboardingRoute(
                viewModel = viewModel(factory = OnboardingViewModel.factory(container.preferences)),
                onFinished = {
                    nav.navigate(Routes.FEED) { popUpTo(Routes.ONBOARDING) { inclusive = true } }
                },
            )
        }
        composable(Routes.FEED) {
            FeedRoute(
                viewModel = feedViewModel(container),
                onOpenChannels = { nav.navigate(Routes.CHANNELS) { launchSingleTop = true } },
            )
        }
        composable(Routes.CHANNELS) {
            val feed = feedViewModel(container)
            ChannelsRoute(
                viewModel = viewModel(factory = ChannelsViewModel.factory(container.catalogue, container.preferences)),
                onBack = { nav.popBackStack() },
                onSelect = { id ->
                    feed.selectChannel(id)
                    nav.popBackStack(Routes.FEED, inclusive = false)
                },
                onOpenSettings = { nav.navigate(Routes.SETTINGS) { launchSingleTop = true } },
            )
        }
        composable(Routes.SETTINGS) {
            SettingsRoute(
                viewModel = viewModel(factory = SettingsViewModel.factory(container.preferences, container.updates, BuildConfig.VERSION_NAME, BuildConfig.VERSION_CODE, SessionInstaller.failures)),
                onBack = { nav.popBackStack() },
            )
        }
    }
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

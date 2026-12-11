package com.trigenys.live

import android.content.Context
import com.trigenys.live.data.catalogue.AssetCatalogueRepository
import com.trigenys.live.data.catalogue.CatalogueRepository
import com.trigenys.live.data.net.AndroidConnectivityMonitor
import com.trigenys.live.data.net.ConnectivityMonitor
import com.trigenys.live.data.prefs.DataStorePreferencesRepository
import com.trigenys.live.data.prefs.PreferencesRepository
import com.trigenys.live.player.ExoLivePlayer
import com.trigenys.live.player.LivePlayer
import com.trigenys.live.player.PlaybackAlgo
import com.trigenys.live.update.HttpUpdateSource
import com.trigenys.live.update.UpdateSource
import com.trigenys.live.update.parseMirrors
import java.io.File
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking

/** Injection manuelle : une seule instance de chaque dépendance pour tout le processus. */
class AppContainer(context: Context) {
    private val appContext = context.applicationContext

    val preferences: PreferencesRepository by lazy { DataStorePreferencesRepository.create(appContext) }
    val catalogue: CatalogueRepository by lazy { AssetCatalogueRepository(appContext) }
    val connectivity: ConnectivityMonitor by lazy { AndroidConnectivityMonitor(appContext) }

    val updates: UpdateSource by lazy { HttpUpdateSource(parseMirrors(BuildConfig.UPDATE_MIRRORS), File(appContext.cacheDir, "updates")) }

    /** Le lecteur appartient au fil (créé et libéré avec lui), d'où une fabrique plutôt qu'une instance. */
    fun newPlayer(): LivePlayer {
        // shortcut: lecture synchrone d'une préférence locale à la création du lecteur ; à remplacer par un flux si elle devient lente.
        val prefs = runBlocking { preferences.preferences.first() }
        return ExoLivePlayer(appContext, if (prefs.algoV6) PlaybackAlgo.V6 else PlaybackAlgo.ExoDefault, prefs.debugPanel)
    }
}

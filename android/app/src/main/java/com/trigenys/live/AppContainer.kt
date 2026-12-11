package com.trigenys.live

import android.content.Context
import com.trigenys.live.data.catalogue.AssetCatalogueRepository
import com.trigenys.live.data.catalogue.CatalogueRepository
import com.trigenys.live.data.net.AndroidConnectivityMonitor
import com.trigenys.live.data.net.ConnectivityMonitor
import com.trigenys.live.data.net.AndroidNetworkIdentity
import com.trigenys.live.data.net.NetworkIdentity
import com.trigenys.live.data.prefs.DataStorePreferencesRepository
import com.trigenys.live.data.prefs.PreferencesRepository
import com.trigenys.live.data.v6.V6MemoryStore
import com.trigenys.live.player.ExoLivePlayer
import com.trigenys.live.player.LivePlayer
import com.trigenys.live.player.PlaybackAlgo
import com.trigenys.live.player.v6.MemoireCodec
import com.trigenys.live.player.v6.V6MemorySession
import com.trigenys.live.update.HttpUpdateSource
import com.trigenys.live.update.UpdateSource
import com.trigenys.live.update.parseMirrors
import java.io.File
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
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
        if (!prefs.algoV6) return ExoLivePlayer(appContext, PlaybackAlgo.ExoDefault, prefs.debugPanel)
        val key = network.current()
        // shortcut: lecture disque synchrone (une entrée courte), seulement à la première ouverture d'une session réseau.
        val depart = v6Session.open(key) { MemoireCodec.decode(runBlocking { v6Memory.load(key) }) }
        return ExoLivePlayer(appContext, PlaybackAlgo.V6, prefs.debugPanel, depart) { out ->
            if (v6Session.close(key, network.current(), out)) io.launch { v6Memory.save(key, MemoireCodec.encode(out)) }
        }
    }

    private val network: NetworkIdentity by lazy { AndroidNetworkIdentity(appContext) }
    private val v6Memory by lazy { V6MemoryStore.create(appContext) }
    private val v6Session = V6MemorySession()
    private val io = CoroutineScope(SupervisorJob() + Dispatchers.IO)
}

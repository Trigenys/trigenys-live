package com.trigenys.live.feature.feed

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.trigenys.live.data.catalogue.Catalogue
import com.trigenys.live.data.catalogue.CatalogueRepository
import com.trigenys.live.data.catalogue.Channel
import com.trigenys.live.data.catalogue.FeedOrdering
import com.trigenys.live.data.net.ConnectivityMonitor
import com.trigenys.live.data.prefs.PreferencesRepository
import com.trigenys.live.data.prefs.UserPreferences
import com.trigenys.live.data.usage.DataSaverMode
import com.trigenys.live.player.LivePlayer
import com.trigenys.live.player.LiveSource
import com.trigenys.live.player.PlaybackAlgo
import com.trigenys.live.player.PlaybackStatus
import com.trigenys.live.player.PlayerState
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.onStart
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

enum class FeedTab(val label: String) { FOR_YOU("Pour toi"), FAVORITES("Favoris") }

data class FeedUiState(
    val loading: Boolean = true,
    val catalogueError: Boolean = false,
    val tab: FeedTab = FeedTab.FOR_YOU,
    val channels: List<Channel> = emptyList(),
    val index: Int = 0,
    val favorites: Set<String> = emptySet(),
    val online: Boolean = true,
    val dataSaver: DataSaverMode = DataSaverMode.DEFAULT,
    val fullscreen: Boolean = false,
    val controlsVisible: Boolean = true,
    val player: PlayerState = PlayerState(),
) {
    val current: Channel? get() = channels.getOrNull(index)

    /** Voisin dans le flux, en boucle : le flux n'a ni début ni fin. */
    fun neighbour(step: Int): Channel? =
        if (channels.isEmpty()) null else channels[Math.floorMod(index + step, channels.size)]

    val isFavorite: Boolean get() = current?.id?.let { it in favorites } ?: false

    /** Statut de la chaîne affichée ; tant que le lecteur n'a pas basculé dessus, elle charge. */
    val status: PlaybackStatus
        get() = if (current != null && player.sourceId == current?.id) player.status else PlaybackStatus.Loading
}

@OptIn(ExperimentalCoroutinesApi::class)
class FeedViewModel(
    private val catalogueRepository: CatalogueRepository,
    private val preferences: PreferencesRepository,
    connectivity: ConnectivityMonitor,
    /** Fabrique du lecteur, qui lit elle-même l'interrupteur v6 ; rappelée quand il change. */
    private val playerFactory: () -> LivePlayer,
) : ViewModel() {

    private val _player = MutableStateFlow(playerFactory())

    /** Lecteur possédé par ce ViewModel : remplacé quand l'algorithme change, libéré avec lui. */
    val player: StateFlow<LivePlayer> = _player
    private val current: LivePlayer get() = _player.value
    private var maxKbps: Int? = null

    private data class Local(
        val tab: FeedTab = FeedTab.FOR_YOU,
        val currentId: String? = null,
        val fullscreen: Boolean = false,
        val controlsVisible: Boolean = true,
        val active: Boolean = false,
    )

    private data class Loaded(val catalogue: Catalogue? = null, val error: Boolean = false)

    private val local = MutableStateFlow(Local())
    private val loaded = MutableStateFlow(Loaded())
    private var hideJob: Job? = null
    private var lastPlayedId: String? = null

    private val prefs = preferences.preferences.onStart { emit(UserPreferences()) }

    val state: StateFlow<FeedUiState> = combine(
        loaded,
        prefs,
        connectivity.isOnline().onStart { emit(true) },
        _player.flatMapLatest { it.state },
        local,
    ) { l, p, online, playerState, ui ->
        val ranked = l.catalogue?.let { FeedOrdering.rank(it.activeChannels, p.likedGenres, p.languages) }.orEmpty()
        val channels = if (ui.tab == FeedTab.FAVORITES) ranked.filter { it.id in p.favorites } else ranked
        val index = channels.indexOfFirst { it.id == ui.currentId }.takeIf { it >= 0 } ?: 0
        FeedUiState(
            loading = l.catalogue == null && !l.error,
            catalogueError = l.error,
            tab = ui.tab,
            channels = channels,
            index = index,
            favorites = p.favorites,
            online = online,
            dataSaver = p.dataSaver,
            fullscreen = ui.fullscreen,
            controlsVisible = ui.controlsVisible,
            player = playerState,
        )
    }.stateIn(viewModelScope, SharingStarted.Eagerly, FeedUiState())

    private val activeFlow = local.map { it.active }

    init {
        current.setMuted(false) // son activé par défaut
        viewModelScope.launch {
            loaded.value = runCatching { catalogueRepository.load() }
                .fold({ Loaded(catalogue = it) }, { Loaded(error = true) })
        }
        viewModelScope.launch {
            prefs.map { it.dataSaver }.distinctUntilChanged().collect {
                maxKbps = it.maxKbps
                current.setMaxBitrate(it.maxKbps)
            }
        }
        viewModelScope.launch {
            // Sans valeur par défaut au départ : un faux « v6 désactivé » recréerait le lecteur pour rien.
            val algo = preferences.preferences.map { if (it.algoV6) PlaybackAlgo.V6 else PlaybackAlgo.ExoDefault }
            combine(state, activeFlow, algo) { s, active, a -> PlayRequest(s.current, s.online, active, a) }
                .distinctUntilChanged()
                .collect(::applyPlayback)
        }
        showControls()
    }

    private data class PlayRequest(val channel: Channel?, val online: Boolean, val active: Boolean, val algo: PlaybackAlgo)

    private fun applyPlayback(r: PlayRequest) {
        val channel = r.channel
        when {
            !r.active -> if (lastPlayedId != null) current.pause() // rien à mettre en pause avant la première lecture
            channel == null -> {
                current.stop()
                lastPlayedId = null
            }
            !r.online -> Unit // le tampon continue ; la reprise se fait au retour du réseau
            current.algo != r.algo -> {
                replacePlayer()
                play(channel)
            }
            channel.id != lastPlayedId -> play(channel)
            else -> current.resume()
        }
    }

    private fun play(channel: Channel) {
        current.play(LiveSource(channel.id, channel.primaryStream.url, channel.streams.drop(1).map { it.url }))
        lastPlayedId = channel.id
    }

    /** L'interrupteur v6 a changé : l'ancien lecteur est libéré d'abord (mémoire v6 et journal réseau clos), puis recréé. */
    private fun replacePlayer() {
        val old = current
        val muted = old.state.value.muted
        old.release()
        _player.value = playerFactory().apply {
            setMuted(muted)
            setMaxBitrate(maxKbps)
        }
    }

    /** L'écran du flux est visible (ou non) : on ne consomme pas de données en arrière-plan. */
    fun setActive(active: Boolean) = local.update { it.copy(active = active) }

    fun next() = move(1)

    fun previous() = move(-1)

    private fun move(step: Int) {
        val target = state.value.neighbour(step) ?: return
        local.update { it.copy(currentId = target.id) }
        showControls()
    }

    fun selectTab(tab: FeedTab) {
        local.update { it.copy(tab = tab) }
        showControls()
    }

    /** Choix depuis la liste des chaînes : on revient sur « Pour toi » si besoin. */
    fun selectChannel(id: String) {
        local.update { ui ->
            val tab = if (ui.tab == FeedTab.FAVORITES && id !in state.value.favorites) FeedTab.FOR_YOU else ui.tab
            ui.copy(tab = tab, currentId = id)
        }
        showControls()
    }

    fun toggleFavorite() {
        val id = state.value.current?.id ?: return
        viewModelScope.launch { preferences.toggleFavorite(id) }
        showControls()
    }

    fun toggleMute() {
        current.setMuted(!current.state.value.muted)
        showControls()
    }

    fun togglePause() {
        if (current.state.value.status == PlaybackStatus.Paused) current.resume() else current.pause()
        showControls()
    }

    fun setFullscreen(fullscreen: Boolean) {
        local.update { it.copy(fullscreen = fullscreen) }
        showControls()
    }

    fun setDataSaver(mode: DataSaverMode) {
        viewModelScope.launch { preferences.setDataSaver(mode) }
        showControls()
    }

    fun showControls() {
        local.update { it.copy(controlsVisible = true) }
        hideJob?.cancel()
        hideJob = viewModelScope.launch {
            delay(CONTROLS_TIMEOUT_MS)
            local.update { it.copy(controlsVisible = false) }
        }
    }

    fun toggleControls() {
        if (local.value.controlsVisible) {
            hideJob?.cancel()
            local.update { it.copy(controlsVisible = false) }
        } else {
            showControls()
        }
    }

    override fun onCleared() {
        current.release()
    }

    companion object {
        const val CONTROLS_TIMEOUT_MS = 4_000L

        fun factory(
            catalogueRepository: CatalogueRepository,
            preferences: PreferencesRepository,
            connectivity: ConnectivityMonitor,
            playerFactory: () -> LivePlayer,
        ): ViewModelProvider.Factory = viewModelFactory {
            initializer { FeedViewModel(catalogueRepository, preferences, connectivity, playerFactory) }
        }
    }
}

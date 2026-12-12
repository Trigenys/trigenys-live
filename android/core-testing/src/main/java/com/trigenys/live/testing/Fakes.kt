package com.trigenys.live.testing

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import com.trigenys.live.data.catalogue.Catalogue
import com.trigenys.live.data.catalogue.CatalogueRepository
import com.trigenys.live.data.catalogue.Channel
import com.trigenys.live.data.catalogue.Stream
import com.trigenys.live.data.net.ConnectivityMonitor
import com.trigenys.live.data.prefs.PreferencesRepository
import com.trigenys.live.data.prefs.UserPreferences
import com.trigenys.live.data.usage.DataSaverMode
import com.trigenys.live.player.LivePlayer
import com.trigenys.live.player.LiveSource
import com.trigenys.live.player.PlaybackStatus
import com.trigenys.live.player.PlaybackAlgo
import com.trigenys.live.player.PlayerState
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update

/** Lecteur en mémoire : chaque appel est journalisé et l'état se pilote depuis le test. */
class FakeLivePlayer(override val algo: PlaybackAlgo = PlaybackAlgo.ExoDefault) : LivePlayer {
    private val _state = MutableStateFlow(PlayerState())
    override val state: StateFlow<PlayerState> = _state.asStateFlow()

    val calls = mutableListOf<String>()
    val sources = mutableListOf<LiveSource>()
    var released = false
        private set

    override fun play(source: LiveSource) {
        calls += "play:${source.id}"
        sources += source
        _state.update { it.copy(sourceId = source.id, status = PlaybackStatus.Loading) }
    }

    override fun pause() {
        calls += "pause"
        _state.update { if (it.sourceId == null) it else it.copy(status = PlaybackStatus.Paused) }
    }

    override fun resume() {
        calls += "resume"
        _state.update { if (it.sourceId == null) it else it.copy(status = PlaybackStatus.Playing) }
    }

    override fun stop() {
        calls += "stop"
        _state.update { it.copy(sourceId = null, status = PlaybackStatus.Idle) }
    }

    override fun setMuted(muted: Boolean) {
        _state.update { it.copy(muted = muted) }
    }

    override fun setMaxBitrate(kbps: Int?) {
        _state.update { it.copy(maxBitrateKbps = kbps) }
    }

    override fun release() {
        released = true
    }

    /** Simule un changement d'état venu du moteur (premier rendu, coupure…). */
    fun emit(status: PlaybackStatus) {
        _state.update { it.copy(status = status) }
    }

    @Composable
    override fun VideoContent(modifier: Modifier, fill: Boolean) {
        Box(modifier.background(Color.DarkGray).testTag("video"))
    }
}

class InMemoryPreferencesRepository(initial: UserPreferences = UserPreferences()) : PreferencesRepository {
    val current = MutableStateFlow(initial)
    override val preferences: Flow<UserPreferences> = current

    override suspend fun completeOnboarding(likedGenres: Set<String>, languages: Set<String>) {
        current.update { it.copy(likedGenres = likedGenres, languages = languages, onboardingDone = true) }
    }

    override suspend fun setDataSaver(mode: DataSaverMode) {
        current.update { it.copy(dataSaver = mode) }
    }

    override suspend fun setTelemetryConsent(granted: Boolean) {
        current.update { it.copy(telemetryConsent = granted) }
    }

    override suspend fun toggleFavorite(channelId: String) {
        current.update {
            it.copy(favorites = if (channelId in it.favorites) it.favorites - channelId else it.favorites + channelId)
        }
    }

    override suspend fun setAlgoV6(enabled: Boolean) {
        current.update { it.copy(algoV6 = enabled) }
    }

    override suspend fun setDebugPanel(enabled: Boolean) {
        current.update { it.copy(debugPanel = enabled) }
    }
}

class FakeConnectivity(online: Boolean = true) : ConnectivityMonitor {
    val online = MutableStateFlow(online)
    override fun isOnline(): Flow<Boolean> = online
}

/** Chaînes de test : aucune URL réelle, domaine réservé `.invalid` (RFC 2606). */
object TestChannels {
    fun channel(
        id: String,
        name: String = id.replaceFirstChar { it.uppercase() },
        genres: List<String> = listOf("info"),
        languages: List<String> = listOf("fr"),
        active: Boolean = true,
        backupStreams: Int = 0,
    ) = Channel(
        id = id,
        name = name,
        mono = name.take(2).uppercase(),
        color = "#3355AA",
        country = "CM",
        languages = languages,
        genres = genres,
        streams = listOf(Stream(url = "https://streams.invalid/$id/index.m3u8")) +
            (1..backupStreams).map { Stream(url = "https://streams.invalid/$id/backup$it/index.m3u8") },
        active = active,
        nowPlaying = "Programme de $name",
        next = "Suite de $name",
    )

    val sample: List<Channel> = listOf(
        channel("alpha", "Alpha Info", genres = listOf("info"), languages = listOf("fr")),
        channel("bravo", "Bravo Sport", genres = listOf("sport"), languages = listOf("fr", "en")),
        channel("charlie", "Charlie Musique", genres = listOf("musique"), languages = listOf("en")),
        channel("delta", "Délta Ciné", genres = listOf("films"), languages = listOf("fr")),
        channel("echo", "Echo Off", active = false),
    )

    fun repository(channels: List<Channel> = sample): CatalogueRepository =
        CatalogueRepository { Catalogue(schemaVersion = 1, demo = true, channels = channels) }

    fun failingRepository(): CatalogueRepository = CatalogueRepository { error("catalogue indisponible") }
}

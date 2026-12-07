package com.trigenys.live.player

import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update

/**
 * Lecteur factice pour les tests, les aperçus et les captures : il enregistre les appels
 * et laisse le test imposer l'état ([emit]).
 */
class FakeLivePlayer(initial: PlayerState = PlayerState()) : LivePlayer {
    private val _state = MutableStateFlow(initial)
    override val state: StateFlow<PlayerState> = _state

    val played = mutableListOf<LiveSource>()
    var released = false
        private set

    fun emit(status: PlaybackStatus) = _state.update { it.copy(status = status) }

    override fun play(source: LiveSource) {
        played += source
        _state.update { it.copy(sourceId = source.id, status = PlaybackStatus.Loading) }
    }

    override fun pause() = _state.update { it.copy(status = PlaybackStatus.Paused) }

    override fun resume() = _state.update { it.copy(status = PlaybackStatus.Playing) }

    override fun stop() = _state.update { it.copy(sourceId = null, status = PlaybackStatus.Idle) }

    override fun setMuted(muted: Boolean) = _state.update { it.copy(muted = muted) }

    override fun setMaxBitrate(kbps: Int?) = _state.update { it.copy(maxBitrateKbps = kbps) }

    override fun release() {
        released = true
    }

    @Composable
    override fun VideoContent(modifier: Modifier, fill: Boolean) {
        Box(modifier)
    }
}

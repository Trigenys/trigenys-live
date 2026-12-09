package com.trigenys.live.player

import android.content.Context
import androidx.annotation.OptIn
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.VideoSize
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.compose.ContentFrame
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update

/**
 * Lecteur HLS fondé sur Media3/ExoPlayer, sélection de qualité automatique plafonnée par
 * l'économie de données. Une seule instance pour toute l'application, utilisée sur le thread principal.
 */
@OptIn(UnstableApi::class)
class ExoLivePlayer(context: Context) : LivePlayer {

    private val exo: ExoPlayer = ExoPlayer.Builder(context.applicationContext).build()
    private val _state = MutableStateFlow(PlayerState())
    override val state: StateFlow<PlayerState> = _state.asStateFlow()

    private var firstFrameRendered = false
    private var error: String? = null
    private var current: LiveSource? = null
    private val fallbacks = ArrayDeque<String>()

    private val listener = object : Player.Listener {
        override fun onPlaybackStateChanged(playbackState: Int) = publish()

        override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) = publish()

        override fun onRenderedFirstFrame() {
            firstFrameRendered = true
            publish()
        }

        override fun onPlayerError(e: PlaybackException) {
            // Flux mort : on passe au flux de secours de la chaîne avant de montrer une erreur.
            val next = fallbacks.removeFirstOrNull()
            val source = current
            if (next != null && source != null) {
                firstFrameRendered = false
                load(source.id, next)
                return
            }
            error = e.errorCodeName
            publish()
        }

        override fun onVideoSizeChanged(videoSize: VideoSize) {
            _state.update { it.copy(videoHeight = videoSize.height.takeIf { h -> h > 0 }) }
        }
    }

    init {
        exo.addListener(listener)
    }

    override fun play(source: LiveSource) {
        firstFrameRendered = false
        error = null
        current = source
        fallbacks.clear()
        fallbacks.addAll(source.fallbackUrls)
        _state.update { it.copy(sourceId = source.id, videoHeight = null) }
        load(source.id, source.url)
    }

    private fun load(id: String, url: String) {
        exo.setMediaItem(
            MediaItem.Builder().setMediaId(id).setUri(url).setMimeType(MimeTypes.APPLICATION_M3U8).build(),
        )
        exo.prepare()
        exo.playWhenReady = true
        publish()
    }

    override fun pause() {
        exo.playWhenReady = false
    }

    override fun resume() {
        val failed = current
        if (error != null && failed != null) {
            // Après une erreur, « reprendre » repart du premier flux de la chaîne.
            play(failed)
            return
        }
        exo.playWhenReady = true
    }

    override fun stop() {
        exo.stop()
        exo.clearMediaItems()
        current = null
        fallbacks.clear()
        firstFrameRendered = false
        error = null
        _state.update { it.copy(sourceId = null, videoHeight = null) }
        publish()
    }

    override fun setMuted(muted: Boolean) {
        exo.volume = if (muted) 0f else 1f
        _state.update { it.copy(muted = muted) }
    }

    override fun setMaxBitrate(kbps: Int?) {
        exo.trackSelectionParameters = exo.trackSelectionParameters.buildUpon()
            .setMaxVideoBitrate(kbps?.let { it * 1000 } ?: Int.MAX_VALUE)
            .build()
        _state.update { it.copy(maxBitrateKbps = kbps) }
    }

    override fun release() {
        exo.removeListener(listener)
        exo.release()
    }

    @Composable
    override fun VideoContent(modifier: Modifier, fill: Boolean) {
        ContentFrame(
            player = exo,
            modifier = modifier,
            contentScale = if (fill) ContentScale.Crop else ContentScale.Fit,
        )
    }

    private fun publish() {
        val engine = when (exo.playbackState) {
            Player.STATE_BUFFERING -> StatusMapper.EngineState.BUFFERING
            Player.STATE_READY -> StatusMapper.EngineState.READY
            Player.STATE_ENDED -> StatusMapper.EngineState.ENDED
            else -> StatusMapper.EngineState.IDLE
        }
        val status = StatusMapper.map(engine, exo.playWhenReady, firstFrameRendered, error)
        _state.update { it.copy(status = status) }
    }
}

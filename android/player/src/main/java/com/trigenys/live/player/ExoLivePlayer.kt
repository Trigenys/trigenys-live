package com.trigenys.live.player

import android.content.Context
import androidx.annotation.OptIn
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.VideoSize
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.TransferListener
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.analytics.AnalyticsListener
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.source.LoadEventInfo
import androidx.media3.exoplayer.source.MediaLoadData
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector
import com.trigenys.live.elastique.Memoire
import com.trigenys.live.netlogger.NetLogger
import com.trigenys.live.player.v6.MemoireDepart
import com.trigenys.live.player.v6.OutageDetector
import com.trigenys.live.player.v6.ThroughputMeter
import com.trigenys.live.player.v6.V6Engine
import com.trigenys.live.player.v6.V6SpeedControl
import com.trigenys.live.player.v6.V6TrackSelectionFactory
import androidx.media3.ui.compose.ContentFrame
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update

/**
 * Lecteur HLS fondé sur Media3/ExoPlayer, sélection de qualité automatique plafonnée par
 * l'économie de données. Une instance à la fois, recréée quand l'algorithme change ; utilisée sur le thread principal.
 */
@OptIn(UnstableApi::class)
class ExoLivePlayer(
    context: Context,
    override val algo: PlaybackAlgo = PlaybackAlgo.ExoDefault,
    private val debugPanel: Boolean = false,
    private val memory: MemoireDepart = MemoireDepart(null, false),
    private val onMemory: (Memoire) -> Unit = {}, // mémoire réseau apprise, remise à la libération du lecteur
    private val netLog: NetLogger? = null, // journal réseau local, seulement si l'utilisateur a consenti (REQ-09)
) : LivePlayer {

    private val clockS: () -> Double = { System.nanoTime() / 1e9 }
    private val engine: V6Engine? = if (algo == PlaybackAlgo.V6) V6Engine(clockS, memory.memoire, memory.reprise) { d -> _state.update { it.copy(debug = d) } } else null
    private val exo: ExoPlayer = buildExo(context.applicationContext)

    /**
     * ExoDefault : lecteur inchangé (le journal réseau, s'il est consenti, ne fait qu'écouter les transferts).
     * V6 : sélection, vitesse et mesures confiées au cœur v6.
     */
    private fun buildExo(app: Context): ExoPlayer {
        val engine = engine
        val log = netLog
        if (engine == null && log == null) return ExoPlayer.Builder(app).build()
        val outages = OutageDetector { now, dead ->
            engine?.onOutage(dead)
            log?.onOutage(now, dead)
        }
        val meter = engine?.let { ThroughputMeter() } // sans cœur, personne ne réclame les mesures
        val transfers = object : TransferListener {
            override fun onTransferInitializing(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean) {
                if (isNetwork) log?.onTransferInitializing(dataSpec, clockS(), segment = dataSpec.uri.lastPathSegment?.endsWith(".m3u8") != true)
            }
            override fun onTransferStart(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean) {
                if (isNetwork) {
                    outages.onTransferStart(clockS())
                    meter?.onTransferStart(dataSpec.uri.toString(), clockS())
                    log?.onTransferStart(dataSpec, clockS())
                }
            }
            override fun onBytesTransferred(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean, bytesTransferred: Int) {
                if (isNetwork) {
                    outages.onBytes(clockS(), bytesTransferred)
                    meter?.onBytes(dataSpec.uri.toString(), clockS(), bytesTransferred)
                    log?.onBytes(dataSpec, clockS(), bytesTransferred)
                }
            }
            override fun onTransferEnd(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean) {
                if (isNetwork) {
                    outages.onTransferEnd(clockS())
                    meter?.onTransferEnd(dataSpec.uri.toString(), clockS())
                    log?.onTransferEnd(dataSpec, clockS())
                }
            }
        }
        val http = DefaultHttpDataSource.Factory().setTransferListener(transfers)
        val sources = DefaultMediaSourceFactory(DefaultDataSource.Factory(app, http))
        if (engine == null || meter == null) return ExoPlayer.Builder(app).setMediaSourceFactory(sources).build()
        http.setConnectTimeoutMs(V6_HTTP_TIMEOUT_MS).setReadTimeoutMs(V6_HTTP_TIMEOUT_MS)
        val exo = ExoPlayer.Builder(app)
            .setMediaSourceFactory(sources)
            .setTrackSelector(DefaultTrackSelector(app, V6TrackSelectionFactory(engine, clockS)))
            .setLivePlaybackSpeedControl(V6SpeedControl(engine))
            .build()
        exo.addAnalyticsListener(object : AnalyticsListener {
            override fun onLoadCompleted(eventTime: AnalyticsListener.EventTime, loadEventInfo: LoadEventInfo, mediaLoadData: MediaLoadData) {
                // Segments vidéo seulement ; débit de la seconde moitié du transfert, rattaché par l'URI.
                if (mediaLoadData.dataType == C.DATA_TYPE_MEDIA && mediaLoadData.trackType == C.TRACK_TYPE_VIDEO) {
                    val kbps = meter.claim(loadEventInfo.dataSpec.uri.toString()) ?: meter.claim(loadEventInfo.uri.toString())
                    if (kbps != null) engine.observe(kbps)
                    engine.onSegmentAppended(exo.totalBufferedDuration / 1e3)
                }
            }
        })
        return exo
    }
    private val _state = MutableStateFlow(PlayerState())
    override val state: StateFlow<PlayerState> = _state.asStateFlow()

    private var firstFrameRendered = false
    private var error: String? = null
    private var current: LiveSource? = null
    private val fallbacks = ArrayDeque<String>()

    private val listener = object : Player.Listener {
        override fun onPlaybackStateChanged(playbackState: Int) {
            publish()
        }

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
        engine?.reset()
        _state.update { it.copy(sourceId = source.id, videoHeight = null, debug = null) }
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
        engine?.setCap(kbps) // le plafond devient le palier maximal de l'échelle du cœur
        _state.update { it.copy(maxBitrateKbps = kbps) }
    }

    override fun release() {
        engine?.memoryOut()?.let(onMemory)
        exo.removeListener(listener)
        exo.release()
        netLog?.close(clockS())
    }

    @Composable
    override fun VideoContent(modifier: Modifier, fill: Boolean) {
        ContentFrame(
            player = exo,
            modifier = modifier,
            contentScale = if (fill) ContentScale.Crop else ContentScale.Fit,
        )
        if (debugPanel) {
            val d by state.collectAsState()
            d.debug?.let { DebugPanel(it, modifier) }
        }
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

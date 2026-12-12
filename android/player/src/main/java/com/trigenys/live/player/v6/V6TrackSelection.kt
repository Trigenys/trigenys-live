package com.trigenys.live.player.v6

import androidx.media3.common.C
import androidx.media3.common.Timeline
import androidx.media3.common.TrackGroup
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.exoplayer.source.chunk.Chunk
import androidx.media3.exoplayer.source.chunk.MediaChunk
import androidx.media3.exoplayer.source.chunk.MediaChunkIterator
import androidx.media3.exoplayer.trackselection.AdaptiveTrackSelection
import androidx.media3.exoplayer.trackselection.BaseTrackSelection
import androidx.media3.exoplayer.trackselection.ExoTrackSelection
import androidx.media3.exoplayer.trackselection.FixedTrackSelection
import androidx.media3.exoplayer.upstream.BandwidthMeter

/** Sélection vidéo pilotée par le cœur v6 : palier choisi par `chooseBitrate`, abandon par `shouldAbandon`. */
@UnstableApi
class V6TrackSelection(
    group: TrackGroup,
    tracks: IntArray,
    private val engine: V6Engine,
    private val clockS: () -> Double,
) : BaseTrackSelection(group, tracks, C.TRACK_TYPE_VIDEO) {
    private var selected = 0
    private var watchedChunkStartUs = Long.MIN_VALUE
    private var watchedSinceS = 0.0

    init {
        engine.setTracks((0 until length).map { getFormat(it).bitrate / 1000 })
        selected = indexOfKbps(engine.choose(0.0))
    }

    private fun indexOfKbps(kbps: Int?): Int {
        if (kbps == null) return selected
        var best = 0
        for (i in 0 until length) if (getFormat(i).bitrate / 1000 == kbps) best = i
        return best
    }

    override fun getSelectedIndex(): Int = selected

    override fun getSelectionReason(): Int = C.SELECTION_REASON_ADAPTIVE

    override fun getSelectionData(): Any? = null

    override fun updateSelectedTrack(
        playbackPositionUs: Long,
        bufferedDurationUs: Long,
        availableDurationUs: Long,
        queue: MutableList<out MediaChunk>,
        mediaChunkIterators: Array<out MediaChunkIterator>,
    ) {
        selected = indexOfKbps(engine.choose(bufferedDurationUs / 1e6))
    }

    /** Annule le segment en cours s'il ne finira pas avant que le tampon soit vide. */
    override fun shouldCancelChunkLoad(playbackPositionUs: Long, loadingChunk: Chunk, queue: MutableList<out MediaChunk>): Boolean {
        val now = clockS()
        if (loadingChunk.startTimeUs != watchedChunkStartUs) {
            watchedChunkStartUs = loadingChunk.startTimeUs
            watchedSinceS = now
        }
        val elapsed = now - watchedSinceS
        val format = loadingChunk.trackFormat
        val durationS = (loadingChunk.endTimeUs - loadingChunk.startTimeUs) / 1e6
        if (elapsed <= 1.0 || durationS <= 0 || format.bitrate / 1000 <= engine.lowestKbps()) return false
        val doneBits = loadingChunk.bytesLoaded() * 8.0
        val totalBits = format.bitrate * durationS
        val speedBps = doneBits / elapsed
        if (doneBits >= totalBits || speedBps <= 0) return false
        val buffer = (loadingChunk.startTimeUs - playbackPositionUs).coerceAtLeast(0) / 1e6
        val cancel = engine.shouldAbandon(buffer, (totalBits - doneBits) / speedBps)
        if (cancel) {
            engine.onAbandon(speedBps / 1000)
            selected = indexOfKbps(engine.lowestKbps())
            watchedChunkStartUs = Long.MIN_VALUE
        }
        return cancel
    }
}

/** Fabrique : v6 pour les groupes vidéo à plusieurs pistes, comportement d'ExoPlayer pour le reste. */
@UnstableApi
class V6TrackSelectionFactory(
    private val engine: V6Engine,
    private val clockS: () -> Double,
) : ExoTrackSelection.Factory {
    private val exoDefault = AdaptiveTrackSelection.Factory()

    override fun createTrackSelections(
        definitions: Array<ExoTrackSelection.Definition?>,
        bandwidthMeter: BandwidthMeter,
        mediaPeriodId: MediaSource.MediaPeriodId,
        timeline: Timeline,
    ): Array<ExoTrackSelection?> = Array(definitions.size) { i ->
        val d = definitions[i] ?: return@Array null
        when {
            d.tracks.size == 1 -> FixedTrackSelection(d.group, d.tracks[0], d.type)
            d.group.type == C.TRACK_TYPE_VIDEO -> V6TrackSelection(d.group, d.tracks, engine, clockS)
            else -> exoDefault.createTrackSelections(arrayOf(d), bandwidthMeter, mediaPeriodId, timeline)[0]
        }
    }
}

package com.trigenys.live.player.v6

import androidx.media3.common.MediaItem
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.LivePlaybackSpeedControl

/** Vitesse de lecture et retard cible fournis par le cœur v6 au lieu du contrôle par défaut d'ExoPlayer. */
@UnstableApi
class V6SpeedControl(private val engine: V6Engine) : LivePlaybackSpeedControl {
    override fun setLiveConfiguration(liveConfiguration: MediaItem.LiveConfiguration) = Unit

    // Le cœur décide seul du retard cible : le réglage imposé par le lecteur n'est pas suivi.
    override fun setTargetLiveOffsetOverrideUs(liveOffsetUs: Long) = Unit

    override fun notifyRebuffer() = engine.onStall()

    override fun getAdjustedPlaybackSpeed(liveOffsetUs: Long, bufferedDurationUs: Long): Float =
        engine.playbackSpeed(liveOffsetUs / 1e6, bufferedDurationUs / 1e6)

    override fun getTargetLiveOffsetUs(): Long = (engine.targetLatencyS() * 1e6).toLong()
}

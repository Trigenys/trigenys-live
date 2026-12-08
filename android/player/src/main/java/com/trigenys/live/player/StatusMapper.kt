package com.trigenys.live.player

/** Traduit l'état brut du moteur en [PlaybackStatus] ; logique pure, testée sans appareil. */
object StatusMapper {
    enum class EngineState { IDLE, BUFFERING, READY, ENDED }

    fun map(engine: EngineState, playWhenReady: Boolean, firstFrameRendered: Boolean, error: String?): PlaybackStatus =
        when {
            error != null -> PlaybackStatus.Error(error)
            engine == EngineState.IDLE -> PlaybackStatus.Idle
            engine == EngineState.BUFFERING && !firstFrameRendered -> PlaybackStatus.Loading
            engine == EngineState.BUFFERING -> PlaybackStatus.Buffering
            // Un direct qui « se termine » est en pratique un flux interrompu.
            engine == EngineState.ENDED -> PlaybackStatus.Error("ended")
            !playWhenReady -> PlaybackStatus.Paused
            !firstFrameRendered -> PlaybackStatus.Loading
            else -> PlaybackStatus.Playing
        }
}

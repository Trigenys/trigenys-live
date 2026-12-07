package com.trigenys.live.player

import com.trigenys.live.player.StatusMapper.EngineState
import org.junit.Assert.assertEquals
import org.junit.Test

class StatusMapperTest {
    @Test
    fun `chargement tant qu'aucune image n'est affichée, mise en mémoire tampon ensuite`() {
        assertEquals(PlaybackStatus.Loading, StatusMapper.map(EngineState.BUFFERING, true, false, null))
        assertEquals(PlaybackStatus.Buffering, StatusMapper.map(EngineState.BUFFERING, true, true, null))
        assertEquals(PlaybackStatus.Loading, StatusMapper.map(EngineState.READY, true, false, null))
    }

    @Test
    fun `lecture, pause et repos`() {
        assertEquals(PlaybackStatus.Playing, StatusMapper.map(EngineState.READY, true, true, null))
        assertEquals(PlaybackStatus.Paused, StatusMapper.map(EngineState.READY, false, true, null))
        assertEquals(PlaybackStatus.Idle, StatusMapper.map(EngineState.IDLE, false, false, null))
    }

    @Test
    fun `une erreur l'emporte et un direct terminé est traité comme une coupure`() {
        assertEquals(PlaybackStatus.Error("ERROR_CODE_IO"), StatusMapper.map(EngineState.BUFFERING, true, true, "ERROR_CODE_IO"))
        assertEquals(PlaybackStatus.Error("ended"), StatusMapper.map(EngineState.ENDED, true, true, null))
    }

    @Test
    fun `le lecteur factice enregistre les lectures et le plafond de débit`() {
        val fake = FakeLivePlayer()
        fake.play(LiveSource("info-24", "https://example.org/a.m3u8"))
        fake.setMaxBitrate(730)
        fake.setMuted(true)
        assertEquals(listOf("info-24"), fake.played.map { it.id })
        assertEquals(730, fake.state.value.maxBitrateKbps)
        assertEquals(true, fake.state.value.muted)
        assertEquals(PlaybackStatus.Loading, fake.state.value.status)
    }
}

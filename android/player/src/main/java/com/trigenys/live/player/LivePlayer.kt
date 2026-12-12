package com.trigenys.live.player

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import com.trigenys.live.player.v6.V6Debug
import kotlinx.coroutines.flow.StateFlow

/**
 * Flux à lire : identifiant de chaîne et URL HLS. [fallbackUrls] sont essayées dans l'ordre
 * quand la lecture de [url] échoue, avant que l'erreur soit montrée.
 */
data class LiveSource(val id: String, val url: String, val fallbackUrls: List<String> = emptyList())

/** État visible par l'interface : jamais de type Media3 au-delà de ce module. */
sealed interface PlaybackStatus {
    /** Rien à lire. */
    data object Idle : PlaybackStatus

    /** Connexion au direct, aucune image encore affichée. */
    data object Loading : PlaybackStatus

    /** La lecture a commencé puis attend des données. */
    data object Buffering : PlaybackStatus

    data object Playing : PlaybackStatus

    data object Paused : PlaybackStatus

    /** Échec de lecture ; [reason] sert au diagnostic, l'écran affiche son propre texte. */
    data class Error(val reason: String) : PlaybackStatus
}

data class PlayerState(
    val status: PlaybackStatus = PlaybackStatus.Idle,
    val sourceId: String? = null,
    val muted: Boolean = false,
    val maxBitrateKbps: Int? = null,
    /** Hauteur de l'image en cours (240, 480, 720…), pour afficher la qualité réelle. */
    val videoHeight: Int? = null,
    /** Valeurs du moteur v6 pour le panneau de débogage caché ; `null` hors v6. */
    val debug: V6Debug? = null,
)

/**
 * Contrat du lecteur. L'implémentation s'appuie sur ExoPlayer ([ExoLivePlayer]) ; le moteur adaptatif v6
 * s'y branche derrière l'interrupteur [PlaybackAlgo], sans toucher aux écrans.
 */
interface LivePlayer {
    val state: StateFlow<PlayerState>

    /** Algorithme fixé à la création : en changer veut dire recréer le lecteur. */
    val algo: PlaybackAlgo get() = PlaybackAlgo.ExoDefault

    fun play(source: LiveSource)

    fun pause()

    fun resume()

    fun stop()

    fun setMuted(muted: Boolean)

    /** Plafond de débit vidéo (économie de données) ; `null` = sélection automatique sans plafond. */
    fun setMaxBitrate(kbps: Int?)

    fun release()

    /** Surface vidéo, à composer à l'endroit où l'image doit apparaître. */
    @Composable
    fun VideoContent(modifier: Modifier, fill: Boolean)
}

package com.trigenys.live.data.prefs

import com.trigenys.live.data.usage.DataSaverMode
import kotlinx.coroutines.flow.Flow

data class UserPreferences(
    val likedGenres: Set<String> = emptySet(),
    val languages: Set<String> = emptySet(),
    val onboardingDone: Boolean = false,
    val dataSaver: DataSaverMode = DataSaverMode.DEFAULT,
    /** null tant que l'utilisateur n'a pas répondu (REQ-09 : rien n'est envoyé sans accord). */
    val telemetryConsent: Boolean? = null,
    val favorites: Set<String> = emptySet(),
    /** Interrupteur de l'algorithme de lecture : faux = ExoPlayer par défaut (bras témoin), vrai = v6. */
    val algoV6: Boolean = false,
    /** Panneau de débogage du moteur v6 (caché dans les réglages). */
    val debugPanel: Boolean = false,
)

interface PreferencesRepository {
    val preferences: Flow<UserPreferences>
    suspend fun completeOnboarding(likedGenres: Set<String>, languages: Set<String>)
    suspend fun setDataSaver(mode: DataSaverMode)
    suspend fun setTelemetryConsent(granted: Boolean)
    suspend fun toggleFavorite(channelId: String)
    suspend fun setAlgoV6(enabled: Boolean)
    suspend fun setDebugPanel(enabled: Boolean)
}

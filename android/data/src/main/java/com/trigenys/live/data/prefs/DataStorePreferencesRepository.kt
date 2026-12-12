package com.trigenys.live.data.prefs

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.emptyPreferences
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.core.stringSetPreferencesKey
import androidx.datastore.preferences.preferencesDataStoreFile
import com.trigenys.live.data.usage.DataSaverMode
import java.io.IOException
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.map

class DataStorePreferencesRepository(
    private val dataStore: DataStore<Preferences>,
) : PreferencesRepository {

    override val preferences: Flow<UserPreferences> = dataStore.data
        .catch { e -> if (e is IOException) emit(emptyPreferences()) else throw e }
        .map { p ->
            UserPreferences(
                likedGenres = p[LIKED_GENRES].orEmpty(),
                languages = p[LANGUAGES].orEmpty(),
                onboardingDone = p[ONBOARDING_DONE] ?: false,
                dataSaver = DataSaverMode.fromName(p[DATA_SAVER]),
                telemetryConsent = p[TELEMETRY_CONSENT],
                favorites = p[FAVORITES].orEmpty(),
                algoV6 = p[ALGO_V6] ?: false,
                debugPanel = p[DEBUG_PANEL] ?: false,
            )
        }

    override suspend fun completeOnboarding(likedGenres: Set<String>, languages: Set<String>) {
        dataStore.edit {
            it[LIKED_GENRES] = likedGenres
            it[LANGUAGES] = languages
            it[ONBOARDING_DONE] = true
        }
    }

    override suspend fun setDataSaver(mode: DataSaverMode) {
        dataStore.edit { it[DATA_SAVER] = mode.name }
    }

    override suspend fun setTelemetryConsent(granted: Boolean) {
        dataStore.edit { it[TELEMETRY_CONSENT] = granted }
    }

    override suspend fun toggleFavorite(channelId: String) {
        dataStore.edit {
            val current = it[FAVORITES].orEmpty()
            it[FAVORITES] = if (channelId in current) current - channelId else current + channelId
        }
    }

    override suspend fun setAlgoV6(enabled: Boolean) {
        dataStore.edit { it[ALGO_V6] = enabled }
    }

    override suspend fun setDebugPanel(enabled: Boolean) {
        dataStore.edit { it[DEBUG_PANEL] = enabled }
    }

    companion object {
        private val ALGO_V6 = booleanPreferencesKey("algo_v6")
        private val DEBUG_PANEL = booleanPreferencesKey("debug_panel")
        private val LIKED_GENRES = stringSetPreferencesKey("liked_genres")
        private val LANGUAGES = stringSetPreferencesKey("languages")
        private val ONBOARDING_DONE = booleanPreferencesKey("onboarding_done")
        private val DATA_SAVER = stringPreferencesKey("data_saver")
        private val TELEMETRY_CONSENT = booleanPreferencesKey("telemetry_consent")
        private val FAVORITES = stringSetPreferencesKey("favorites")

        fun create(context: Context): DataStorePreferencesRepository =
            DataStorePreferencesRepository(
                PreferenceDataStoreFactory.create {
                    context.applicationContext.preferencesDataStoreFile("user_preferences")
                },
            )
    }
}

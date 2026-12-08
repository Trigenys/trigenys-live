package com.trigenys.live.settings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.trigenys.live.data.prefs.PreferencesRepository
import com.trigenys.live.data.usage.DataSaverMode
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

data class SettingsUiState(
    val loading: Boolean = true,
    val dataSaver: DataSaverMode = DataSaverMode.DEFAULT,
    /** null : pas encore de réponse, donc rien n'est envoyé (REQ-09). */
    val telemetryConsent: Boolean? = null,
)

class SettingsViewModel(private val preferences: PreferencesRepository) : ViewModel() {

    val state: StateFlow<SettingsUiState> = preferences.preferences
        .map { SettingsUiState(loading = false, dataSaver = it.dataSaver, telemetryConsent = it.telemetryConsent) }
        .stateIn(viewModelScope, SharingStarted.Eagerly, SettingsUiState())

    fun setDataSaver(mode: DataSaverMode) {
        viewModelScope.launch { preferences.setDataSaver(mode) }
    }

    fun setTelemetryConsent(granted: Boolean) {
        viewModelScope.launch { preferences.setTelemetryConsent(granted) }
    }

    companion object {
        fun factory(preferences: PreferencesRepository): ViewModelProvider.Factory =
            viewModelFactory { initializer { SettingsViewModel(preferences) } }
    }
}

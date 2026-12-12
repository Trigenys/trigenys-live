package com.trigenys.live.settings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.trigenys.live.data.prefs.PreferencesRepository
import com.trigenys.live.data.usage.DataSaverMode
import com.trigenys.live.update.UpdateCheck
import com.trigenys.live.update.UpdateInfo
import com.trigenys.live.update.UpdateSource
import java.io.File
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

data class SettingsUiState(
    val loading: Boolean = true,
    val dataSaver: DataSaverMode = DataSaverMode.DEFAULT,
    /** null : pas encore de réponse, donc rien n'est envoyé (REQ-09). */
    val telemetryConsent: Boolean? = null,
    /** null : mises à jour non branchées, la section n'est pas affichée. */
    val versionName: String? = null,
    val update: UpdateUi = UpdateUi.Idle,
    val algoV6: Boolean = false,
    val debugPanel: Boolean = false,
)

sealed interface UpdateUi {
    data object Idle : UpdateUi
    data object Checking : UpdateUi
    data object UpToDate : UpdateUi
    data class Available(val info: UpdateInfo) : UpdateUi
    data class Downloading(val progress: Float) : UpdateUi
    data class Ready(val info: UpdateInfo, val apk: File) : UpdateUi
    data class Error(val message: String) : UpdateUi
}

class SettingsViewModel(
    private val preferences: PreferencesRepository,
    private val updates: UpdateSource? = null,
    private val versionName: String? = null,
    private val versionCode: Int = 0,
    /** Échecs d'installation rapportés plus tard par le système. */
    installFailures: Flow<String> = emptyFlow(),
) : ViewModel() {

    private val update = MutableStateFlow<UpdateUi>(UpdateUi.Idle)

    init {
        viewModelScope.launch { installFailures.collect { update.value = UpdateUi.Error(it) } }
    }

    val state: StateFlow<SettingsUiState> = combine(preferences.preferences, update) { prefs, up ->
        SettingsUiState(
            loading = false,
            dataSaver = prefs.dataSaver,
            telemetryConsent = prefs.telemetryConsent,
            versionName = versionName.takeIf { updates != null },
            update = up,
            algoV6 = prefs.algoV6,
            debugPanel = prefs.debugPanel,
        )
    }.stateIn(viewModelScope, SharingStarted.Eagerly, SettingsUiState())

    fun checkForUpdate() {
        val source = updates ?: return
        if (update.value is UpdateUi.Checking || update.value is UpdateUi.Downloading) return
        update.value = UpdateUi.Checking
        viewModelScope.launch {
            update.value = when (val r = source.check(versionCode)) {
                UpdateCheck.UpToDate -> UpdateUi.UpToDate
                is UpdateCheck.Available -> UpdateUi.Available(r.info)
                is UpdateCheck.Failed -> UpdateUi.Error(r.reason)
            }
        }
    }

    fun downloadUpdate() {
        val source = updates ?: return
        val info = (update.value as? UpdateUi.Available)?.info ?: return
        update.value = UpdateUi.Downloading(0f)
        viewModelScope.launch {
            update.value = try {
                UpdateUi.Ready(info, source.download(info) { update.value = UpdateUi.Downloading(it) })
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                UpdateUi.Error(e.message ?: "Échec du téléchargement.")
            }
        }
    }

    /** [install] est bloquant (copie de l'APK) : il tourne hors du thread principal. */
    fun installUpdate(install: (File) -> Unit) {
        val apk = (update.value as? UpdateUi.Ready)?.apk ?: return
        viewModelScope.launch {
            try {
                withContext(Dispatchers.IO) { install(apk) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                update.value = UpdateUi.Error("Échec de l'installation.")
            }
        }
    }

    fun setDataSaver(mode: DataSaverMode) {
        viewModelScope.launch { preferences.setDataSaver(mode) }
    }

    fun setAlgoV6(enabled: Boolean) {
        viewModelScope.launch { preferences.setAlgoV6(enabled) }
    }

    fun setDebugPanel(enabled: Boolean) {
        viewModelScope.launch { preferences.setDebugPanel(enabled) }
    }

    fun setTelemetryConsent(granted: Boolean) {
        viewModelScope.launch { preferences.setTelemetryConsent(granted) }
    }

    companion object {
        fun factory(
            preferences: PreferencesRepository,
            updates: UpdateSource? = null,
            versionName: String? = null,
            versionCode: Int = 0,
            installFailures: Flow<String> = emptyFlow(),
        ): ViewModelProvider.Factory = viewModelFactory {
            initializer { SettingsViewModel(preferences, updates, versionName, versionCode, installFailures) }
        }
    }
}

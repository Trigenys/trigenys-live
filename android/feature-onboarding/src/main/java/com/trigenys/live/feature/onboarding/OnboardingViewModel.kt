package com.trigenys.live.feature.onboarding

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.trigenys.live.data.catalogue.Genre
import com.trigenys.live.data.catalogue.Languages
import com.trigenys.live.data.prefs.PreferencesRepository
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

enum class OnboardingStep { WELCOME, GENRES, GENRES_DONE, LANGUAGES, CONSENT }

data class OnboardingUiState(
    val step: OnboardingStep = OnboardingStep.WELCOME,
    val genres: List<Genre> = Genre.entries,
    /** Une décision par genre déjà vu, dans l'ordre : `true` = J'aime. */
    val decisions: List<Boolean> = emptyList(),
    val languages: Set<String> = setOf(Languages.DEFAULT),
    val saving: Boolean = false,
    val finished: Boolean = false,
) {
    val index: Int get() = decisions.size
    val current: Genre? get() = genres.getOrNull(index)
    val next: Genre? get() = genres.getOrNull(index + 1)
    val liked: List<Genre> get() = genres.zip(decisions).filter { it.second }.map { it.first }
    val canUndo: Boolean get() = decisions.isNotEmpty()

    /** Une seule barre pour tout le parcours : genres sur la première moitié, langues puis accord. */
    val progress: Float
        get() = when (step) {
            OnboardingStep.WELCOME -> 0f
            OnboardingStep.GENRES -> 0.5f * index / genres.size
            OnboardingStep.GENRES_DONE -> 0.5f
            OnboardingStep.LANGUAGES -> 0.75f
            OnboardingStep.CONSENT -> 1f
        }
}

class OnboardingViewModel(private val preferences: PreferencesRepository) : ViewModel() {

    private val _state = MutableStateFlow(OnboardingUiState())
    val state: StateFlow<OnboardingUiState> = _state.asStateFlow()

    fun start() = _state.update { it.copy(step = OnboardingStep.GENRES) }

    fun decide(like: Boolean) = _state.update { s ->
        if (s.step != OnboardingStep.GENRES || s.current == null) return@update s
        val decisions = s.decisions + like
        s.copy(
            decisions = decisions,
            step = if (decisions.size >= s.genres.size) OnboardingStep.GENRES_DONE else OnboardingStep.GENRES,
        )
    }

    fun undo() = _state.update { s ->
        if (!s.canUndo) s else s.copy(decisions = s.decisions.dropLast(1), step = OnboardingStep.GENRES)
    }

    fun restartGenres() = _state.update { it.copy(decisions = emptyList(), step = OnboardingStep.GENRES) }

    /** « Passer » pendant les genres : on garde ce qui a déjà été choisi. */
    fun skipGenres() = _state.update { it.copy(step = OnboardingStep.LANGUAGES) }

    fun toLanguages() = _state.update { it.copy(step = OnboardingStep.LANGUAGES) }

    fun toggleLanguage(id: String) = _state.update { s ->
        s.copy(languages = if (id in s.languages) s.languages - id else s.languages + id)
    }

    fun toConsent() = _state.update { it.copy(step = OnboardingStep.CONSENT) }

    /** Retour système ; `false` quand il n'y a plus d'étape précédente. */
    fun back(): Boolean {
        val s = _state.value
        val previous = when (s.step) {
            OnboardingStep.WELCOME -> return false
            OnboardingStep.GENRES -> if (s.canUndo) {
                undo(); return true
            } else {
                OnboardingStep.WELCOME
            }
            OnboardingStep.GENRES_DONE -> {
                undo(); return true
            }
            OnboardingStep.LANGUAGES -> if (s.decisions.size >= s.genres.size) OnboardingStep.GENRES_DONE else OnboardingStep.GENRES
            OnboardingStep.CONSENT -> OnboardingStep.LANGUAGES
        }
        _state.update { it.copy(step = previous) }
        return true
    }

    /** Enregistre l'accord, puis les choix : `onboardingDone` passe à vrai en dernier. */
    fun finish(telemetryConsent: Boolean) {
        val s = _state.value
        if (s.saving || s.finished) return
        _state.update { it.copy(saving = true) }
        viewModelScope.launch {
            preferences.setTelemetryConsent(telemetryConsent)
            preferences.completeOnboarding(s.liked.map { it.id }.toSet(), s.languages)
            _state.update { it.copy(saving = false, finished = true) }
        }
    }

    companion object {
        fun factory(preferences: PreferencesRepository): ViewModelProvider.Factory = viewModelFactory {
            initializer { OnboardingViewModel(preferences) }
        }
    }
}

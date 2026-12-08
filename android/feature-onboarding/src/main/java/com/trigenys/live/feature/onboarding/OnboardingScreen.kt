package com.trigenys.live.feature.onboarding

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.trigenys.live.coreui.components.dotPattern
import com.trigenys.live.coreui.components.IconActionButton
import com.trigenys.live.coreui.components.PrimaryButton
import com.trigenys.live.coreui.components.SecondaryButton
import com.trigenys.live.coreui.components.StepProgress
import com.trigenys.live.coreui.components.TopScrim
import com.trigenys.live.coreui.components.VideoScrimBrush
import com.trigenys.live.coreui.components.focusRing
import com.trigenys.live.coreui.icons.LiveIcons
import com.trigenys.live.coreui.theme.LiveColors
import com.trigenys.live.coreui.theme.LiveShapes
import com.trigenys.live.coreui.theme.TextOnVideoStyle
import com.trigenys.live.data.catalogue.Genre
import com.trigenys.live.data.catalogue.Languages

/** Point d'entrée : relie le ViewModel aux étapes et prévient l'app à la fin. */
@Composable
fun OnboardingRoute(viewModel: OnboardingViewModel, onFinished: () -> Unit) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    BackHandler(enabled = state.step != OnboardingStep.WELCOME) { viewModel.back() }
    LaunchedEffect(state.finished) { if (state.finished) onFinished() }
    OnboardingScreen(state = state, viewModel = viewModel)
}

private val DOTTED_STEPS = setOf(OnboardingStep.GENRES_DONE, OnboardingStep.LANGUAGES, OnboardingStep.CONSENT)

@Composable
internal fun OnboardingScreen(state: OnboardingUiState, viewModel: OnboardingViewModel) {
    // Le motif de points habille les étapes à fond plein ; l'accueil (photo) et les cartes genre en sont exclus.
    val dotted = state.step in DOTTED_STEPS
    Box(
        Modifier
            .fillMaxSize()
            .background(LiveColors.Background)
            .then(if (dotted) Modifier.dotPattern() else Modifier),
    ) {
        when (state.step) {
            OnboardingStep.WELCOME -> WelcomeStep(onStart = viewModel::start)
            OnboardingStep.GENRES -> GenreStep(
                state = state,
                onDecide = viewModel::decide,
                onUndo = viewModel::undo,
                onBack = { viewModel.back() },
                onSkip = viewModel::skipGenres,
            )
            OnboardingStep.GENRES_DONE -> GenresDoneStep(
                state = state,
                onContinue = viewModel::toLanguages,
                onRestart = viewModel::restartGenres,
                onBack = { viewModel.back() },
            )
            OnboardingStep.LANGUAGES -> LanguagesStep(
                state = state,
                onToggle = viewModel::toggleLanguage,
                onContinue = viewModel::toConsent,
                onBack = { viewModel.back() },
            )
            OnboardingStep.CONSENT -> ConsentStep(
                progress = state.progress,
                saving = state.saving,
                onAnswer = viewModel::finish,
                onBack = { viewModel.back() },
            )
        }
    }
}

@Composable
internal fun WelcomeStep(onStart: () -> Unit) {
    Box(Modifier.fillMaxSize()) {
        Image(
            painter = painterResource(R.drawable.genre_musique),
            contentDescription = null,
            contentScale = ContentScale.Crop,
            modifier = Modifier.fillMaxSize(),
        )
        TopScrim(Modifier.align(Alignment.TopCenter).fillMaxWidth())
        Box(
            Modifier
                .align(Alignment.BottomCenter)
                .fillMaxWidth()
                .fillMaxHeight(0.62f)
                .background(VideoScrimBrush),
        )
        Text(
            text = "Trigenys Live",
            style = MaterialTheme.typography.titleLarge,
            color = LiveColors.On,
            modifier = Modifier
                .align(Alignment.TopStart)
                .statusBarsPadding()
                .padding(horizontal = 24.dp, vertical = 16.dp),
        )
        Column(
            modifier = Modifier
                .align(Alignment.BottomStart)
                .navigationBarsPadding()
                .padding(24.dp),
        ) {
            Text(
                text = "Ta télé, au rythme de ton pouce.",
                style = MaterialTheme.typography.displaySmall,
                color = LiveColors.On,
                modifier = Modifier.semantics { heading() },
            )
            Spacer(Modifier.height(12.dp))
            Text(
                text = "Dis-nous ce que tu aimes et tes langues, puis passe d'une chaîne à l'autre d'un simple glissement.",
                style = TextOnVideoStyle.copy(fontSize = MaterialTheme.typography.bodyLarge.fontSize),
            )
            Spacer(Modifier.height(28.dp))
            PrimaryButton(text = "Commencer", onClick = onStart, modifier = Modifier.fillMaxWidth())
        }
    }
}

/** En-tête commun : retour, étape, « Passer », une seule barre de progression, titre. */
@Composable
internal fun StepScaffold(
    stepLabel: String?,
    progress: Float,
    onBack: () -> Unit,
    onSkip: (() -> Unit)?,
    title: String,
    subtitle: String?,
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(Modifier.fillMaxSize().statusBarsPadding()) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconActionButton(icon = LiveIcons.ArrowLeft, contentDescription = "Retour", onClick = onBack)
            if (stepLabel != null) {
                Text(stepLabel, style = MaterialTheme.typography.labelLarge, color = LiveColors.Muted)
            }
            Spacer(Modifier.weight(1f))
            if (onSkip != null) {
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                        .defaultMinSize(minWidth = 48.dp, minHeight = 48.dp)
                        .clip(LiveShapes.Pill)
                        .focusRing(LiveShapes.Pill)
                        .clickable(role = Role.Button, onClick = onSkip)
                        .padding(horizontal = 12.dp),
                ) {
                    Text("Passer", style = MaterialTheme.typography.labelLarge, color = LiveColors.On)
                }
            }
        }
        StepProgress(progress = progress, modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp))
        Spacer(Modifier.height(20.dp))
        Text(
            text = title,
            style = MaterialTheme.typography.headlineSmall,
            color = LiveColors.On,
            modifier = Modifier.padding(horizontal = 20.dp).semantics { heading() },
        )
        if (subtitle != null) {
            Spacer(Modifier.height(6.dp))
            Text(
                text = subtitle,
                style = MaterialTheme.typography.bodyMedium,
                color = LiveColors.Muted,
                modifier = Modifier.padding(horizontal = 20.dp),
            )
        }
        content()
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun GenresDoneStep(
    state: OnboardingUiState,
    onContinue: () -> Unit,
    onRestart: () -> Unit,
    onBack: () -> Unit,
) {
    val liked = state.liked
    StepScaffold(
        stepLabel = "Étape 1 sur 2",
        progress = state.progress,
        onBack = onBack,
        onSkip = null,
        title = "C'est noté !",
        subtitle = if (liked.isEmpty()) {
            "Aucun genre choisi : on te proposera un peu de tout."
        } else {
            "On mettra ces genres en avant dans ton feed."
        },
    ) {
        FlowRow(
            modifier = Modifier.padding(20.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            liked.forEach { GenreTag(it) }
        }
        Spacer(Modifier.weight(1f))
        Column(
            modifier = Modifier.fillMaxWidth().navigationBarsPadding().padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            PrimaryButton(text = "Continuer vers les langues", onClick = onContinue, modifier = Modifier.fillMaxWidth())
            SecondaryButton(text = "Recommencer", onClick = onRestart, modifier = Modifier.fillMaxWidth(), icon = LiveIcons.Undo)
        }
    }
}

@Composable
private fun GenreTag(genre: Genre) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier
            .border(1.5.dp, LiveColors.Border, LiveShapes.Pill)
            .padding(horizontal = 14.dp, vertical = 10.dp),
    ) {
        Icon(genreIcon(genre), contentDescription = null, tint = LiveColors.On, modifier = Modifier.size(18.dp))
        Spacer(Modifier.width(8.dp))
        Text(genre.label, style = MaterialTheme.typography.labelLarge, color = LiveColors.On)
    }
}

@Composable
internal fun LanguagesStep(
    state: OnboardingUiState,
    onToggle: (String) -> Unit,
    onContinue: () -> Unit,
    onBack: () -> Unit,
) {
    val count = state.languages.size
    val cta = when (count) {
        0 -> "Continuer sans choisir"
        1 -> "C'est parti avec 1 langue"
        else -> "C'est parti avec $count langues"
    }
    StepScaffold(
        stepLabel = "Étape 2 sur 2",
        progress = state.progress,
        onBack = onBack,
        onSkip = onContinue,
        title = "Dans quelles langues tu regardes ?",
        subtitle = "Choisis-en autant que tu veux.",
    ) {
        Column(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 16.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Languages.all.forEach { language ->
                LanguageRow(
                    native = language.native,
                    french = language.french,
                    selected = language.id in state.languages,
                    onToggle = { onToggle(language.id) },
                )
            }
        }
        PrimaryButton(
            text = cta,
            onClick = onContinue,
            modifier = Modifier.fillMaxWidth().navigationBarsPadding().padding(20.dp),
        )
    }
}

@Composable
private fun LanguageRow(native: String, french: String, selected: Boolean, onToggle: () -> Unit) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier
            .fillMaxWidth()
            .defaultMinSize(minHeight = 56.dp)
            .clip(LiveShapes.Card)
            .background(if (selected) LiveColors.AccentTint else LiveColors.Surface)
            .border(1.5.dp, if (selected) LiveColors.Accent else LiveColors.Border, LiveShapes.Card)
            .focusRing(LiveShapes.Card)
            .toggleable(value = selected, role = Role.Checkbox, onValueChange = { onToggle() })
            .padding(horizontal = 16.dp, vertical = 10.dp),
    ) {
        Column(Modifier.weight(1f)) {
            Text(native, style = MaterialTheme.typography.titleMedium, color = LiveColors.On)
            if (french != native) {
                Text(french, style = MaterialTheme.typography.bodySmall, color = LiveColors.Muted)
            }
        }
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier
                .size(24.dp)
                .clip(LiveShapes.Pill)
                .background(if (selected) LiveColors.Accent else LiveColors.Surface)
                .border(1.5.dp, if (selected) LiveColors.Accent else LiveColors.Border, LiveShapes.Pill),
        ) {
            if (selected) Icon(LiveIcons.Check, contentDescription = null, tint = LiveColors.OnAccent, modifier = Modifier.size(16.dp))
        }
    }
}

@Composable
internal fun ConsentStep(progress: Float, saving: Boolean, onAnswer: (Boolean) -> Unit, onBack: () -> Unit) {
    StepScaffold(
        stepLabel = null,
        progress = progress,
        onBack = onBack,
        onSkip = null,
        title = "Tu nous aides à améliorer la lecture ?",
        subtitle = null,
    ) {
        Column(
            modifier = Modifier
                .weight(1f)
                .verticalScroll(rememberScrollState())
                .padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(
                "Avec ton accord, l'appli envoie des mesures anonymes sur la lecture : coupures, temps de chargement, qualité d'image.",
                style = MaterialTheme.typography.bodyLarge,
                color = LiveColors.On,
            )
            Text(
                "Jamais ton nom, ton numéro ni la liste de ce que tu regardes. Tu peux changer d'avis à tout moment dans les réglages.",
                style = MaterialTheme.typography.bodyMedium,
                color = LiveColors.Muted,
            )
        }
        // Les deux réponses ont le même poids visuel : aucun choix n'est poussé.
        Row(
            modifier = Modifier.fillMaxWidth().navigationBarsPadding().padding(20.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            SecondaryButton(text = "Refuser", onClick = { if (!saving) onAnswer(false) }, modifier = Modifier.weight(1f))
            SecondaryButton(text = "Accepter", onClick = { if (!saving) onAnswer(true) }, modifier = Modifier.weight(1f))
        }
    }
}

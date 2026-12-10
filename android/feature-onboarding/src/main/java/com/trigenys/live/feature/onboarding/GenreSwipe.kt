package com.trigenys.live.feature.onboarding

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.trigenys.live.coreui.components.IconActionButton
import com.trigenys.live.coreui.components.PrimaryButton
import com.trigenys.live.coreui.components.SecondaryButton
import com.trigenys.live.coreui.components.VideoScrim
import com.trigenys.live.coreui.icons.LiveIcons
import com.trigenys.live.coreui.motion.COMMIT_DISTANCE_FRACTION
import com.trigenys.live.coreui.motion.edgeAwareDrag
import com.trigenys.live.coreui.motion.liveSpring
import com.trigenys.live.coreui.motion.rememberAnimatorScale
import com.trigenys.live.coreui.motion.shouldCommit
import com.trigenys.live.coreui.theme.LiveColors
import com.trigenys.live.coreui.theme.LiveShapes
import com.trigenys.live.coreui.theme.TextOnVideoStyle
import com.trigenys.live.data.catalogue.Genre
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.abs

/** État du geste hors de Compose : aucune recomposition par image. */
private class SwipeHolder {
    var widthPx = 1f
    var busy = false
    var nextReactionId = 0L
    var interacted = false
}

@Composable
internal fun GenreStep(
    state: OnboardingUiState,
    onDecide: (Boolean) -> Unit,
    onUndo: () -> Unit,
    onBack: () -> Unit,
    onSkip: () -> Unit,
) {
    val current = state.current ?: return
    val scope = rememberCoroutineScope()
    val offset = remember { Animatable(0f) }
    val holder = remember { SwipeHolder() }
    val haptic = LocalHapticFeedback.current
    val density = LocalDensity.current.density
    val animatorScale = rememberAnimatorScale()

    val reactions = remember { mutableStateListOf<Reaction>() }

    // Première carte : la carte esquisse un aller-retour pour montrer qu'on peut la glisser.
    // Un vrai glissement interrompt l'esquisse (snapTo annule l'animation en cours).
    LaunchedEffect(Unit) {
        if (state.decisions.isNotEmpty() || animatorScale == 0f) return@LaunchedEffect
        delay(800)
        // L'utilisateur a déjà agi : lancer l'esquisse annulerait son choix en cours.
        if (holder.interacted) return@LaunchedEffect
        val amp = holder.widthPx * 0.22f
        offset.animateTo(amp, tween(420, easing = FastOutSlowInEasing))
        offset.animateTo(-amp, tween(640, easing = FastOutSlowInEasing))
        offset.animateTo(0f, liveSpring(animatorScale))
    }

    fun settle(like: Boolean) {
        if (holder.busy) return
        holder.busy = true
        holder.interacted = true
        reactions += Reaction(holder.nextReactionId++, like)
        haptic.performHapticFeedback(if (like) HapticFeedbackType.Confirm else HapticFeedbackType.Reject)
        scope.launch {
            val target = (if (like) 1 else -1) * holder.widthPx * 1.5f
            offset.animateTo(target, liveSpring(animatorScale))
            onDecide(like)
            offset.snapTo(0f)
            holder.busy = false
        }
    }

    Box(Modifier.fillMaxSize()) {
    StepScaffold(
        stepLabel = "Étape 1 sur 2",
        progress = state.progress,
        onBack = onBack,
        onSkip = onSkip,
        title = "Qu'est-ce que tu aimes regarder ?",
        subtitle = "Glisse à droite si tu aimes, à gauche sinon.",
    ) {
        Box(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
                .padding(horizontal = 20.dp, vertical = 12.dp),
        ) {
            state.next?.let { next ->
                GenreCard(
                    genre = next,
                    modifier = Modifier
                        .fillMaxSize()
                        .graphicsLayer {
                            val p = (abs(offset.value) / holder.widthPx).coerceIn(0f, 1f)
                            val s = 0.94f + 0.06f * p
                            scaleX = s
                            scaleY = s
                        },
                )
            }
            GenreCard(
                genre = current,
                modifier = Modifier
                    .fillMaxSize()
                    .testTag("genre-card")
                    .onSizeChanged { holder.widthPx = it.width.toFloat().coerceAtLeast(1f) }
                    .graphicsLayer {
                        translationX = offset.value
                        rotationZ = offset.value / density / 20f
                    }
                    .semantics {
                        contentDescription = "${current.label}. ${current.description}"
                        customActions = listOf(
                            CustomAccessibilityAction("J'aime") { settle(true); true },
                            CustomAccessibilityAction("Bof") { settle(false); true },
                        )
                    }
                    .edgeAwareDrag(
                        orientation = Orientation.Horizontal,
                        onDrag = { delta ->
                            holder.interacted = true
                            if (!holder.busy) {
                            val before = offset.value
                            val after = before + delta
                            val threshold = holder.widthPx * COMMIT_DISTANCE_FRACTION
                            if ((abs(before) < threshold) != (abs(after) < threshold)) {
                                haptic.performHapticFeedback(HapticFeedbackType.GestureThresholdActivate)
                            }
                            scope.launch { offset.snapTo(after) }
                            }
                        },
                        onDragEnd = { velocity ->
                            val value = offset.value
                            if (holder.busy) {
                                Unit
                            } else if (shouldCommit(value, velocity, holder.widthPx, density)) {
                                settle(if (value != 0f) value > 0f else velocity > 0f)
                            } else {
                                scope.launch { offset.animateTo(0f, liveSpring(animatorScale), velocity) }
                            }
                        },
                    ),
                likeAlpha = { (offset.value / (holder.widthPx * COMMIT_DISTANCE_FRACTION)).coerceIn(0f, 1f) },
                nopeAlpha = { (-offset.value / (holder.widthPx * COMMIT_DISTANCE_FRACTION)).coerceIn(0f, 1f) },
            )
            if (state.decisions.isEmpty()) {
                SwipeHint(
                    animated = animatorScale > 0f,
                    modifier = Modifier
                        .align(Alignment.Center)
                        .graphicsLayer { translationX = offset.value },
                )
            }
        }
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(start = 20.dp, end = 20.dp, bottom = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            SecondaryButton(
                text = "Bof",
                onClick = { settle(false) },
                modifier = Modifier.weight(1f),
                icon = LiveIcons.Close,
            )
            IconActionButton(
                icon = LiveIcons.Undo,
                contentDescription = "Annuler le dernier choix",
                onClick = { if (!holder.busy) onUndo() },
                tint = if (state.canUndo) LiveColors.On else LiveColors.Border,
            )
            PrimaryButton(
                text = "J'aime",
                onClick = { settle(true) },
                modifier = Modifier.weight(1f),
                icon = LiveIcons.HeartFilled,
            )
        }
    }
    reactions.forEach { reaction ->
        key(reaction.id) {
            ReactionBurst(
                reaction = reaction,
                animatorScale = animatorScale,
                onDone = { reactions.remove(reaction) },
                modifier = Modifier.fillMaxSize(),
            )
        }
    }
    }
}

@Composable
internal fun GenreCard(
    genre: Genre,
    modifier: Modifier = Modifier,
    likeAlpha: () -> Float = { 0f },
    nopeAlpha: () -> Float = { 0f },
) {
    Box(modifier = modifier.clip(LiveShapes.Card).background(LiveColors.Surface)) {
        Image(
            painter = painterResource(genreImage(genre)),
            contentDescription = null,
            contentScale = ContentScale.Crop,
            modifier = Modifier.fillMaxSize(),
        )
        VideoScrim(Modifier.align(Alignment.BottomCenter).fillMaxWidth())
        Stamp(
            text = "J'aime",
            icon = LiveIcons.HeartFilled,
            tint = LiveColors.Accent,
            modifier = Modifier
                .align(Alignment.TopStart)
                .padding(20.dp)
                .graphicsLayer { alpha = likeAlpha(); rotationZ = -8f },
        )
        Stamp(
            text = "Bof",
            icon = LiveIcons.Close,
            tint = LiveColors.On,
            modifier = Modifier
                .align(Alignment.TopEnd)
                .padding(20.dp)
                .graphicsLayer { alpha = nopeAlpha(); rotationZ = 8f },
        )
        Column(
            modifier = Modifier
                .align(Alignment.BottomStart)
                .padding(20.dp),
        ) {
            Icon(genreIcon(genre), contentDescription = null, tint = LiveColors.On, modifier = Modifier.size(28.dp))
            Spacer(Modifier.height(8.dp))
            Text(genre.label, style = MaterialTheme.typography.headlineMedium, color = LiveColors.On)
            Spacer(Modifier.height(4.dp))
            Text(genre.description, style = TextOnVideoStyle)
        }
    }
}

@Composable
private fun Stamp(text: String, icon: ImageVector, tint: Color, modifier: Modifier = Modifier) {
    Row(
        modifier = modifier
            .background(LiveColors.OverlayButton, LiveShapes.Badge)
            .border(2.dp, tint, LiveShapes.Badge)
            .padding(horizontal = 12.dp, vertical = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(22.dp))
        Text(text = text, style = MaterialTheme.typography.titleLarge, color = LiveColors.On)
    }
}

/** Invite à glisser sur la première carte : « ✕ Bof ‹ › J'aime ♥ », chevrons qui pulsent vers l'extérieur. */
@Composable
private fun SwipeHint(animated: Boolean, modifier: Modifier = Modifier) {
    val push = if (animated) {
        rememberInfiniteTransition(label = "swipe-hint").animateFloat(
            initialValue = 0f,
            targetValue = 1f,
            animationSpec = infiniteRepeatable(tween(700, easing = FastOutSlowInEasing), RepeatMode.Reverse),
            label = "push",
        )
    } else {
        null
    }
    val density = LocalDensity.current.density
    Row(
        modifier = modifier
            .background(LiveColors.OverlayButton, LiveShapes.Pill)
            .border(1.5.dp, LiveColors.On.copy(alpha = 0.4f), LiveShapes.Pill)
            .padding(horizontal = 16.dp, vertical = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(LiveIcons.Close, contentDescription = null, tint = LiveColors.On, modifier = Modifier.size(20.dp))
        Icon(
            LiveIcons.ChevronLeft,
            contentDescription = null,
            tint = LiveColors.On,
            modifier = Modifier.size(28.dp).graphicsLayer { translationX = -(push?.value ?: 0f) * 8f * density },
        )
        Text("Glisse", style = MaterialTheme.typography.titleMedium, color = LiveColors.On)
        Icon(
            LiveIcons.ChevronRight,
            contentDescription = null,
            tint = LiveColors.Accent,
            modifier = Modifier.size(28.dp).graphicsLayer { translationX = (push?.value ?: 0f) * 8f * density },
        )
        Icon(LiveIcons.HeartFilled, contentDescription = null, tint = LiveColors.Accent, modifier = Modifier.size(20.dp))
    }
}

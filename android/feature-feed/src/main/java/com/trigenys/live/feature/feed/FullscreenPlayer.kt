package com.trigenys.live.feature.feed

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBars
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.trigenys.live.coreui.components.IconActionButton
import com.trigenys.live.coreui.components.LiveBadge
import com.trigenys.live.coreui.components.focusRing
import com.trigenys.live.coreui.icons.LiveIcons
import com.trigenys.live.coreui.motion.edgeAwareDrag
import com.trigenys.live.coreui.motion.shouldCommit
import com.trigenys.live.coreui.theme.LiveColors
import com.trigenys.live.coreui.theme.LiveShapes
import com.trigenys.live.coreui.theme.TextOnVideoStyle
import com.trigenys.live.data.usage.DataSaverMode
import com.trigenys.live.player.LivePlayer
import com.trigenys.live.player.PlaybackStatus

private class DragHolder {
    var heightPx = 1f
    var dy = 0f
}

/** Plein écran paysage : vidéo entière, précédente/suivante aux bords, glissement vertical pour zapper. */
@Composable
internal fun FullscreenPlayer(state: FeedUiState, player: LivePlayer, viewModel: FeedViewModel) {
    LandscapeEffect()
    SystemBarsEffect(hidden = true)
    val channel = state.current ?: return
    val playing = state.player.sourceId == channel.id
    val status = if (playing) state.player.status else PlaybackStatus.Loading
    val controlsShown = state.controlsVisible || status != PlaybackStatus.Playing
    val haptic = LocalHapticFeedback.current
    val density = LocalDensity.current.density
    val holder = remember { DragHolder() }
    val canSwitch = state.channels.size > 1

    fun step(forward: Boolean) {
        if (!canSwitch) return
        haptic.performHapticFeedback(HapticFeedbackType.SegmentTick)
        if (forward) viewModel.next() else viewModel.previous()
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black)
            .testTag("fullscreen")
            .onSizeChanged { holder.heightPx = it.height.toFloat().coerceAtLeast(1f) }
            .semantics {
                customActions = listOf(
                    CustomAccessibilityAction("Chaîne suivante") { step(true); true },
                    CustomAccessibilityAction("Chaîne précédente") { step(false); true },
                )
            }
            .pointerInput(Unit) { detectTapGestures(onTap = { viewModel.toggleControls() }) }
            .edgeAwareDrag(
                orientation = Orientation.Vertical,
                enabled = canSwitch,
                onDragStart = { holder.dy = 0f },
                onDrag = { holder.dy += it },
                onDragEnd = { velocity ->
                    if (shouldCommit(holder.dy, velocity, holder.heightPx, density)) {
                        step(forward = if (holder.dy != 0f) holder.dy < 0f else velocity < 0f)
                    }
                    holder.dy = 0f
                },
            ),
    ) {
        if (playing) player.VideoContent(Modifier.fillMaxSize(), fill = false)
        // Hors ligne, OfflineOverlay occupe le centre : pas de second message en dessous.
        if (state.online) {
            when (status) {
                PlaybackStatus.Loading, PlaybackStatus.Idle -> LoadingState(Modifier.align(Alignment.Center))
                PlaybackStatus.Buffering -> BufferingState(Modifier.align(Alignment.Center))
                is PlaybackStatus.Error -> ErrorState(channel, onNext = { step(true) }, modifier = Modifier.align(Alignment.Center))
                else -> Unit
            }
        }
        AnimatedVisibility(visible = controlsShown, enter = fadeIn(), exit = fadeOut(), modifier = Modifier.fillMaxSize()) {
            Box(
                Modifier
                    .fillMaxSize()
                    .background(Color.Black.copy(alpha = 0.35f))
                    .windowInsetsPadding(WindowInsets.displayCutout.union(WindowInsets.systemBars))
                    .padding(8.dp),
            ) {
                Row(
                    modifier = Modifier.align(Alignment.TopStart).fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    IconActionButton(
                        icon = LiveIcons.Minimize,
                        contentDescription = "Quitter le plein écran",
                        onClick = { viewModel.setFullscreen(false) },
                        background = LiveColors.OverlayButton,
                    )
                    Column(Modifier.weight(1f)) {
                        Text(
                            channel.name,
                            style = MaterialTheme.typography.titleLarge,
                            color = LiveColors.On,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        channel.nowPlaying?.let { Text(it, style = TextOnVideoStyle, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                    }
                    LiveBadge()
                    IconActionButton(
                        icon = if (state.player.muted) LiveIcons.VolumeOff else LiveIcons.Volume,
                        contentDescription = if (state.player.muted) "Activer le son" else "Couper le son",
                        onClick = viewModel::toggleMute,
                        background = LiveColors.OverlayButton,
                    )
                }
                if (canSwitch) {
                    IconActionButton(
                        icon = LiveIcons.ChevronLeft,
                        contentDescription = "Chaîne précédente",
                        onClick = { step(false) },
                        background = LiveColors.OverlayButton,
                        modifier = Modifier.align(Alignment.CenterStart),
                    )
                    IconActionButton(
                        icon = LiveIcons.ChevronRight,
                        contentDescription = "Chaîne suivante",
                        onClick = { step(true) },
                        background = LiveColors.OverlayButton,
                        modifier = Modifier.align(Alignment.CenterEnd),
                    )
                }
                if (status == PlaybackStatus.Playing || status == PlaybackStatus.Paused) {
                    val paused = status == PlaybackStatus.Paused
                    IconActionButton(
                        icon = if (paused) LiveIcons.Play else LiveIcons.Pause,
                        contentDescription = if (paused) "Reprendre" else "Pause",
                        onClick = viewModel::togglePause,
                        background = LiveColors.OverlayButton,
                        modifier = Modifier.align(Alignment.Center),
                    )
                }
                QualitySelector(
                    current = state.dataSaver,
                    onSelect = viewModel::setDataSaver,
                    modifier = Modifier.align(Alignment.BottomEnd),
                )
            }
        }
        if (!state.online) OfflineOverlay()
    }
}

/** Sélecteur unique de qualité : chaque mode affiche sa consommation estimée en Mo/h (REQ-06). */
@Composable
internal fun QualitySelector(current: DataSaverMode, onSelect: (DataSaverMode) -> Unit, modifier: Modifier = Modifier) {
    var expanded by remember { mutableStateOf(false) }
    Box(modifier) {
        Row(
            modifier = Modifier
                .heightIn(min = 48.dp)
                .focusRing(LiveShapes.Pill)
                .clip(LiveShapes.Pill)
                .background(LiveColors.OverlayButton)
                .clickable(role = Role.Button) { expanded = true }
                .semantics {
                    contentDescription = "Qualité : ${current.label}, environ ${current.megabytesPerHour} mégaoctets par heure"
                }
                .padding(horizontal = 16.dp)
                .testTag("quality"),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Icon(LiveIcons.Gauge, contentDescription = null, tint = LiveColors.On, modifier = Modifier.size(20.dp))
            Text("${current.label}, ≈ ${current.megabytesPerHour} Mo/h", style = TextOnVideoStyle)
        }
        DropdownMenu(
            expanded = expanded,
            onDismissRequest = { expanded = false },
            containerColor = LiveColors.Surface,
        ) {
            DataSaverMode.entries.forEach { mode ->
                val selected = mode == current
                DropdownMenuItem(
                    text = {
                        Column {
                            Text(mode.label, style = MaterialTheme.typography.bodyLarge, color = LiveColors.On)
                            Text(
                                "${mode.quality}, ≈ ${mode.megabytesPerHour} Mo/h",
                                style = MaterialTheme.typography.bodyMedium,
                                color = LiveColors.Muted,
                            )
                        }
                    },
                    trailingIcon = if (selected) {
                        { Icon(LiveIcons.Check, contentDescription = "Sélectionné", tint = LiveColors.Accent) }
                    } else {
                        null
                    },
                    onClick = {
                        expanded = false
                        onSelect(mode)
                    },
                )
            }
        }
    }
}

package com.trigenys.live.feature.feed

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.core.Animatable
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleStartEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.trigenys.live.coreui.components.IconActionButton
import com.trigenys.live.coreui.components.LiveBadge
import com.trigenys.live.coreui.components.RailAction
import com.trigenys.live.coreui.components.TopScrim
import com.trigenys.live.coreui.components.VideoScrim
import com.trigenys.live.coreui.components.dotPattern
import com.trigenys.live.coreui.components.focusRing
import com.trigenys.live.coreui.icons.LiveIcons
import com.trigenys.live.coreui.motion.COMMIT_DISTANCE_FRACTION
import com.trigenys.live.coreui.motion.edgeAwareDrag
import com.trigenys.live.coreui.motion.liveSpring
import com.trigenys.live.coreui.motion.rememberAnimatorScale
import com.trigenys.live.coreui.motion.shouldCommit
import com.trigenys.live.coreui.theme.LiveColors
import com.trigenys.live.coreui.theme.LiveShapes
import com.trigenys.live.coreui.theme.TextOnVideoStyle
import com.trigenys.live.coreui.theme.hexColor
import com.trigenys.live.data.catalogue.Channel
import com.trigenys.live.data.catalogue.Genre
import com.trigenys.live.data.catalogue.Languages
import com.trigenys.live.player.LivePlayer
import com.trigenys.live.player.PlaybackStatus
import kotlinx.coroutines.launch
import kotlin.math.abs

/** Point d'entrée du flux : lecture active tant que l'écran est démarré et affiché. */
@Composable
fun FeedRoute(viewModel: FeedViewModel, onOpenChannels: () -> Unit) {
    val player = viewModel.player
    val state by viewModel.state.collectAsStateWithLifecycle()
    LifecycleStartEffect(viewModel) {
        viewModel.setActive(true)
        onStopOrDispose { viewModel.setActive(false) }
    }
    BackHandler(enabled = state.fullscreen) { viewModel.setFullscreen(false) }
    if (state.fullscreen) {
        FullscreenPlayer(state, player, viewModel)
    } else {
        FeedScreen(state, player, viewModel, onOpenChannels)
    }
}

@Composable
fun FeedScreen(state: FeedUiState, player: LivePlayer, viewModel: FeedViewModel, onOpenChannels: () -> Unit) {
    val controlsShown = state.controlsVisible || state.status != PlaybackStatus.Playing || state.channels.isEmpty()
    SystemBarsEffect(hidden = !controlsShown)

    // Pas de vidéo à l'écran (chargement, erreur, liste vide) : fond plein, donc motif de points.
    val solidBackground = state.loading || state.catalogueError || state.channels.isEmpty()
    Box(
        Modifier
            .fillMaxSize()
            .background(LiveColors.Background)
            .then(if (solidBackground) Modifier.dotPattern() else Modifier),
    ) {
        when {
            state.loading -> FeedSkeleton()
            state.catalogueError -> MessageState(
                title = "Impossible de charger les chaînes",
                body = "Redémarre l'application. Si le problème continue, mets-la à jour.",
                modifier = Modifier.align(Alignment.Center),
            )
            state.channels.isEmpty() -> MessageState(
                title = "Aucune chaîne ici pour l'instant.",
                body = "Touche le cœur d'une chaîne pour l'ajouter à tes favoris.",
                modifier = Modifier.align(Alignment.Center),
            )
            else -> ChannelPager(state, player, viewModel, controlsShown)
        }
        AnimatedVisibility(
            visible = controlsShown,
            enter = fadeIn(),
            exit = fadeOut(),
            modifier = Modifier.align(Alignment.TopCenter),
        ) {
            FeedTopBar(
                tab = state.tab,
                muted = state.player.muted,
                onTab = viewModel::selectTab,
                onToggleMute = viewModel::toggleMute,
                onOpenChannels = onOpenChannels,
            )
        }
        if (!state.online) OfflineOverlay()
    }
}

/** État du geste hors de Compose : la position est lue dans graphicsLayer, sans recomposition par image. */
private class PagerHolder {
    var heightPx = 1f
    var busy = false
}

@Composable
private fun ChannelPager(state: FeedUiState, player: LivePlayer, viewModel: FeedViewModel, controlsShown: Boolean) {
    val scope = rememberCoroutineScope()
    val offset = remember { Animatable(0f) }
    val holder = remember { PagerHolder() }
    val haptic = LocalHapticFeedback.current
    val density = LocalDensity.current.density
    val animatorScale = rememberAnimatorScale()

    // Chaîne visée par le dernier glissement, affichée dès la fin de l'animation sans attendre le ViewModel.
    var pendingId by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(state.current?.id) { if (state.current?.id == pendingId) pendingId = null }
    val channels = state.channels
    val shownIndex = pendingId?.let { id -> channels.indexOfFirst { it.id == id }.takeIf { it >= 0 } } ?: state.index
    val current = channels[shownIndex]
    val previous = channels[Math.floorMod(shownIndex - 1, channels.size)]
    val next = channels[Math.floorMod(shownIndex + 1, channels.size)]
    val canSwipe = channels.size > 1

    fun commit(step: Int, velocity: Float = 0f) {
        if (holder.busy || !canSwipe) return
        holder.busy = true
        val target = if (step > 0) next else previous
        scope.launch {
            offset.animateTo(-step * holder.heightPx, liveSpring(animatorScale), velocity)
            haptic.performHapticFeedback(HapticFeedbackType.SegmentTick)
            pendingId = target.id
            offset.snapTo(0f)
            viewModel.selectChannel(target.id)
            holder.busy = false
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .testTag("feed-pager")
            .onSizeChanged { holder.heightPx = it.height.toFloat().coerceAtLeast(1f) }
            .semantics {
                customActions = listOf(
                    CustomAccessibilityAction("Chaîne suivante") { commit(1); true },
                    CustomAccessibilityAction("Chaîne précédente") { commit(-1); true },
                )
            }
            .pointerInput(Unit) { detectTapGestures(onTap = { viewModel.toggleControls() }) }
            .edgeAwareDrag(
                orientation = Orientation.Vertical,
                enabled = canSwipe,
                onDrag = { delta ->
                    if (!holder.busy) {
                        val before = offset.value
                        val after = before + delta
                        val threshold = holder.heightPx * COMMIT_DISTANCE_FRACTION
                        if ((abs(before) < threshold) != (abs(after) < threshold)) {
                            haptic.performHapticFeedback(HapticFeedbackType.GestureThresholdActivate)
                        }
                        scope.launch { offset.snapTo(after) }
                    }
                },
                onDragEnd = { velocity ->
                    val value = offset.value
                    if (!holder.busy) {
                        if (shouldCommit(value, velocity, holder.heightPx, density)) {
                            val up = if (value != 0f) value < 0f else velocity < 0f
                            commit(if (up) 1 else -1, velocity)
                        } else {
                            scope.launch { offset.animateTo(0f, liveSpring(animatorScale), velocity) }
                        }
                    }
                },
            ),
    ) {
        if (canSwipe) {
            ChannelPoster(previous, Modifier.graphicsLayer { translationY = offset.value - holder.heightPx })
            ChannelPoster(next, Modifier.graphicsLayer { translationY = offset.value + holder.heightPx })
        }
        Box(
            Modifier
                .fillMaxSize()
                .graphicsLayer { translationY = offset.value },
        ) {
            val playing = state.player.sourceId == current.id
            val status = if (playing) state.player.status else PlaybackStatus.Loading
            ChannelPoster(current, Modifier, showName = false)
            if (playing) player.VideoContent(Modifier.fillMaxSize(), fill = true)
            TopScrim(Modifier.align(Alignment.TopCenter).fillMaxWidth())
            VideoScrim(Modifier.align(Alignment.BottomCenter).fillMaxWidth())
            // Hors ligne, OfflineOverlay occupe le centre : pas de second message en dessous.
            if (state.online) {
                when (status) {
                    PlaybackStatus.Loading, PlaybackStatus.Idle -> LoadingState(Modifier.align(Alignment.Center))
                    PlaybackStatus.Buffering -> BufferingState(Modifier.align(Alignment.Center))
                    is PlaybackStatus.Error -> ErrorState(current, onNext = { commit(1) }, modifier = Modifier.align(Alignment.Center))
                    else -> Unit
                }
            }
            AnimatedVisibility(
                visible = controlsShown,
                enter = fadeIn(),
                exit = fadeOut(),
                modifier = Modifier.fillMaxSize(),
            ) {
                Box(Modifier.fillMaxSize()) {
                    ChannelInfo(current, Modifier.align(Alignment.BottomStart))
                    FeedRail(
                        favorite = current.id in state.favorites,
                        onFavorite = viewModel::toggleFavorite,
                        onFullscreen = { viewModel.setFullscreen(true) },
                        channel = current,
                        modifier = Modifier.align(Alignment.BottomEnd),
                    )
                }
            }
        }
    }
}

/** Tuile de la chaîne (couleur du catalogue et monogramme) : sert d'affiche avant la première image. */
@Composable
internal fun ChannelPoster(channel: Channel, modifier: Modifier = Modifier, showName: Boolean = true) {
    Box(modifier.fillMaxSize().background(hexColor(channel.color)), contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text(
                channel.mono,
                style = MaterialTheme.typography.displayLarge,
                color = Color.White.copy(alpha = 0.35f),
            )
            if (showName) {
                Spacer(Modifier.height(8.dp))
                Text(channel.name, style = TextOnVideoStyle)
            }
        }
    }
}

@Composable
private fun FeedTopBar(
    tab: FeedTab,
    muted: Boolean,
    onTab: (FeedTab) -> Unit,
    onToggleMute: () -> Unit,
    onOpenChannels: () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .statusBarsPadding()
            .padding(horizontal = 8.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        IconActionButton(
            icon = if (muted) LiveIcons.VolumeOff else LiveIcons.Volume,
            contentDescription = if (muted) "Activer le son" else "Couper le son",
            onClick = onToggleMute,
            background = LiveColors.OverlayButton,
            modifier = Modifier.testTag("mute"),
        )
        Spacer(Modifier.weight(1f))
        FeedTab.entries.forEach { t -> TabLabel(t.label, selected = t == tab, onClick = { onTab(t) }) }
        Spacer(Modifier.weight(1f))
        // Accès unique à la liste des chaînes.
        IconActionButton(
            icon = LiveIcons.List,
            contentDescription = "Toutes les chaînes",
            onClick = onOpenChannels,
            background = LiveColors.OverlayButton,
        )
    }
}

@Composable
private fun TabLabel(label: String, selected: Boolean, onClick: () -> Unit) {
    Column(
        modifier = Modifier
            .heightIn(min = 48.dp)
            .focusRing(LiveShapes.Badge)
            .clickable(role = Role.Tab, onClick = onClick)
            .semantics { this.selected = selected }
            .padding(horizontal = 12.dp, vertical = 6.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Text(
            label,
            style = TextOnVideoStyle.copy(
                fontSize = MaterialTheme.typography.titleMedium.fontSize,
                fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
                color = if (selected) LiveColors.On else LiveColors.TextOnVideo,
            ),
        )
        Spacer(Modifier.height(4.dp))
        Box(
            Modifier
                .width(24.dp)
                .height(3.dp)
                .background(if (selected) LiveColors.Accent else Color.Transparent, LiveShapes.Pill),
        )
    }
}

@Composable
private fun FeedRail(
    favorite: Boolean,
    onFavorite: () -> Unit,
    onFullscreen: () -> Unit,
    channel: Channel,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    Column(
        modifier = modifier
            .navigationBarsPadding()
            .padding(end = 8.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        RailAction(
            icon = if (favorite) LiveIcons.HeartFilled else LiveIcons.Heart,
            label = "Favori",
            contentDescription = if (favorite) "Retirer ${channel.name} des favoris" else "Ajouter ${channel.name} aux favoris",
            onClick = onFavorite,
            tint = if (favorite) LiveColors.Accent else LiveColors.On,
            modifier = Modifier.testTag("favorite"),
        )
        RailAction(
            icon = LiveIcons.Maximize,
            label = "Plein écran",
            contentDescription = "Plein écran",
            onClick = onFullscreen,
        )
        RailAction(
            icon = LiveIcons.Share,
            label = "Partager",
            contentDescription = "Partager ${channel.name}",
            onClick = { shareChannel(context, channel) },
        )
    }
}

@Composable
private fun ChannelInfo(channel: Channel, modifier: Modifier = Modifier) {
    val meta = buildList {
        channel.genres.mapNotNull { Genre.fromId(it)?.label }.take(2).forEach(::add)
        channel.languages.take(2).forEach { add(Languages.label(it)) }
    }.joinToString(" · ")
    Column(
        modifier = modifier
            .navigationBarsPadding()
            .padding(start = 16.dp, end = 96.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        LiveBadge()
        Text(
            channel.name,
            style = MaterialTheme.typography.headlineSmall,
            color = LiveColors.On,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.testTag("channel-name").semantics { heading() },
        )
        if (meta.isNotEmpty()) Text(meta, style = TextOnVideoStyle)
        channel.nowPlaying?.let {
            Text(
                it,
                style = TextOnVideoStyle.copy(color = LiveColors.On, fontSize = MaterialTheme.typography.bodyLarge.fontSize),
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
        }
        channel.next?.let { Text("Ensuite : $it", style = TextOnVideoStyle, maxLines = 1, overflow = TextOverflow.Ellipsis) }
    }
}


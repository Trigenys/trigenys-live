package com.trigenys.live.feature.feed

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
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
import com.trigenys.live.coreui.components.dotPattern
import com.trigenys.live.coreui.components.focusRing
import com.trigenys.live.coreui.icons.LiveIcons
import com.trigenys.live.coreui.theme.LiveColors
import com.trigenys.live.coreui.theme.LiveShapes
import com.trigenys.live.coreui.theme.TextOnVideoStyle
import com.trigenys.live.coreui.theme.hexColor
import com.trigenys.live.data.catalogue.Channel
import com.trigenys.live.data.catalogue.Genre
import com.trigenys.live.data.catalogue.Languages
import com.trigenys.live.player.LivePlayer
import com.trigenys.live.player.PlaybackStatus

/** Point d'entrée du flux : lecture active tant que l'écran est démarré et affiché. */
@Composable
fun FeedRoute(viewModel: FeedViewModel) {
    val player by viewModel.player.collectAsStateWithLifecycle()
    val state by viewModel.state.collectAsStateWithLifecycle()
    LifecycleStartEffect(viewModel) {
        viewModel.setActive(true)
        onStopOrDispose { viewModel.setActive(false) }
    }
    BackHandler(enabled = state.fullscreen) { viewModel.setFullscreen(false) }
    OrientationEffect(state.fullscreen, viewModel::setFullscreen)
    if (state.fullscreen) {
        FullscreenPlayer(state, player, viewModel)
    } else {
        FeedScreen(state, player, viewModel)
    }
}

@Composable
fun FeedScreen(state: FeedUiState, player: LivePlayer, viewModel: FeedViewModel) {
    // En portrait les barres système restent visibles : le plein écran est l'affaire de FullscreenPlayer.
    SystemBarsEffect(hidden = false)

    // Pas de vidéo à l'écran (chargement, erreur, liste vide) : fond plein, donc motif de points.
    val solidBackground = state.loading || state.catalogueError || state.channels.isEmpty()
    Box(
        Modifier
            .fillMaxSize()
            .background(LiveColors.Background)
            .then(if (solidBackground) Modifier.dotPattern() else Modifier),
    ) {
        Column(Modifier.fillMaxSize()) {
            FeedTopBar(
                tab = state.tab,
                muted = state.player.muted,
                onTab = viewModel::selectTab,
                onToggleMute = viewModel::toggleMute,
            )
            Box(Modifier.weight(1f).fillMaxWidth()) {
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
                    else -> PortraitPlayer(state, player, viewModel)
                }
            }
        }
        if (!state.online) OfflineOverlay()
    }
}

/** Portrait façon applis de direct : lecteur 16:9 en haut, la chaîne, puis les autres chaînes à toucher. */
@Composable
private fun PortraitPlayer(state: FeedUiState, player: LivePlayer, viewModel: FeedViewModel) {
    val channels = state.channels
    val current = channels[state.index]
    val playing = state.player.sourceId == current.id
    val status = if (playing) state.player.status else PlaybackStatus.Loading
    fun next() = viewModel.selectChannel(channels[Math.floorMod(state.index + 1, channels.size)].id)

    Column(Modifier.fillMaxSize().testTag("feed-player")) {
        Box(Modifier.fillMaxWidth().aspectRatio(16f / 9f).background(Color.Black)) {
            ChannelPoster(current, Modifier, showName = false)
            if (playing) player.VideoContent(Modifier.fillMaxSize(), fill = false)
            if (state.online) {
                when (status) {
                    PlaybackStatus.Loading, PlaybackStatus.Idle -> LoadingState(Modifier.align(Alignment.Center))
                    PlaybackStatus.Buffering -> BufferingState(Modifier.align(Alignment.Center))
                    else -> Unit
                }
            }
            IconActionButton(
                icon = LiveIcons.Maximize,
                contentDescription = "Plein écran",
                onClick = { viewModel.setFullscreen(true) },
                background = LiveColors.OverlayButton,
                modifier = Modifier.align(Alignment.BottomEnd).padding(4.dp).testTag("fullscreen"),
            )
        }
        val others = channels.filter { it.id != current.id }
        LazyColumn(Modifier.weight(1f).fillMaxWidth()) {
            item {
                if (state.online && status is PlaybackStatus.Error) {
                    ErrorState(current, onNext = ::next, modifier = Modifier.fillMaxWidth())
                } else {
                    ChannelInfo(current)
                }
            }
            item {
                FeedActions(
                    favorite = current.id in state.favorites,
                    onFavorite = viewModel::toggleFavorite,
                    channel = current,
                )
            }
            if (others.isNotEmpty()) {
                item {
                    Text(
                        "Autres chaînes",
                        style = MaterialTheme.typography.labelLarge,
                        color = LiveColors.Muted,
                        modifier = Modifier.padding(start = 16.dp, top = 16.dp, bottom = 4.dp).semantics { heading() },
                    )
                }
            }
            items(others, key = { it.id }) { channel ->
                ChannelRow(channel, onClick = { viewModel.selectChannel(channel.id) })
            }
        }
    }
}

@Composable
private fun ChannelRow(channel: Channel, onClick: () -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 64.dp)
            .focusRing(LiveShapes.Badge)
            .clickable(onClickLabel = "Regarder", onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 8.dp)
            .testTag("channel-row-${channel.id}"),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Box(
            Modifier.width(80.dp).aspectRatio(16f / 9f).background(hexColor(channel.color), LiveShapes.Badge),
            contentAlignment = Alignment.Center,
        ) {
            Text(channel.mono, style = MaterialTheme.typography.titleMedium, color = Color.White.copy(alpha = 0.6f))
        }
        Column(Modifier.weight(1f)) {
            Text(
                channel.name,
                style = MaterialTheme.typography.titleMedium,
                color = LiveColors.On,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            channel.nowPlaying?.let {
                Text(it, style = MaterialTheme.typography.bodyMedium, color = LiveColors.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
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
        // Contrepoids du bouton son : garde les onglets centrés.
        Spacer(Modifier.width(48.dp))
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
private fun FeedActions(
    favorite: Boolean,
    onFavorite: () -> Unit,
    channel: Channel,
) {
    val context = LocalContext.current
    Row(
        modifier = Modifier.padding(horizontal = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(16.dp),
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
            .padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 8.dp),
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


package com.trigenys.live.feature.channels

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.trigenys.live.coreui.components.ChoiceChip
import com.trigenys.live.coreui.components.SkeletonBox
import com.trigenys.live.coreui.components.SkeletonContainer
import com.trigenys.live.coreui.components.SkeletonDefaults
import com.trigenys.live.coreui.components.dotPattern
import com.trigenys.live.coreui.components.IconActionButton
import com.trigenys.live.coreui.components.focusRing
import com.trigenys.live.coreui.icons.LiveIcons
import com.trigenys.live.coreui.theme.LiveColors
import com.trigenys.live.coreui.theme.LiveShapes
import com.trigenys.live.coreui.theme.hexColor
import com.trigenys.live.data.catalogue.Channel
import com.trigenys.live.data.catalogue.Genre
import com.trigenys.live.data.catalogue.Languages

@Composable
fun ChannelsRoute(
    viewModel: ChannelsViewModel,
    onBack: () -> Unit,
    onSelect: (String) -> Unit,
    onOpenSettings: () -> Unit,
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    ChannelsScreen(
        state = state,
        onBack = onBack,
        onSelect = onSelect,
        onOpenSettings = onOpenSettings,
        onQuery = viewModel::setQuery,
        onGenre = viewModel::selectGenre,
        onToggleFavorite = viewModel::toggleFavorite,
    )
}

@Composable
fun ChannelsScreen(
    state: ChannelsUiState,
    onBack: () -> Unit,
    onSelect: (String) -> Unit,
    onOpenSettings: () -> Unit,
    onQuery: (String) -> Unit,
    onGenre: (Genre?) -> Unit,
    onToggleFavorite: (String) -> Unit,
) {
    Column(
        Modifier
            .fillMaxSize()
            .background(LiveColors.Background)
            .dotPattern()
            .statusBarsPadding(),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconActionButton(icon = LiveIcons.ArrowLeft, contentDescription = "Retour", onClick = onBack)
            Text(
                if (state.loading) "Toutes les chaînes" else "Toutes les chaînes (${state.total})",
                style = MaterialTheme.typography.titleLarge,
                color = LiveColors.On,
                modifier = Modifier.weight(1f).padding(horizontal = 8.dp).semantics { heading() },
            )
            IconActionButton(icon = LiveIcons.Settings, contentDescription = "Réglages", onClick = onOpenSettings)
        }
        SearchField(
            value = state.query,
            onValueChange = onQuery,
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
        )
        LazyRow(
            contentPadding = PaddingValues(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier.padding(vertical = 4.dp),
        ) {
            item { ChoiceChip(label = "Tout", selected = state.genre == null, onSelectedChange = { onGenre(null) }) }
            items(Genre.entries, key = { it.id }) { g ->
                ChoiceChip(label = g.label, selected = state.genre == g, onSelectedChange = { onGenre(g) })
            }
        }
        when {
            state.loading -> ChannelListSkeleton()
            state.channels.isEmpty() -> Text(
                if (state.error) "Le catalogue n'a pas pu être chargé. Réessaie plus tard." else "Aucune chaîne ne correspond à ta recherche.",
                style = MaterialTheme.typography.bodyLarge,
                color = LiveColors.Muted,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth().padding(32.dp),
            )
            else -> LazyColumn(
                modifier = Modifier.fillMaxSize().testTag("channel-list"),
                contentPadding = PaddingValues(top = 8.dp, bottom = 24.dp),
            ) {
                items(state.channels, key = { it.id }) { ch ->
                    ChannelRow(
                        channel = ch,
                        favorite = ch.id in state.favorites,
                        onClick = { onSelect(ch.id) },
                        onToggleFavorite = { onToggleFavorite(ch.id) },
                    )
                }
                item { Spacer(Modifier.navigationBarsPadding()) }
            }
        }
    }
}

@Composable
private fun SearchField(value: String, onValueChange: (String) -> Unit, modifier: Modifier = Modifier) {
    Row(
        modifier = modifier
            .heightIn(min = 48.dp)
            .clip(LiveShapes.Pill)
            .background(LiveColors.Surface)
            .border(1.5.dp, LiveColors.Border, LiveShapes.Pill)
            .padding(start = 16.dp, end = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(LiveIcons.Search, contentDescription = null, tint = LiveColors.Muted, modifier = Modifier.size(20.dp))
        Spacer(Modifier.width(12.dp))
        Box(Modifier.weight(1f)) {
            if (value.isEmpty()) {
                Text(
                    "Chaîne, genre ou langue",
                    style = MaterialTheme.typography.bodyLarge,
                    color = LiveColors.Muted,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            BasicTextField(
                value = value,
                onValueChange = onValueChange,
                singleLine = true,
                textStyle = MaterialTheme.typography.bodyLarge.copy(color = LiveColors.On),
                cursorBrush = SolidColor(LiveColors.Accent),
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag("search")
                    .semantics { contentDescription = "Chercher une chaîne" },
            )
        }
        if (value.isNotEmpty()) {
            IconActionButton(icon = LiveIcons.Close, contentDescription = "Effacer la recherche", onClick = { onValueChange("") })
        } else {
            Spacer(Modifier.size(48.dp))
        }
    }
}

@Composable
private fun ChannelRow(channel: Channel, favorite: Boolean, onClick: () -> Unit, onToggleFavorite: () -> Unit) {
    val meta = (channel.genres.mapNotNull { Genre.fromId(it)?.label } + channel.languages.map { Languages.label(it) })
        .joinToString(" · ")
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 72.dp)
            .focusRing(LiveShapes.Badge)
            .clickable(role = Role.Button, onClickLabel = "Regarder", onClick = onClick)
            .padding(start = 16.dp, end = 4.dp, top = 8.dp, bottom = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            Modifier.size(48.dp).clip(LiveShapes.Badge).background(hexColor(channel.color)),
            contentAlignment = Alignment.Center,
        ) {
            Text(channel.mono, style = MaterialTheme.typography.titleMedium, color = Color.White)
        }
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(channel.name, style = MaterialTheme.typography.titleMedium, color = LiveColors.On, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(meta, style = MaterialTheme.typography.bodyMedium, color = LiveColors.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
            channel.nowPlaying?.let {
                Text(it, style = MaterialTheme.typography.bodyMedium, color = LiveColors.On, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        IconActionButton(
            icon = if (favorite) LiveIcons.HeartFilled else LiveIcons.Heart,
            contentDescription = if (favorite) "Retirer ${channel.name} des favoris" else "Ajouter ${channel.name} aux favoris",
            onClick = onToggleFavorite,
            tint = if (favorite) LiveColors.Accent else LiveColors.Muted,
        )
    }
}

/** Nombre de lignes fantômes : de quoi remplir un écran de téléphone sans défiler. */
private const val SKELETON_ROWS = 8

/** Largeurs relatives des trois lignes de texte, variées d'une ligne à l'autre pour ne pas faire grille. */
private val skeletonWidths = listOf(
    Triple(0.55f, 0.40f, 0.70f),
    Triple(0.45f, 0.55f, 0.60f),
    Triple(0.65f, 0.35f, 0.75f),
)

/** Squelette de la liste : mêmes marges, logo, trois lignes de texte et cœur qu'une vraie ligne. */
@Composable
private fun ChannelListSkeleton() {
    SkeletonContainer(
        modifier = Modifier.fillMaxSize().testTag("channels-skeleton"),
        contentDescription = "Chargement des chaînes",
    ) {
        Column(Modifier.padding(top = 8.dp)) {
            repeat(SKELETON_ROWS) { i -> ChannelRowSkeleton(skeletonWidths[i % skeletonWidths.size]) }
        }
    }
}

@Composable
private fun ChannelRowSkeleton(widths: Triple<Float, Float, Float>) {
    val typography = MaterialTheme.typography
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 72.dp)
            .padding(start = 16.dp, end = 4.dp, top = 8.dp, bottom = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        SkeletonBox(Modifier.size(48.dp), shape = LiveShapes.Badge)
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            TextLineSkeleton(typography.titleMedium, widths.first)
            TextLineSkeleton(typography.bodyMedium, widths.second)
            TextLineSkeleton(typography.bodyMedium, widths.third)
        }
        Box(Modifier.size(48.dp), contentAlignment = Alignment.Center) {
            Icon(LiveIcons.Heart, contentDescription = null, tint = SkeletonDefaults.Highlight, modifier = Modifier.size(24.dp))
        }
    }
}

/** Une ligne de texte : hauteur de ligne du style, barre centrée à 60 % de cette hauteur. */
@Composable
private fun TextLineSkeleton(style: TextStyle, widthFraction: Float) {
    val lineHeight = with(LocalDensity.current) { style.lineHeight.toDp() }
    Box(Modifier.fillMaxWidth().height(lineHeight), contentAlignment = Alignment.CenterStart) {
        SkeletonBox(Modifier.fillMaxWidth(widthFraction).height(lineHeight * 0.6f), shape = LiveShapes.Pill)
    }
}

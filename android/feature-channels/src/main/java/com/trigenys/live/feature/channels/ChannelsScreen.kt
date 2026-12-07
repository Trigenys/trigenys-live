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
            .statusBarsPadding(),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconActionButton(icon = LiveIcons.ArrowLeft, contentDescription = "Retour", onClick = onBack)
            Text(
                "Toutes les chaînes (${state.total})",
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
            state.loading -> Unit
            state.channels.isEmpty() -> Text(
                "Aucune chaîne ne correspond à ta recherche.",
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

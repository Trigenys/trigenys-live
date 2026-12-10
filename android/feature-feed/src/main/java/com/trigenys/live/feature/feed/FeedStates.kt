package com.trigenys.live.feature.feed

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.trigenys.live.coreui.components.BrandLoader
import com.trigenys.live.coreui.components.PrimaryButton
import com.trigenys.live.coreui.components.SkeletonBox
import com.trigenys.live.coreui.components.SkeletonContainer
import com.trigenys.live.coreui.icons.LiveIcons
import com.trigenys.live.coreui.theme.LiveColors
import com.trigenys.live.coreui.theme.LiveShapes
import com.trigenys.live.coreui.theme.TextOnVideoStyle
import com.trigenys.live.data.catalogue.Channel

/**
 * Catalogue en cours de chargement (ouverture de l'application) : le loader de marque au centre et,
 * en fantôme, l'emplacement des informations de chaîne et du rail d'actions de la future carte.
 */
@Composable
internal fun FeedSkeleton(modifier: Modifier = Modifier) {
    SkeletonContainer(
        modifier = modifier.fillMaxSize().testTag("feed-skeleton"),
        contentDescription = "Chargement des chaînes",
    ) {
        BrandLoader(Modifier.align(Alignment.Center))
        // Mêmes marges que ChannelInfo : badge, nom, genres et langues, programme en cours.
        Column(
            modifier = Modifier
                .align(Alignment.BottomStart)
                .navigationBarsPadding()
                .padding(start = 16.dp, end = 96.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            SkeletonBox(Modifier.size(width = 84.dp, height = 22.dp), shape = LiveShapes.Badge)
            SkeletonBox(Modifier.fillMaxWidth(0.7f).height(22.dp), shape = LiveShapes.Pill)
            SkeletonBox(Modifier.fillMaxWidth(0.5f).height(12.dp), shape = LiveShapes.Pill)
            SkeletonBox(Modifier.fillMaxWidth(0.85f).height(14.dp), shape = LiveShapes.Pill)
        }
        // Mêmes marges que FeedRail : trois actions de 48 dp avec leur libellé.
        Column(
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .navigationBarsPadding()
                .padding(end = 12.dp, bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            repeat(3) {
                Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(9.dp)) {
                    SkeletonBox(Modifier.size(48.dp), shape = LiveShapes.Pill)
                    SkeletonBox(Modifier.size(width = 40.dp, height = 10.dp), shape = LiveShapes.Pill)
                }
            }
        }
    }
}

/** Chargement dans la carte : la tuile de la chaîne reste visible, rien ne saute. */
@Composable
internal fun LoadingState(modifier: Modifier = Modifier) {
    Column(
        // Padding réduit : doit tenir dans le lecteur 16:9 du portrait.
        modifier = modifier.padding(16.dp).testTag("feed-loading").semantics { liveRegion = LiveRegionMode.Polite },
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        CircularProgressIndicator(color = LiveColors.On, strokeWidth = 3.dp, modifier = Modifier.size(40.dp))
        Text("Connexion au direct…", style = MaterialTheme.typography.titleMedium, color = LiveColors.On)
        Text(
            "Sur un réseau lent, cela peut prendre quelques secondes.",
            style = TextOnVideoStyle,
            textAlign = TextAlign.Center,
        )
    }
}

@Composable
internal fun BufferingState(modifier: Modifier = Modifier) {
    CircularProgressIndicator(
        color = LiveColors.On,
        strokeWidth = 3.dp,
        modifier = modifier.size(40.dp).testTag("feed-buffering"),
    )
}

/** Erreur de flux : une seule action, passer à la chaîne suivante. */
@Composable
internal fun ErrorState(channel: Channel, onNext: () -> Unit, modifier: Modifier = Modifier) {
    Column(
        modifier = modifier.padding(32.dp).testTag("feed-error").semantics { liveRegion = LiveRegionMode.Polite },
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Icon(LiveIcons.AlertCircle, contentDescription = null, tint = LiveColors.On, modifier = Modifier.size(40.dp))
        Text(
            "${channel.name} ne répond pas",
            style = MaterialTheme.typography.titleLarge,
            color = LiveColors.On,
            textAlign = TextAlign.Center,
        )
        Text(
            "Le direct est peut-être interrompu. Essaie une autre chaîne.",
            style = TextOnVideoStyle,
            textAlign = TextAlign.Center,
        )
        PrimaryButton(text = "Chaîne suivante", onClick = onNext)
    }
}

/** Hors ligne : bandeau global au-dessus du flux, la reprise est automatique. */
@Composable
internal fun OfflineOverlay(modifier: Modifier = Modifier) {
    Box(
        modifier = modifier
            .fillMaxSize()
            .background(Color.Black.copy(alpha = 0.72f))
            .testTag("feed-offline")
            .semantics { liveRegion = LiveRegionMode.Assertive },
        contentAlignment = Alignment.Center,
    ) {
        Column(
            modifier = Modifier.padding(32.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Icon(LiveIcons.WifiOff, contentDescription = null, tint = LiveColors.On, modifier = Modifier.size(40.dp))
            Text("Pas de connexion", style = MaterialTheme.typography.titleLarge, color = LiveColors.On)
            Text(
                "La lecture reprendra dès que le réseau revient.",
                style = TextOnVideoStyle,
                textAlign = TextAlign.Center,
            )
        }
    }
}

@Composable
internal fun MessageState(title: String, body: String, modifier: Modifier = Modifier) {
    Column(
        modifier = modifier.padding(32.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(title, style = MaterialTheme.typography.titleLarge, color = LiveColors.On, textAlign = TextAlign.Center)
        Text(body, style = MaterialTheme.typography.bodyMedium, color = LiveColors.Muted, textAlign = TextAlign.Center)
    }
}

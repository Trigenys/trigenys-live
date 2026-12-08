package com.trigenys.live.coreui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.unit.dp
import com.trigenys.live.coreui.theme.LiveColors
import com.trigenys.live.coreui.theme.LiveShapes

/** Badge « EN DIRECT » (rayon 8). */
@Composable
fun LiveBadge(modifier: Modifier = Modifier, text: String = "EN DIRECT") {
    Text(
        text = text,
        style = MaterialTheme.typography.labelSmall,
        color = LiveColors.OnAccent,
        modifier = modifier.clip(LiveShapes.Badge).background(LiveColors.Accent).padding(horizontal = 8.dp, vertical = 4.dp),
    )
}

/** Dégradé de 240 dp en 4 paliers, sous les textes posés en bas de la vidéo. */
val VideoScrimBrush = Brush.verticalGradient(
    0f to Color.Transparent,
    0.3f to LiveColors.Background.copy(alpha = 0.25f),
    0.65f to LiveColors.Background.copy(alpha = 0.6f),
    1f to LiveColors.Background.copy(alpha = 0.88f),
)

@Composable
fun VideoScrim(modifier: Modifier = Modifier) {
    Box(modifier.fillMaxWidth().height(240.dp).background(VideoScrimBrush))
}

/** Dégradé haut, plus court, pour les onglets posés sur la vidéo. */
@Composable
fun TopScrim(modifier: Modifier = Modifier) {
    Box(
        modifier.fillMaxWidth().height(140.dp).background(
            Brush.verticalGradient(0f to LiveColors.Background.copy(alpha = 0.7f), 1f to Color.Transparent),
        ),
    )
}

/** Une seule barre de progression (étapes de l'onboarding). */
@Composable
fun StepProgress(progress: Float, modifier: Modifier = Modifier) {
    val clamped = progress.coerceIn(0f, 1f)
    Box(modifier.fillMaxWidth().height(4.dp).clip(LiveShapes.Pill).background(LiveColors.Border)) {
        Box(Modifier.fillMaxWidth(clamped).height(4.dp).clip(LiveShapes.Pill).background(LiveColors.On))
    }
}

/** Anneau de focus visible (clavier, télécommande, contrôle par contacteur). */
fun Modifier.focusRing(shape: Shape): Modifier = composed {
    var focused by remember { mutableStateOf(false) }
    this
        .onFocusChanged { focused = it.isFocused }
        .then(if (focused) Modifier.border(2.dp, LiveColors.On, shape) else Modifier)
}

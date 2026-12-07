package com.trigenys.live.coreui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.trigenys.live.coreui.theme.LiveColors
import kotlin.math.hypot

/** Réglages par défaut du motif : assez discret pour garder le texte [LiveColors.Muted] au-dessus de 4,5:1. */
object DotPatternDefaults {
    val Color: Color = LiveColors.On
    val Spacing: Dp = 20.dp
    val Radius: Dp = 1.dp
    const val ALPHA = 0.09f

    /** Opacité résiduelle aux bords quand le fondu radial est actif. */
    const val EDGE_ALPHA = 0.2f
}

/**
 * Grille de points dessinée derrière le contenu, sans image ni donnée réseau.
 *
 * Le motif se pose sur un fond plein (à appliquer après `background`). Avec [fadeToEdges],
 * l'opacité décroît du centre vers les bords pour ne pas charger les zones de texte périphériques.
 * Les positions et opacités sont calculées une fois par taille : le dessin ne recompose rien.
 */
fun Modifier.dotPattern(
    color: Color = DotPatternDefaults.Color,
    spacing: Dp = DotPatternDefaults.Spacing,
    radius: Dp = DotPatternDefaults.Radius,
    alpha: Float = DotPatternDefaults.ALPHA,
    fadeToEdges: Boolean = true,
): Modifier = drawWithCache {
    val step = spacing.toPx().coerceAtLeast(1f)
    val r = radius.toPx()
    val cx = size.width / 2f
    val cy = size.height / 2f
    val maxDistance = hypot(cx, cy).coerceAtLeast(1f)
    // Grille centrée : les marges gauche et droite sont égales quelle que soit la largeur.
    val startX = (size.width % step) / 2f
    val startY = (size.height % step) / 2f
    val dots = ArrayList<Pair<Offset, Float>>()
    var y = startY
    while (y <= size.height) {
        var x = startX
        while (x <= size.width) {
            val weight = if (fadeToEdges) {
                val d = hypot(x - cx, y - cy) / maxDistance
                (1f - d * d).coerceIn(DotPatternDefaults.EDGE_ALPHA, 1f)
            } else {
                1f
            }
            dots += Offset(x, y) to (alpha * weight).coerceIn(0f, 1f)
            x += step
        }
        y += step
    }
    onDrawBehind {
        for ((center, a) in dots) drawCircle(color = color, radius = r, center = center, alpha = a)
    }
}

/** Fond plein [LiveColors.Background] et motif de points : à réserver aux écrans sans vidéo ni photo. */
@Composable
fun DottedBackground(
    modifier: Modifier = Modifier,
    color: Color = LiveColors.Background,
    content: @Composable BoxScope.() -> Unit,
) {
    Box(modifier.background(color).dotPattern(), content = content)
}

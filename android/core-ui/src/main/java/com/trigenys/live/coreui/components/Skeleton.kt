package com.trigenys.live.coreui.components

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.State
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import com.trigenys.live.coreui.motion.rememberReducedMotion
import com.trigenys.live.coreui.theme.LiveColors
import com.trigenys.live.coreui.theme.LiveShapes

/** Couleurs des blocs de chargement : la surface des cartes, et un reflet à peine plus clair. */
object SkeletonDefaults {
    val Base: Color = LiveColors.Surface
    val Highlight: Color = Color(0xFF2C2C33)
    const val SWEEP_MILLIS = 1300
}

/** Avancement (0 → 1) du reflet partagé par tous les blocs d'un [SkeletonContainer] ; null = figé. */
private val LocalShimmerProgress = compositionLocalOf<State<Float>?> { null }

/**
 * Conteneur d'un écran en chargement : une seule animation pour tous ses blocs (le reflet balaie
 * l'écran d'un même geste) et une seule annonce d'accessibilité, [contentDescription].
 * Animations supprimées par l'utilisateur : les blocs restent statiques.
 */
@Composable
fun SkeletonContainer(
    modifier: Modifier = Modifier,
    contentDescription: String = "Chargement",
    content: @Composable BoxScope.() -> Unit,
) {
    val progress = if (rememberReducedMotion()) {
        null
    } else {
        rememberInfiniteTransition(label = "shimmer").animateFloat(
            initialValue = 0f,
            targetValue = 1f,
            animationSpec = infiniteRepeatable(tween(SkeletonDefaults.SWEEP_MILLIS, easing = LinearEasing), RepeatMode.Restart),
            label = "shimmer-progress",
        )
    }
    Box(modifier.clearAndSetSemantics { this.contentDescription = contentDescription }) {
        CompositionLocalProvider(LocalShimmerProgress provides progress) { content() }
    }
}

/** Position horizontale du bloc dans la fenêtre, lue au dessin (pas d'état, pas de recomposition). */
private class ShimmerAnchor {
    var left = 0f
}

/**
 * Remplit le composant avec la couleur de squelette et, dans un [SkeletonContainer] animé,
 * un reflet diagonal synchronisé sur toute la largeur de la fenêtre.
 */
fun Modifier.shimmer(
    base: Color = SkeletonDefaults.Base,
    highlight: Color = SkeletonDefaults.Highlight,
): Modifier = composed {
    val progress = LocalShimmerProgress.current
    val windowWidth = LocalWindowInfo.current.containerSize.width.toFloat()
    val anchor = remember { ShimmerAnchor() }
    onPlaced { anchor.left = it.positionInRoot().x }
        .drawWithCache {
            val band = (windowWidth.takeIf { it > 0f } ?: size.width) * 0.45f
            val colors = listOf(base, highlight, base)
            onDrawBehind {
                val p = progress?.value
                if (p == null) {
                    drawRect(base)
                } else {
                    val travel = windowWidth.takeIf { it > 0f } ?: size.width
                    val center = -band + p * (travel + 2 * band) - anchor.left
                    drawRect(
                        Brush.linearGradient(
                            colors = colors,
                            start = Offset(center - band / 2f, 0f),
                            end = Offset(center + band / 2f, size.height),
                        ),
                    )
                }
            }
        }
}

/** Bloc de squelette : forme arrondie remplie par [shimmer]. Taille fixée par l'appelant. */
@Composable
fun SkeletonBox(modifier: Modifier = Modifier, shape: Shape = LiveShapes.Badge) {
    Box(modifier.clip(shape).shimmer())
}

package com.trigenys.live.coreui.components

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.size
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.State
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.unit.dp
import com.trigenys.live.coreui.motion.rememberReducedMotion
import com.trigenys.live.coreui.theme.LiveColors

/** Angle de l'arc quand les animations sont supprimées : une position lisible, sans mouvement. */
private const val STATIC_ARC_START = -90f
private const val ARC_SWEEP = 270f
private const val TURN_MILLIS = 1100

/**
 * Loader de marque : le triangle de lecture de l'icône, cerné d'un arc orange qui tourne,
 * puis le nom de l'application. Figé si l'utilisateur a supprimé les animations.
 */
@Composable
fun BrandLoader(
    modifier: Modifier = Modifier,
    label: String = "Trigenys Live",
    contentDescription: String = "Chargement de $label",
) {
    val rotation: State<Float>? = if (rememberReducedMotion()) {
        null
    } else {
        rememberInfiniteTransition(label = "brand-loader").animateFloat(
            initialValue = 0f,
            targetValue = 360f,
            animationSpec = infiniteRepeatable(tween(TURN_MILLIS, easing = LinearEasing), RepeatMode.Restart),
            label = "brand-loader-rotation",
        )
    }
    Column(
        modifier = modifier
            .testTag("brand-loader")
            .clearAndSetSemantics { this.contentDescription = contentDescription },
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(20.dp),
    ) {
        Canvas(Modifier.size(72.dp)) {
            val stroke = 3.dp.toPx()
            val inset = stroke / 2f
            // Piste discrète, puis l'arc orange.
            drawCircle(color = LiveColors.Surface, radius = size.minDimension / 2f - inset, style = Stroke(stroke))
            rotate(rotation?.value ?: 0f) {
                drawArc(
                    color = LiveColors.Accent,
                    startAngle = STATIC_ARC_START,
                    sweepAngle = if (rotation == null) ARC_SWEEP else 90f,
                    useCenter = false,
                    topLeft = Offset(inset, inset),
                    size = Size(size.width - stroke, size.height - stroke),
                    style = Stroke(stroke, cap = StrokeCap.Round),
                )
            }
            // Triangle de lecture de l'icône (108 × 108 : sommets 44,36 · 72,54 · 44,72), mis à l'échelle.
            val s = size.width / 108f * 1.1f
            val ox = size.width / 2f - 58f * s
            val oy = size.height / 2f - 54f * s
            val play = Path().apply {
                moveTo(ox + 44f * s, oy + 36f * s)
                lineTo(ox + 72f * s, oy + 54f * s)
                lineTo(ox + 44f * s, oy + 72f * s)
                close()
            }
            drawPath(play, color = LiveColors.Accent)
        }
        Text(label, style = MaterialTheme.typography.titleLarge, color = LiveColors.On)
    }
}

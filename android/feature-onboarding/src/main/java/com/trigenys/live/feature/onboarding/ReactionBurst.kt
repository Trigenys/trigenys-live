package com.trigenys.live.feature.onboarding

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.dp
import com.trigenys.live.coreui.icons.LiveIcons
import com.trigenys.live.coreui.theme.LiveColors
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin
import kotlin.random.Random

/** Un choix à célébrer ; [id] distinct pour rejouer l'effet même si le choix se répète. */
internal data class Reaction(val id: Long, val like: Boolean)

/** Particule en fractions du conteneur : départ, déplacement, taille, retard, rotation. */
private class Particle(
    val x: Float,
    val y: Float,
    val dx: Float,
    val dy: Float,
    val sizeDp: Float,
    val delay: Float,
    val spin: Float,
    val color: Color,
)

private const val DURATION_MS = 1400
private const val LIFE = 0.65f
private val HeartColors = listOf(LiveColors.Accent, Color(0xFFFF2D55), Color(0xFFFF5C8A), Color(0xFFFFB020))
private val CrossColors = listOf(LiveColors.On, LiveColors.Muted, Color(0xFF71717A))

private fun particles(reaction: Reaction): List<Particle> {
    val r = Random(reaction.id)
    fun between(a: Float, b: Float) = a + r.nextFloat() * (b - a)
    return if (reaction.like) {
        // Cœurs qui montent du bas de l'écran en ondulant, comme les réactions d'un direct.
        List(24) {
            Particle(
                x = between(0.1f, 0.9f), y = between(0.75f, 0.95f),
                dx = between(-0.12f, 0.12f), dy = -between(0.5f, 0.9f),
                sizeDp = between(20f, 46f), delay = between(0f, 1f - LIFE),
                spin = between(-25f, 25f), color = HeartColors[r.nextInt(HeartColors.size)],
            )
        }
    } else {
        // Croix projetées depuis le centre puis retombées.
        List(14) {
            val angle = between(0f, 2f * PI.toFloat())
            val dist = between(0.2f, 0.42f)
            Particle(
                x = 0.5f, y = 0.45f,
                dx = cos(angle) * dist, dy = sin(angle) * dist,
                sizeDp = between(16f, 30f), delay = between(0f, 0.15f),
                spin = between(-180f, 180f), color = CrossColors[r.nextInt(CrossColors.size)],
            )
        }
    }
}

/** Effet plein écran d'un choix « J'aime » / « Bof », décoratif, sans recomposition par image. */
@Composable
internal fun ReactionBurst(reaction: Reaction, animatorScale: Float, onDone: () -> Unit, modifier: Modifier = Modifier) {
    val progress = remember(reaction.id) { Animatable(0f) }
    val parts = remember(reaction.id) { particles(reaction) }
    LaunchedEffect(reaction.id) {
        // Animations désactivées dans le système : pas d'effet.
        if (animatorScale > 0f) progress.animateTo(1f, tween(DURATION_MS, easing = LinearEasing))
        onDone()
    }
    if (animatorScale == 0f) return
    val density = LocalDensity.current.density
    BoxWithConstraints(modifier) {
        val w = constraints.maxWidth.toFloat()
        val h = constraints.maxHeight.toFloat()
        val icon = if (reaction.like) LiveIcons.HeartFilled else LiveIcons.Close
        parts.forEach { p ->
            Icon(
                icon,
                contentDescription = null,
                tint = p.color,
                modifier = Modifier
                    .align(Alignment.TopStart)
                    .size(p.sizeDp.dp)
                    .graphicsLayer {
                        val t = ((progress.value - p.delay) / LIFE).coerceIn(0f, 1f)
                        val half = p.sizeDp * density / 2f
                        val fall = if (reaction.like) 0f else 0.35f * t * t
                        val sway = if (reaction.like) sin(t * 2f * PI.toFloat()) * p.dx else p.dx * t
                        translationX = (p.x + sway) * w - half
                        translationY = (p.y + p.dy * (if (reaction.like) t else 1f - (1f - t) * (1f - t)) + fall) * h - half
                        alpha = if (t == 0f) 0f else minOf(t / 0.12f, 1f - ((t - 0.6f) / 0.4f).coerceIn(0f, 1f))
                        val s = 0.4f + 0.6f * minOf(t / 0.2f, 1f)
                        scaleX = s
                        scaleY = s
                        rotationZ = p.spin * t
                    },
            )
        }
        // Grand symbole central : pop avec dépassement ; la croix tremble.
        Icon(
            icon,
            contentDescription = null,
            tint = if (reaction.like) LiveColors.Accent else LiveColors.On,
            modifier = Modifier
                .align(Alignment.Center)
                .size(132.dp)
                .graphicsLayer {
                    val v = progress.value
                    val s = when {
                        v < 0.12f -> v / 0.12f * 1.25f
                        v < 0.22f -> 1.25f - (v - 0.12f) / 0.1f * 0.25f
                        else -> 1f
                    }
                    scaleX = s
                    scaleY = s
                    alpha = 1f - ((v - 0.4f) / 0.25f).coerceIn(0f, 1f)
                    if (!reaction.like && v < 0.4f) translationX = sin(v * 60f) * 14f * density * (1f - v / 0.4f)
                },
        )
    }
}

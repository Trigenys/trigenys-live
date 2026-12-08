package com.trigenys.live.coreui.motion

import android.provider.Settings
import androidx.compose.animation.core.AnimationSpec
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.spring
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext

/** Ressort commun aux gestes : amorti 0,8 (pas de rebond visible), raideur 380. */
const val LIVE_SPRING_DAMPING = 0.8f
const val LIVE_SPRING_STIFFNESS = 380f

/** Seuils de validation d'un geste : vitesse en dp/s ou fraction de la dimension parcourue. */
const val COMMIT_VELOCITY_DP_PER_S = 1000f
const val COMMIT_DISTANCE_FRACTION = 0.25f

/** Distance au bord en dessous de laquelle un appui ne démarre pas le glissement d'une carte (geste système). */
const val EDGE_EXCLUSION_DP = 24f

/** Échelle d'animation système (Options pour les développeurs, Accessibilité « Supprimer les animations »). */
@Composable
fun rememberAnimatorScale(): Float {
    val context = LocalContext.current
    return remember(context) {
        Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f)
    }
}

/** Vrai quand l'utilisateur a supprimé les animations : les boucles (shimmer, loader) restent figées. */
@Composable
fun rememberReducedMotion(): Boolean = rememberAnimatorScale() == 0f

/** Le ressort, ou un saut immédiat quand l'utilisateur a désactivé les animations. */
fun <T> liveSpring(animatorScale: Float): AnimationSpec<T> =
    if (animatorScale == 0f) snap() else spring(dampingRatio = LIVE_SPRING_DAMPING, stiffness = LIVE_SPRING_STIFFNESS)

/** Décision commune aux gestes « valider ou revenir ». */
fun shouldCommit(offsetPx: Float, velocityPxPerS: Float, sizePx: Float, density: Float): Boolean {
    if (sizePx <= 0f) return false
    val velocityDp = velocityPxPerS / density
    val sameDirection = offsetPx == 0f || velocityPxPerS == 0f || (offsetPx > 0f) == (velocityPxPerS > 0f)
    return (kotlin.math.abs(velocityDp) > COMMIT_VELOCITY_DP_PER_S && sameDirection) ||
        kotlin.math.abs(offsetPx) > sizePx * COMMIT_DISTANCE_FRACTION
}

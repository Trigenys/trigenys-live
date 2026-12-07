package com.trigenys.live.coreui.motion

import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.awaitHorizontalTouchSlopOrCancellation
import androidx.compose.foundation.gestures.awaitVerticalTouchSlopOrCancellation
import androidx.compose.foundation.gestures.horizontalDrag
import androidx.compose.foundation.gestures.verticalDrag
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChange
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.findRootCoordinates
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.dp

/** Porte les coordonnées sans provoquer de recomposition. */
private class CoordinatesHolder {
    var value: LayoutCoordinates? = null
}

/**
 * Glissé sur un seul axe qui ne démarre pas dans la bande de [EDGE_EXCLUSION_DP] le long des bords
 * de l'écran : ces bandes appartiennent aux gestes système (retour, accueil, volet).
 *
 * Les rappels reçoivent des pixels ; la vitesse de fin est en px/s sur l'axe choisi. Rien n'est
 * stocké dans un état Compose : l'appelant déplace la vue via `graphicsLayer` ou `offset {}`.
 */
fun Modifier.edgeAwareDrag(
    orientation: Orientation,
    enabled: Boolean = true,
    onDragStart: () -> Unit = {},
    onDrag: (deltaPx: Float) -> Unit,
    onDragEnd: (velocityPxPerS: Float) -> Unit,
): Modifier = composed {
    val edgePx = with(LocalDensity.current) { EDGE_EXCLUSION_DP.dp.toPx() }
    val holder = remember { CoordinatesHolder() }
    val start by rememberUpdatedState(onDragStart)
    val drag by rememberUpdatedState(onDrag)
    val end by rememberUpdatedState(onDragEnd)
    val horizontal = orientation == Orientation.Horizontal

    onGloballyPositioned { holder.value = it }
        .pointerInput(orientation, enabled, edgePx) {
            if (!enabled) return@pointerInput
            awaitEachGesture {
                val down = awaitFirstDown(requireUnconsumed = false)
                val coords = holder.value
                if (coords != null && coords.isAttached) {
                    val root = coords.findRootCoordinates()
                    val p: Offset = root.localPositionOf(coords, down.position)
                    val w = root.size.width
                    val h = root.size.height
                    if (p.x < edgePx || p.x > w - edgePx || p.y < edgePx || p.y > h - edgePx) {
                        return@awaitEachGesture
                    }
                }
                val tracker = VelocityTracker()
                tracker.addPosition(down.uptimeMillis, down.position)
                val slopChange = if (horizontal) {
                    awaitHorizontalTouchSlopOrCancellation(down.id) { change, over ->
                        change.consume()
                        start()
                        drag(over)
                    }
                } else {
                    awaitVerticalTouchSlopOrCancellation(down.id) { change, over ->
                        change.consume()
                        start()
                        drag(over)
                    }
                } ?: return@awaitEachGesture
                tracker.addPosition(slopChange.uptimeMillis, slopChange.position)
                val onMove: (androidx.compose.ui.input.pointer.PointerInputChange) -> Unit = { change ->
                    tracker.addPosition(change.uptimeMillis, change.position)
                    val delta = change.positionChange()
                    drag(if (horizontal) delta.x else delta.y)
                    change.consume()
                }
                if (horizontal) horizontalDrag(slopChange.id, onMove) else verticalDrag(slopChange.id, onMove)
                val v = tracker.calculateVelocity()
                end(if (horizontal) v.x else v.y)
            }
        }
}

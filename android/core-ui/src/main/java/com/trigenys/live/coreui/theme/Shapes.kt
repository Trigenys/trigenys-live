package com.trigenys.live.coreui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.unit.dp

/** Trois rayons seulement : 8 (badges), 20 (cartes et tuiles), arrondi complet (puces et boutons). */
object LiveShapes {
    val Badge = RoundedCornerShape(8.dp)
    val Card = RoundedCornerShape(20.dp)
    val Pill = RoundedCornerShape(percent = 50)
}

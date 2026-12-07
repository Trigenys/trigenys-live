package com.trigenys.live.coreui.theme

import androidx.compose.ui.graphics.Color

/**
 * Palette unique de l'application. L'orange [Accent] est réservé à trois usages :
 * le bouton d'action principal, le badge EN DIRECT et l'état sélectionné.
 */
object LiveColors {
    val Background = Color(0xFF0E0E10)
    val Surface = Color(0xFF1C1C21)
    val On = Color(0xFFF5F5F7)
    val Muted = Color(0xFFA1A1AA)
    val Accent = Color(0xFFFF6A2B)
    val OnAccent = Color(0xFF0E0E10)

    /** Bordures et contours : contraste ≥ 3:1 sur [Background] (WCAG 1.4.11). */
    val Border = Color(0xFF5A5A63)

    /** Texte posé sur la vidéo, toujours accompagné d'une ombre. */
    val TextOnVideo = Color(0xFFD4D4D8)

    /** Fond translucide des boutons posés sur la vidéo. */
    val OverlayButton = Color(0x8C0E0E10)

    /** Sélection discrète (fond d'une puce choisie). */
    val AccentTint = Color(0x1FFF6A2B)
}

/** Couleur #RRGGBB venue du catalogue ; [fallback] si la valeur est invalide. */
fun hexColor(value: String, fallback: Color = LiveColors.Surface): Color =
    runCatching { Color(android.graphics.Color.parseColor(value)) }.getOrDefault(fallback)

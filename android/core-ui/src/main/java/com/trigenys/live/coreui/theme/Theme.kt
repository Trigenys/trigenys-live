package com.trigenys.live.coreui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable

private val LiveColorScheme = darkColorScheme(
    primary = LiveColors.Accent,
    onPrimary = LiveColors.OnAccent,
    secondary = LiveColors.On,
    onSecondary = LiveColors.Background,
    background = LiveColors.Background,
    onBackground = LiveColors.On,
    surface = LiveColors.Background,
    onSurface = LiveColors.On,
    surfaceVariant = LiveColors.Surface,
    onSurfaceVariant = LiveColors.Muted,
    surfaceContainer = LiveColors.Surface,
    surfaceContainerHigh = LiveColors.Surface,
    outline = LiveColors.Border,
    outlineVariant = LiveColors.Border,
    error = LiveColors.Accent,
    onError = LiveColors.OnAccent,
)

/** Thème sombre unique : l'application se regarde surtout le soir, sur des écrans d'entrée de gamme. */
@Composable
fun TrigenysTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = LiveColorScheme, typography = LiveTypography, content = content)
}

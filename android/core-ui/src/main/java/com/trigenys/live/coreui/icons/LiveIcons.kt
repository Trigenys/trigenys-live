package com.trigenys.live.coreui.icons

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.addPathNodes
import androidx.compose.ui.unit.dp

/**
 * Une seule famille d'icônes, trait uniforme de 2 px sur une grille de 24, extrémités arrondies
 * (tracés repris de Lucide, licence ISC). La couleur vient du `tint` de l'appelant.
 */
object LiveIcons {
    val Heart by lazy {
        icon("heart", "M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z")
    }
    val HeartFilled by lazy {
        icon("heart-filled", "M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z", filled = true)
    }
    val Maximize by lazy {
        icon("maximize", "M8 3H5a2 2 0 0 0-2 2v3", "M21 8V5a2 2 0 0 0-2-2h-3", "M3 16v3a2 2 0 0 0 2 2h3", "M16 21h3a2 2 0 0 0 2-2v-3")
    }
    val Minimize by lazy {
        icon("minimize", "M8 3v3a2 2 0 0 1-2 2H3", "M21 8h-3a2 2 0 0 1-2-2V3", "M3 16h3a2 2 0 0 1 2 2v3", "M16 21v-3a2 2 0 0 1 2-2h3")
    }
    val Share by lazy {
        icon("share", circle(18f, 5f, 3f), circle(6f, 12f, 3f), circle(18f, 19f, 3f), "M8.59 13.51l6.83 3.98", "M15.41 6.51l-6.82 3.98")
    }
    val List by lazy { icon("list", "M3 6h.01", "M3 12h.01", "M3 18h.01", "M8 6h13", "M8 12h13", "M8 18h13") }
    val Volume by lazy {
        icon("volume", "M11 5L6 9H2v6h4l5 4V5z", "M15.54 8.46a5 5 0 0 1 0 7.07", "M19.07 4.93a10 10 0 0 1 0 14.14")
    }

    /** Son coupé : haut-parleur barré, en blanc (jamais en orange). */
    val VolumeOff by lazy { icon("volume-off", "M11 5L6 9H2v6h4l5 4V5z", "M3 3l18 18") }
    val Settings by lazy { icon("settings", "M20 7h-9", "M14 17H5", circle(17f, 17f, 3f), circle(7f, 7f, 3f)) }
    val Search by lazy { icon("search", circle(11f, 11f, 8f), "M21 21l-4.3-4.3") }
    val ChevronLeft by lazy { icon("chevron-left", "M15 18l-6-6 6-6") }
    val ChevronRight by lazy { icon("chevron-right", "M9 18l6-6-6-6") }
    val ChevronUp by lazy { icon("chevron-up", "M18 15l-6-6-6 6") }
    val ChevronDown by lazy { icon("chevron-down", "M6 9l6 6 6-6") }
    val ArrowLeft by lazy { icon("arrow-left", "M12 19l-7-7 7-7", "M19 12H5") }
    val Close by lazy { icon("close", "M18 6L6 18", "M6 6l12 12") }
    val Check by lazy { icon("check", "M20 6L9 17l-5-5") }
    val Undo by lazy { icon("undo", "M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8", "M3 3v5h5") }
    val WifiOff by lazy {
        icon(
            "wifi-off", "M12 20h.01", "M8.5 16.43a5 5 0 0 1 7 0", "M5 12.86a10 10 0 0 1 5.17-2.69",
            "M19 12.86a10 10 0 0 0-2-1.52", "M2 8.82a15 15 0 0 1 4.18-2.64", "M22 8.82a15 15 0 0 0-11.29-3.76", "M2 2l20 20",
        )
    }
    val AlertCircle by lazy { icon("alert-circle", circle(12f, 12f, 10f), "M12 8v4", "M12 16h.01") }
    val Play by lazy { icon("play", "M6 3l14 9-14 9V3z") }
    val Pause by lazy { icon("pause", "M6 4h4v16H6z", "M14 4h4v16h-4z") }
    val Gauge by lazy { icon("gauge", "M12 14l4-4", "M3.34 19a10 10 0 1 1 17.32 0") }
    val Globe by lazy {
        icon("globe", circle(12f, 12f, 10f), "M2 12h20", "M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z")
    }

    // Icônes de genre (Religion : un livre ouvert, symbole neutre qui ne désigne aucune confession).
    val Trophy by lazy {
        icon(
            "trophy", "M6 9H4.5a2.5 2.5 0 0 1 0-5H6", "M18 9h1.5a2.5 2.5 0 0 0 0-5H18", "M4 22h16",
            "M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22",
            "M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22", "M18 2H6v7a6 6 0 0 0 12 0V2Z",
        )
    }
    val Newspaper by lazy {
        icon(
            "newspaper",
            "M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2",
            "M18 14h-8", "M15 18h-5", "M10 6h8v4h-8V6Z",
        )
    }
    val Film by lazy {
        icon(
            "film", "M4 2h16a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z",
            "M7 2v20", "M17 2v20", "M2 12h20", "M2 7h5", "M2 17h5", "M17 17h5", "M17 7h5",
        )
    }
    val Tv by lazy { icon("tv", "M4 7h16a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2z", "M17 2l-5 5-5-5") }
    val Music by lazy { icon("music", "M9 18V5l12-2v13", circle(6f, 18f, 3f), circle(18f, 16f, 3f)) }
    val Smile by lazy { icon("smile", circle(12f, 12f, 10f), "M8 14s1.5 2 4 2 4-2 4-2", "M9 9h.01", "M15 9h.01") }
    val BookOpen by lazy {
        icon("book-open", "M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z", "M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z")
    }
    val RadioTower by lazy {
        icon(
            "radio-tower",
            "M4.9 16.1C1 12.2 1 5.8 4.9 1.9", "M7.8 4.7a6.14 6.14 0 0 0-.8 7.5", circle(12f, 9f, 2f),
            "M16.2 4.8c2 2 2.26 5.11.8 7.47", "M19.1 1.9a9.96 9.96 0 0 1 0 14.1", "M9.5 18h5", "M8 22l4-11 4 11",
        )
    }
    val Sparkles by lazy {
        icon(
            "sparkles",
            "M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966" +
                "l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558" +
                "a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z",
            "M20 2v4", "M22 4h-4", circle(4f, 20f, 2f),
        )
    }
    val Zap by lazy {
        icon(
            "zap",
            "M15.914 4a1.5 1.5 0 0 0-2.474-1.561l-9 9A1.5 1.5 0 0 0 5.5 14h4.002a.5.5 0 0 1 .471.666L8.086 20" +
                "a1.5 1.5 0 0 0 2.475 1.56l9-9A1.5 1.5 0 0 0 18.5 10h-3.997a.5.5 0 0 1-.472-.667z",
        )
    }

    /** Cercle exprimé en tracé, pour rester dans la même famille de chemins. */
    private fun circle(cx: Float, cy: Float, r: Float): String =
        "M${cx - r} ${cy}a$r $r 0 1 0 ${2 * r} 0a$r $r 0 1 0 ${-2 * r} 0Z"

    private fun icon(name: String, vararg paths: String, filled: Boolean = false): ImageVector =
        ImageVector.Builder(
            name = name,
            defaultWidth = 24.dp,
            defaultHeight = 24.dp,
            viewportWidth = 24f,
            viewportHeight = 24f,
        ).apply {
            paths.forEach { d ->
                addPath(
                    pathData = addPathNodes(d),
                    fill = if (filled) SolidColor(Color.Black) else null,
                    stroke = SolidColor(Color.Black),
                    strokeLineWidth = 2f,
                    strokeLineCap = StrokeCap.Round,
                    strokeLineJoin = StrokeJoin.Round,
                )
            }
        }.build()
}

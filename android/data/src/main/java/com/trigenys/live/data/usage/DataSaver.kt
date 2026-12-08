package com.trigenys.live.data.usage

import kotlin.math.roundToInt

/**
 * Niveaux d'économie de données (REQ-06). Les plafonds suivent l'échelle de débits
 * du simulateur R&D (rd/simulateur_v2.py : 145, 365, 730, 1100, 2000, 3000 kbit/s).
 */
enum class DataSaverMode(
    val label: String,
    val quality: String,
    /** Débit vidéo maximal en kbit/s ; null = pas de plafond (lecteur adaptatif). */
    val maxKbps: Int?,
) {
    MAX_SAVING("Économie max", "jusqu'à 270p", 365),
    BALANCED("Équilibré", "jusqu'à 360p", 730),
    STANDARD("Standard", "jusqu'à 540p", 2000),
    AUTO("Auto", "jusqu'à 720p", null),
    ;

    /** Débit retenu pour l'estimation : le plafond, ou le haut de l'échelle en mode Auto. */
    val estimateKbps: Int get() = maxKbps ?: DataUsage.LADDER_KBPS.last()

    val megabytesPerHour: Int get() = DataUsage.megabytesPerHour(estimateKbps)

    companion object {
        val DEFAULT = BALANCED
        fun fromName(name: String?): DataSaverMode = entries.firstOrNull { it.name == name } ?: DEFAULT
    }
}

object DataUsage {
    val LADDER_KBPS = listOf(145, 365, 730, 1100, 2000, 3000)

    /** Mo par heure de visionnage : kbit/s × 3600 s ÷ 8 bits ÷ 1000 ko. */
    fun megabytesPerHour(kbps: Int): Int = (kbps * 3600 / 8.0 / 1000.0).roundToInt()
}

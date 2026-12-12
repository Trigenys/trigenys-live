package com.trigenys.live.data.net

import android.content.Context
import android.os.Build
import android.telephony.CellInfo
import android.telephony.TelephonyManager

/**
 * Force du signal mobile en dBm, lue sans permission (API 29+). Null si inconnue : appareil sans radio (TV),
 * Android plus ancien, ou valeur non fournie par le modem. Le signal Wi-Fi n'est pas lu (permission supplémentaire).
 */
class CellSignal(context: Context) {
    private val telephony: TelephonyManager? = context.getSystemService(TelephonyManager::class.java)

    fun dbm(): Int? {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return null
        // Peut lever UnsupportedOperationException sans radio : on ne veut qu'une mesure, jamais un plantage.
        return runCatching { telephony?.signalStrength?.cellSignalStrengths }.getOrNull()
            ?.map { it.dbm }
            ?.firstOrNull { it != CellInfo.UNAVAILABLE }
    }
}

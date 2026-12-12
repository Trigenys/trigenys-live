package com.trigenys.live.data.net

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.telephony.TelephonyManager

/** Identité du réseau actif : type, plus l'opérateur mobile (MCC+MNC) s'il est connu. Sert de clé à la mémoire v6. */
fun interface NetworkIdentity {
    fun current(): String
}

/** Le nom du Wi-Fi n'est pas lu (permission de localisation) : tous les Wi-Fi partagent la clé `wifi`. */
class AndroidNetworkIdentity(context: Context) : NetworkIdentity {
    private val connectivity = context.getSystemService(ConnectivityManager::class.java)
    private val telephony: TelephonyManager? = context.getSystemService(TelephonyManager::class.java) // absent sur TV

    override fun current(): String {
        val caps = connectivity.getNetworkCapabilities(connectivity.activeNetwork) ?: return "none"
        return when {
            caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "ethernet"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) ->
                telephony?.networkOperator?.takeIf { it.isNotBlank() }?.let { "cell_$it" } ?: "cell"
            else -> "other"
        }
    }
}

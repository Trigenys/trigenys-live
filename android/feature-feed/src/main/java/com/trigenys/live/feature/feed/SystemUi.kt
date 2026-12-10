package com.trigenys.live.feature.feed

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.provider.Settings
import android.view.OrientationEventListener
import androidx.activity.compose.LocalActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import com.trigenys.live.data.catalogue.Channel

/** Masque les barres système (retour par glissement depuis le bord) tant que [hidden] est vrai. */
@Composable
internal fun SystemBarsEffect(hidden: Boolean) {
    val activity = LocalActivity.current ?: return
    DisposableEffect(activity, hidden) {
        val controller = activity.insetsController()
        if (hidden) {
            controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            controller.hide(WindowInsetsCompat.Type.systemBars())
        } else {
            controller.show(WindowInsetsCompat.Type.systemBars())
        }
        onDispose { controller.show(WindowInsetsCompat.Type.systemBars()) }
    }
}

/**
 * Orientation du Direct, comme les lecteurs vidéo courants : flux en portrait, plein écran en paysage.
 * Tourner le téléphone bascule de l'un à l'autre, seulement si la rotation automatique est active.
 * On réagit au geste (changement de tenue), pas à la tenue : sortir du plein écran au bouton,
 * téléphone couché, ne le relance pas.
 */
@Composable
internal fun OrientationEffect(fullscreen: Boolean, onFullscreen: (Boolean) -> Unit) {
    val activity = LocalActivity.current ?: return
    val isFullscreen by rememberUpdatedState(fullscreen)
    val toggle by rememberUpdatedState(onFullscreen)
    DisposableEffect(activity, fullscreen) {
        activity.requestedOrientation =
            if (fullscreen) ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE else ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
        onDispose { activity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED }
    }
    DisposableEffect(activity) {
        var last: Boolean? = null
        val listener = object : OrientationEventListener(activity) {
            override fun onOrientationChanged(degrees: Int) {
                val held = heldLandscape(degrees) ?: return
                val turned = last != null && last != held
                last = held
                if (turned && held != isFullscreen && autoRotate(activity)) toggle(held)
            }
        }
        listener.enable()
        onDispose { listener.disable() }
    }
}

/** Tenue du téléphone d'après l'angle du capteur : vrai couché, faux debout, null entre les deux (hystérésis). */
internal fun heldLandscape(degrees: Int): Boolean? = when {
    degrees == OrientationEventListener.ORIENTATION_UNKNOWN -> null
    degrees in 60..120 || degrees in 240..300 -> true
    degrees <= 30 || degrees >= 330 -> false
    else -> null
}

private fun autoRotate(context: Context): Boolean =
    Settings.System.getInt(context.contentResolver, Settings.System.ACCELEROMETER_ROTATION, 0) == 1

private fun Activity.insetsController(): WindowInsetsControllerCompat =
    WindowCompat.getInsetsController(window, window.decorView)

/** Partage texte seulement : aucune donnée personnelle, aucun lien de flux. */
internal fun shareChannel(context: Context, channel: Channel) {
    val send = Intent(Intent.ACTION_SEND).apply {
        type = "text/plain"
        putExtra(Intent.EXTRA_TEXT, "Je regarde ${channel.name} en direct sur Prisme.")
    }
    context.startActivity(Intent.createChooser(send, "Partager la chaîne").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
}

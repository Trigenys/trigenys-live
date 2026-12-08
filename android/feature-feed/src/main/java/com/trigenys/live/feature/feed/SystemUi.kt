package com.trigenys.live.feature.feed

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import androidx.activity.compose.LocalActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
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

/** Plein écran : paysage tant que le mode est actif, orientation libre ensuite. */
@Composable
internal fun LandscapeEffect() {
    val activity = LocalActivity.current ?: return
    DisposableEffect(activity) {
        activity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        onDispose { activity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED }
    }
}

private fun Activity.insetsController(): WindowInsetsControllerCompat =
    WindowCompat.getInsetsController(window, window.decorView)

/** Partage texte seulement : aucune donnée personnelle, aucun lien de flux. */
internal fun shareChannel(context: Context, channel: Channel) {
    val send = Intent(Intent.ACTION_SEND).apply {
        type = "text/plain"
        putExtra(Intent.EXTRA_TEXT, "Je regarde ${channel.name} en direct sur Trigenys Live.")
    }
    context.startActivity(Intent.createChooser(send, "Partager la chaîne").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
}

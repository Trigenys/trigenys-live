package com.trigenys.live.update

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import java.io.File
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow

/**
 * Installe l'APK vérifié par une session `PackageInstaller` (repris de Trigenys Flux). Sur Android 12+,
 * la session demande `USER_ACTION_NOT_REQUIRED` : Android l'honore dès que Prisme est l'installeur de
 * l'appli, donc à partir de la deuxième mise à jour intégrée ; la première demande une confirmation.
 */
object SessionInstaller {

    private val _failures = MutableSharedFlow<String>(extraBufferCapacity = 1)

    /** Échecs rapportés par le système après validation de la session. */
    val failures: SharedFlow<String> = _failures

    /** Bloquant (copie de l'APK) : à appeler hors du thread principal. */
    fun install(context: Context, apk: File) {
        if (!context.packageManager.canRequestPackageInstalls()) {
            // Autorisation « Installer des applis inconnues », accordée une seule fois.
            context.startActivity(
                Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}"))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            )
            return
        }
        val installer = context.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setAppPackageName(context.packageName)
            setSize(apk.length())
            setInstallReason(PackageManager.INSTALL_REASON_USER)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
            }
        }
        val sessionId = installer.createSession(params)
        try {
            installer.openSession(sessionId).use { session ->
                apk.inputStream().use { input ->
                    session.openWrite("prisme.apk", 0, apk.length()).use { output ->
                        input.copyTo(output)
                        session.fsync(output)
                    }
                }
                session.commit(statusIntent(context, sessionId).intentSender)
            }
        } catch (e: Exception) {
            runCatching { installer.abandonSession(sessionId) }
            throw e
        }
    }

    /** Explicite et modifiable : le système y ajoute le statut et, au besoin, l'écran de confirmation. */
    private fun statusIntent(context: Context, sessionId: Int): PendingIntent {
        val mutable = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
        return PendingIntent.getBroadcast(
            context,
            sessionId,
            Intent(context, UpdateInstallReceiver::class.java).setPackage(context.packageName),
            PendingIntent.FLAG_UPDATE_CURRENT or mutable,
        )
    }

    internal fun report(status: Int) {
        failureMessage(status)?.let { _failures.tryEmit(it) }
    }

    /** null : succès ou attente de l'utilisateur, rien à afficher. */
    fun failureMessage(status: Int): String? = when (status) {
        PackageInstaller.STATUS_SUCCESS, PackageInstaller.STATUS_PENDING_USER_ACTION -> null
        PackageInstaller.STATUS_FAILURE_ABORTED -> "Installation annulée."
        PackageInstaller.STATUS_FAILURE_BLOCKED -> "Installation bloquée par l'appareil."
        PackageInstaller.STATUS_FAILURE_CONFLICT ->
            "Conflit avec la version installée (signature différente) : désinstalle Prisme puis réinstalle-le."
        PackageInstaller.STATUS_FAILURE_INCOMPATIBLE -> "Cette version n'est pas compatible avec l'appareil."
        PackageInstaller.STATUS_FAILURE_STORAGE -> "Espace de stockage insuffisant."
        else -> "Échec de l'installation."
    }
}

/** Statut de la session (non exporté : seul le système l'appelle, via notre PendingIntent). */
class UpdateInstallReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            @Suppress("DEPRECATION")
            val confirm = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
            } else {
                intent.getParcelableExtra(Intent.EXTRA_INTENT)
            }
            confirm?.let { runCatching { context.startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } }
        }
        SessionInstaller.report(status)
    }
}

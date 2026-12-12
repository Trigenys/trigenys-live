package com.trigenys.live.settings

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.core.content.FileProvider
import java.io.File

/** Partage manuel des journaux réseau (feuille de partage Android). Faux s'il n'y a rien à partager ou nulle part où le faire. */
fun shareNetLogs(context: Context, files: List<File>): Boolean {
    if (files.isEmpty()) return false
    val uris = files.map { FileProvider.getUriForFile(context, "${context.packageName}.netlog", it) }
    val send = Intent(Intent.ACTION_SEND_MULTIPLE)
        .setType("text/tab-separated-values")
        .putParcelableArrayListExtra(Intent.EXTRA_STREAM, ArrayList<Uri>(uris))
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    return try {
        context.startActivity(Intent.createChooser(send, "Exporter les traces réseau").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        true
    } catch (_: ActivityNotFoundException) {
        false // TV sans application de partage
    }
}

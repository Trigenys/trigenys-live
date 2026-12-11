package com.trigenys.live.player

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.trigenys.live.player.v6.V6Debug

/** Panneau de débogage caché du moteur v6 : palier, estimation, retard cible, vitesse. */
@Composable
internal fun DebugPanel(d: V6Debug, modifier: Modifier) {
    Box(modifier, contentAlignment = Alignment.TopStart) {
        BasicText(
            text = "v6  palier ${d.tierKbps ?: "-"} kbit/s\nestim. ${d.estimateKbps ?: "-"} kbit/s\n" +
                "retard %.1f s (cible %.0f s)\ntampon %.1f s  vitesse %.3f".format(d.latencyS, d.targetS, d.bufferS, d.speed),
            style = TextStyle(color = Color.White, fontSize = 11.sp),
            modifier = Modifier.padding(8.dp).background(Color(0xAA000000)).padding(6.dp),
        )
    }
}

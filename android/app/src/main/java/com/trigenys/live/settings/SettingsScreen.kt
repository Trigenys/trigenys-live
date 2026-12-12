package com.trigenys.live.settings

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import android.widget.Toast
import java.io.File
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.trigenys.live.coreui.components.SkeletonBox
import com.trigenys.live.coreui.components.SkeletonContainer
import com.trigenys.live.coreui.components.dotPattern
import com.trigenys.live.coreui.components.focusRing
import com.trigenys.live.coreui.icons.LiveIcons
import com.trigenys.live.coreui.theme.LiveColors
import com.trigenys.live.coreui.theme.LiveShapes
import com.trigenys.live.data.usage.DataSaverMode
import com.trigenys.live.update.SessionInstaller

@Composable
fun SettingsRoute(viewModel: SettingsViewModel, netLogFiles: () -> List<File> = { emptyList() }) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    SettingsScreen(
        state = state,
        onDataSaver = viewModel::setDataSaver,
        onTelemetryConsent = viewModel::setTelemetryConsent,
        onAlgoV6 = viewModel::setAlgoV6,
        onDebugPanel = viewModel::setDebugPanel,
        onCheckUpdate = viewModel::checkForUpdate,
        onDownloadUpdate = viewModel::downloadUpdate,
        onInstallUpdate = { viewModel.installUpdate { SessionInstaller.install(context.applicationContext, it) } },
        onExportNetLogs = {
            if (!shareNetLogs(context, netLogFiles())) Toast.makeText(context, "Aucune trace réseau à exporter.", Toast.LENGTH_SHORT).show()
        },
    )
}

@Composable
fun SettingsScreen(
    state: SettingsUiState,
    onDataSaver: (DataSaverMode) -> Unit,
    onTelemetryConsent: (Boolean) -> Unit,
    onCheckUpdate: () -> Unit = {},
    onDownloadUpdate: () -> Unit = {},
    onInstallUpdate: () -> Unit = {},
    onAlgoV6: (Boolean) -> Unit = {},
    onDebugPanel: (Boolean) -> Unit = {},
    onExportNetLogs: () -> Unit = {},
) {
    // Section avancée cachée : 7 appuis sur « À propos ».
    var taps by remember { mutableIntStateOf(0) }
    Column(
        Modifier
            .fillMaxSize()
            .background(LiveColors.Background)
            .dotPattern()
            .statusBarsPadding(),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 8.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                "Réglages",
                style = MaterialTheme.typography.titleLarge,
                color = LiveColors.On,
                modifier = Modifier.padding(horizontal = 8.dp).semantics { heading() },
            )
        }
        Column(
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            SectionTitle("Économie de données")
            Text(
                "Consommation estimée pour une heure de direct. La qualité baisse d'elle-même si le réseau faiblit.",
                style = MaterialTheme.typography.bodyMedium,
                color = LiveColors.Muted,
            )
            // Préférences pas encore lues : des cartes fantômes plutôt qu'un choix par défaut qui changerait sous le doigt.
            if (state.loading) {
                SkeletonContainer(Modifier.fillMaxWidth().testTag("settings-skeleton"), contentDescription = "Chargement des réglages") {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        repeat(DataSaverMode.entries.size) { RowSkeleton() }
                    }
                }
            } else {
                Column(Modifier.selectableGroup(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    DataSaverMode.entries.forEach { mode ->
                        DataSaverRow(mode = mode, selected = mode == state.dataSaver, onSelect = { onDataSaver(mode) })
                    }
                }
            }
            Spacer(Modifier.heightIn(min = 16.dp))
            SectionTitle("Mesures anonymes")
            if (state.loading) {
                SkeletonContainer(Modifier.fillMaxWidth(), contentDescription = "Chargement des réglages") { RowSkeleton() }
            } else {
                TelemetryRow(consent = state.telemetryConsent, onChange = onTelemetryConsent)
            }
            Spacer(Modifier.heightIn(min = 16.dp))
            state.versionName?.let { version ->
                SectionTitle("Mise à jour")
                UpdateRow(version, state.update, onCheckUpdate, onDownloadUpdate, onInstallUpdate)
                Spacer(Modifier.heightIn(min = 16.dp))
            }
            SectionTitle("À propos", Modifier.clickable { taps++ })
            if (taps >= 7) {
                AdvancedSection(state, onAlgoV6, onDebugPanel, onExportNetLogs)
            }
            Text(
                "Les chaînes de cette version sont des flux de démonstration publics et libres de droits.",
                style = MaterialTheme.typography.bodyMedium,
                color = LiveColors.Muted,
            )
            Spacer(Modifier.navigationBarsPadding().padding(bottom = 24.dp))
        }
    }
}

@Composable
private fun UpdateRow(
    version: String,
    update: UpdateUi,
    onCheck: () -> Unit,
    onDownload: () -> Unit,
    onInstall: () -> Unit,
) {
    val (title, subtitle, action) = when (update) {
        UpdateUi.Idle -> Triple("Rechercher une mise à jour", "Version installée : $version", onCheck)
        UpdateUi.Checking -> Triple("Recherche en cours…", "Version installée : $version", null)
        UpdateUi.UpToDate -> Triple("Rechercher une mise à jour", "Tu as déjà la dernière version ($version).", onCheck)
        is UpdateUi.Available -> Triple(
            "Télécharger la version ${update.info.versionName}",
            update.info.notes.ifBlank { "Version installée : $version" },
            onDownload,
        )
        is UpdateUi.Downloading -> Triple("Téléchargement… ${(update.progress * 100).toInt()} %", "Garde l'appli ouverte.", null)
        is UpdateUi.Ready -> Triple(
            "Installer la version ${update.info.versionName}",
            "Android demande confirmation ; tes réglages sont conservés. Une autorisation « sources inconnues » peut être demandée une fois.",
            onInstall,
        )
        is UpdateUi.Error -> Triple("Réessayer", update.message, onCheck)
    }
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 64.dp)
            .focusRing(LiveShapes.Card)
            .clip(LiveShapes.Card)
            .background(LiveColors.Surface)
            .border(1.5.dp, if (action != null) LiveColors.Accent else LiveColors.Border, LiveShapes.Card)
            .then(if (action != null) Modifier.selectable(selected = false, role = Role.Button, onClick = action) else Modifier)
            .padding(horizontal = 16.dp, vertical = 12.dp)
            .testTag("update"),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleMedium, color = LiveColors.On)
            Text(subtitle, style = MaterialTheme.typography.bodyMedium, color = LiveColors.Muted)
        }
    }
}

@Composable
private fun SectionTitle(text: String, extra: Modifier = Modifier) {
    Text(
        text,
        style = MaterialTheme.typography.titleMedium,
        color = LiveColors.On,
        modifier = extra.padding(top = 8.dp).semantics { heading() },
    )
}

@Composable
private fun DataSaverRow(mode: DataSaverMode, selected: Boolean, onSelect: () -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 64.dp)
            .focusRing(LiveShapes.Card)
            .clip(LiveShapes.Card)
            .background(LiveColors.Surface)
            .border(1.5.dp, if (selected) LiveColors.Accent else LiveColors.Border, LiveShapes.Card)
            .selectable(selected = selected, role = Role.RadioButton, onClick = onSelect)
            .padding(horizontal = 16.dp, vertical = 12.dp)
            .testTag("saver-${mode.name}"),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(mode.label, style = MaterialTheme.typography.titleMedium, color = LiveColors.On)
            Text(mode.quality, style = MaterialTheme.typography.bodyMedium, color = LiveColors.Muted)
        }
        Text("≈ ${mode.megabytesPerHour} Mo/h", style = MaterialTheme.typography.bodyLarge, color = LiveColors.On)
        Spacer(Modifier.width(12.dp))
        if (selected) {
            Icon(LiveIcons.Check, contentDescription = null, tint = LiveColors.Accent, modifier = Modifier.size(24.dp))
        } else {
            Spacer(Modifier.size(24.dp))
        }
    }
}

@Composable
private fun TelemetryRow(consent: Boolean?, onChange: (Boolean) -> Unit) {
    val checked = consent == true
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 64.dp)
            .focusRing(LiveShapes.Card)
            .clip(LiveShapes.Card)
            .background(LiveColors.Surface)
            .border(1.5.dp, LiveColors.Border, LiveShapes.Card)
            .toggleable(value = checked, role = Role.Switch, onValueChange = onChange)
            .padding(horizontal = 16.dp, vertical = 12.dp)
            .testTag("telemetry"),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text("Aider à améliorer la lecture", style = MaterialTheme.typography.titleMedium, color = LiveColors.On)
            Text(
                when (consent) {
                    true -> "Coupures et temps de chargement, sans ton nom ni ce que tu regardes."
                    false -> "Désactivé : rien n'est envoyé."
                    null -> "Pas encore de réponse : rien n'est envoyé."
                },
                style = MaterialTheme.typography.bodyMedium,
                color = LiveColors.Muted,
            )
        }
        Spacer(Modifier.width(12.dp))
        Switch(
            checked = checked,
            onCheckedChange = null,
            colors = SwitchDefaults.colors(
                checkedTrackColor = LiveColors.Accent,
                checkedThumbColor = LiveColors.OnAccent,
                uncheckedTrackColor = LiveColors.Background,
                uncheckedThumbColor = LiveColors.Muted,
                uncheckedBorderColor = LiveColors.Border,
            ),
        )
    }
}

/** Carte fantôme de la hauteur d'une ligne de réglage (titre et sous-titre). */
@Composable
private fun RowSkeleton() {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 68.dp)
            .clip(LiveShapes.Card)
            .border(1.5.dp, LiveColors.Border.copy(alpha = 0.5f), LiveShapes.Card)
            .padding(horizontal = 16.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            SkeletonBox(Modifier.fillMaxWidth(0.45f).height(14.dp), shape = LiveShapes.Pill)
            SkeletonBox(Modifier.fillMaxWidth(0.7f).height(12.dp), shape = LiveShapes.Pill)
        }
        Spacer(Modifier.width(12.dp))
        SkeletonBox(Modifier.size(width = 56.dp, height = 14.dp), shape = LiveShapes.Pill)
    }
}

@Composable
private fun AdvancedSection(state: SettingsUiState, onAlgoV6: (Boolean) -> Unit, onDebugPanel: (Boolean) -> Unit, onExportNetLogs: () -> Unit) {
    SwitchRow(
        "Algorithme de lecture v6 (expérimental)",
        if (state.algoV6) "v6 actif : appliqué à la prochaine chaîne ouverte." else "Désactivé : lecteur par défaut.",
        state.algoV6, onAlgoV6, "algo-v6",
    )
    SwitchRow("Panneau de débogage", "Palier, estimation, retard cible et vitesse sur la vidéo (v6 seulement).", state.debugPanel, onDebugPanel, "debug-panel")
    if (state.debugPanel) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 64.dp)
                .focusRing(LiveShapes.Card)
                .clip(LiveShapes.Card)
                .background(LiveColors.Surface)
                .border(1.5.dp, LiveColors.Border, LiveShapes.Card)
                .selectable(selected = false, role = Role.Button, onClick = onExportNetLogs)
                .padding(horizontal = 16.dp, vertical = 12.dp)
                .testTag("export-netlog"),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f)) {
                Text("Exporter les traces réseau", style = MaterialTheme.typography.titleMedium, color = LiveColors.On)
                Text("Enregistrées pendant la lecture si tu as accepté les mesures ; aucune donnée personnelle.", style = MaterialTheme.typography.bodyMedium, color = LiveColors.Muted)
            }
        }
    }
}

@Composable
private fun SwitchRow(title: String, subtitle: String, checked: Boolean, onChange: (Boolean) -> Unit, tag: String) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 64.dp)
            .focusRing(LiveShapes.Card)
            .clip(LiveShapes.Card)
            .background(LiveColors.Surface)
            .border(1.5.dp, LiveColors.Border, LiveShapes.Card)
            .toggleable(value = checked, role = Role.Switch, onValueChange = onChange)
            .padding(horizontal = 16.dp, vertical = 12.dp)
            .testTag(tag),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleMedium, color = LiveColors.On)
            Text(subtitle, style = MaterialTheme.typography.bodyMedium, color = LiveColors.Muted)
        }
        Spacer(Modifier.width(12.dp))
        Switch(
            checked = checked,
            onCheckedChange = null,
            colors = SwitchDefaults.colors(
                checkedTrackColor = LiveColors.Accent,
                checkedThumbColor = LiveColors.OnAccent,
                uncheckedTrackColor = LiveColors.Background,
                uncheckedThumbColor = LiveColors.Muted,
            ),
        )
    }
}

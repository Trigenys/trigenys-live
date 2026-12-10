package com.trigenys.live.coreui.components

import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import com.trigenys.live.coreui.theme.LiveColors

data class BottomBarItem(val key: String, val label: String, val icon: ImageVector)

/** Barre de navigation principale, en bas de l'écran. */
@Composable
fun LiveBottomBar(
    items: List<BottomBarItem>,
    selected: String?,
    onSelect: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    NavigationBar(modifier = modifier, containerColor = LiveColors.Background, contentColor = LiveColors.On) {
        items.forEach { item ->
            NavigationBarItem(
                selected = item.key == selected,
                onClick = { onSelect(item.key) },
                icon = { Icon(item.icon, contentDescription = null) },
                label = { Text(item.label) },
                modifier = Modifier.testTag("tab-${item.key}"),
                colors = NavigationBarItemDefaults.colors(
                    selectedIconColor = LiveColors.Accent,
                    selectedTextColor = LiveColors.Accent,
                    indicatorColor = LiveColors.AccentTint,
                    unselectedIconColor = LiveColors.Muted,
                    unselectedTextColor = LiveColors.Muted,
                ),
            )
        }
    }
}

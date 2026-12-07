package com.trigenys.live.settings

import com.trigenys.live.data.prefs.UserPreferences
import com.trigenys.live.data.usage.DataSaverMode
import com.trigenys.live.testing.InMemoryPreferencesRepository
import com.trigenys.live.testing.MainDispatcherRule
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test

class SettingsViewModelTest {

    @get:Rule
    val main = MainDispatcherRule()

    @Test
    fun `reflects and updates stored preferences`() {
        val prefs = InMemoryPreferencesRepository(UserPreferences(dataSaver = DataSaverMode.STANDARD))
        val vm = SettingsViewModel(prefs)
        with(vm.state.value) {
            assertFalse(loading)
            assertEquals(DataSaverMode.STANDARD, dataSaver)
            assertNull("aucune réponse : rien n'est envoyé", telemetryConsent)
        }
        vm.setDataSaver(DataSaverMode.MAX_SAVING)
        vm.setTelemetryConsent(true)
        assertEquals(DataSaverMode.MAX_SAVING, vm.state.value.dataSaver)
        assertEquals(true, vm.state.value.telemetryConsent)
        assertEquals(true, prefs.current.value.telemetryConsent)
    }
}

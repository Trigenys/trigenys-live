package com.trigenys.live.data

import androidx.datastore.core.okio.OkioStorage
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.core.PreferencesSerializer
import com.trigenys.live.data.prefs.DataStorePreferencesRepository
import com.trigenys.live.data.usage.DataSaverMode
import java.io.File
import kotlinx.coroutines.flow.first
import okio.FileSystem
import okio.Path.Companion.toPath
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class PreferencesRepositoryTest {

    @get:Rule val tmp = TemporaryFolder()

    private fun TestScope.repository(file: File = tmp.newFile("prefs.preferences_pb").also { it.delete() }) =
        DataStorePreferencesRepository(
            // Stockage Okio explicite : le stockage fichier d'Android ne sait pas remplacer
            // le fichier sous Windows (renommage refusé) quand les tests tournent sur la JVM.
            PreferenceDataStoreFactory.create(
                storage = OkioStorage(FileSystem.SYSTEM, PreferencesSerializer) { file.absolutePath.toPath() },
                scope = backgroundScope,
            ),
        )

    @Test
    fun `valeurs par défaut sans données enregistrées`() = runTest(UnconfinedTestDispatcher()) {
        val prefs = repository().preferences.first()
        assertFalse(prefs.onboardingDone)
        assertNull(prefs.telemetryConsent)
        assertEquals(DataSaverMode.BALANCED, prefs.dataSaver)
        assertTrue(prefs.favorites.isEmpty())
    }

    @Test
    fun `onboarding, économie de données, consentement et favoris sont persistés`() =
        runTest(UnconfinedTestDispatcher()) {
            val repo = repository()
            repo.completeOnboarding(setOf("sport", "info"), setOf("fr", "ff"))
            repo.setDataSaver(DataSaverMode.MAX_SAVING)
            repo.setTelemetryConsent(false)
            repo.toggleFavorite("info-24")
            repo.toggleFavorite("afro-hits")
            repo.toggleFavorite("afro-hits")

            val prefs = repo.preferences.first()
            assertTrue(prefs.onboardingDone)
            assertEquals(setOf("sport", "info"), prefs.likedGenres)
            assertEquals(setOf("fr", "ff"), prefs.languages)
            assertEquals(DataSaverMode.MAX_SAVING, prefs.dataSaver)
            assertEquals(false, prefs.telemetryConsent)
            assertEquals(setOf("info-24"), prefs.favorites)
        }
}

package com.trigenys.live.data

import androidx.datastore.core.okio.OkioStorage
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.core.PreferencesSerializer
import com.trigenys.live.data.v6.V6MemoryStore
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import okio.FileSystem
import okio.Path.Companion.toPath
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class V6MemoryStoreTest {
    @get:Rule val tmp = TemporaryFolder()

    @Test
    fun `une entrée par réseau`() = runTest(UnconfinedTestDispatcher()) {
        val file = tmp.newFile("v6.preferences_pb").also { it.delete() }
        val store = V6MemoryStore(
            PreferenceDataStoreFactory.create(
                storage = OkioStorage(FileSystem.SYSTEM, PreferencesSerializer) { file.absolutePath.toPath() },
                scope = backgroundScope,
            ),
        )
        assertNull(store.load("wifi"))
        store.save("wifi", "20.0;1.0:8.0")
        store.save("cell_62401", "15.0;")
        assertEquals("20.0;1.0:8.0", store.load("wifi"))
        assertEquals("15.0;", store.load("cell_62401"))
        store.save("wifi", "18.0;")
        assertEquals("18.0;", store.load("wifi"))
    }
}

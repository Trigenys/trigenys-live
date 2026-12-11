package com.trigenys.live.data.v6

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.emptyPreferences
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStoreFile
import java.io.IOException
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.first

/** Mémoire réseau du lecteur v6, une entrée par réseau (clé : type de réseau + opérateur), sérialisée par le lecteur. */
class V6MemoryStore(private val dataStore: DataStore<Preferences>) {

    suspend fun load(networkKey: String): String? =
        dataStore.data.catch { e -> if (e is IOException) emit(emptyPreferences()) else throw e }.first()[key(networkKey)]

    suspend fun save(networkKey: String, value: String) {
        dataStore.edit { it[key(networkKey)] = value }
    }

    private fun key(networkKey: String) = stringPreferencesKey("mem_$networkKey")

    companion object {
        fun create(context: Context): V6MemoryStore =
            V6MemoryStore(PreferenceDataStoreFactory.create { context.applicationContext.preferencesDataStoreFile("v6_memory") })
    }
}

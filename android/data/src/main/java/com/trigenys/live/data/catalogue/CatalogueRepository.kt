package com.trigenys.live.data.catalogue

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Source du catalogue ; l'implémentation réseau (GitHub Pages) viendra derrière ce contrat. */
fun interface CatalogueRepository {
    suspend fun load(): Catalogue
}

/** Catalogue d'exemple embarqué dans l'APK (assets/catalogue/channels.json). */
class AssetCatalogueRepository(
    private val context: Context,
    private val path: String = "catalogue/channels.json",
) : CatalogueRepository {
    override suspend fun load(): Catalogue = withContext(Dispatchers.IO) {
        val text = context.assets.open(path).bufferedReader(Charsets.UTF_8).use { it.readText() }
        CatalogueParser.parse(text)
    }
}

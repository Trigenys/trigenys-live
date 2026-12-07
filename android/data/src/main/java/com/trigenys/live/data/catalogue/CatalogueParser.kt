package com.trigenys.live.data.catalogue

import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json

/** Erreur de catalogue avec un message qui dit quoi corriger dans le JSON. */
class CatalogueException(message: String, cause: Throwable? = null) : Exception(message, cause)

/**
 * Lit et valide le catalogue. Les règles reprennent `android/data/schema/channels.schema.json` :
 * identifiants uniques, au moins un flux HTTPS par chaîne, genres connus, couleur #RRGGBB.
 */
object CatalogueParser {
    const val SUPPORTED_SCHEMA = 1

    private val json = Json { ignoreUnknownKeys = true }
    private val colorRegex = Regex("^#[0-9A-Fa-f]{6}$")

    fun parse(text: String): Catalogue {
        val catalogue = try {
            json.decodeFromString(Catalogue.serializer(), text)
        } catch (e: SerializationException) {
            throw CatalogueException("Catalogue illisible : ${e.message}", e)
        } catch (e: IllegalArgumentException) {
            throw CatalogueException("Catalogue invalide : ${e.message}", e)
        }
        validate(catalogue)
        return catalogue
    }

    private fun validate(catalogue: Catalogue) {
        if (catalogue.schemaVersion != SUPPORTED_SCHEMA) {
            throw CatalogueException(
                "schemaVersion ${catalogue.schemaVersion} non prise en charge (attendu $SUPPORTED_SCHEMA)",
            )
        }
        val duplicates = catalogue.channels.groupBy { it.id }.filterValues { it.size > 1 }.keys
        if (duplicates.isNotEmpty()) {
            throw CatalogueException("Identifiants de chaîne en double : ${duplicates.joinToString()}")
        }
        catalogue.channels.forEach { channel ->
            val where = "chaîne « ${channel.id} »"
            if (channel.id.isBlank() || channel.name.isBlank()) {
                throw CatalogueException("$where : id et name sont obligatoires")
            }
            if (channel.streams.isEmpty()) throw CatalogueException("$where : aucun flux")
            channel.streams.forEach { stream ->
                if (!stream.url.startsWith("https://")) {
                    throw CatalogueException("$where : flux non HTTPS (${stream.url})")
                }
            }
            if (!colorRegex.matches(channel.color)) {
                throw CatalogueException("$where : couleur « ${channel.color} » attendue au format #RRGGBB")
            }
            val unknown = channel.genres.filter { Genre.fromId(it) == null }
            if (unknown.isNotEmpty()) {
                throw CatalogueException("$where : genres inconnus ${unknown.joinToString()}")
            }
        }
    }
}

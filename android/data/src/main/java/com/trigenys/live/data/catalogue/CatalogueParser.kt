package com.trigenys.live.data.catalogue

import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.JsonPrimitive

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

    /** Catalogue lu en tolérant les chaînes invalides ; [skipped] dit lesquelles et pourquoi. */
    data class Lenient(val catalogue: Catalogue, val skipped: List<String>)

    /**
     * Pour un catalogue téléchargé : une chaîne invalide (champ manquant, flux en http, genre
     * inconnu, id en double) est écartée et signalée, les autres restent. La structure du fichier
     * (JSON lisible, schemaVersion) reste stricte.
     */
    fun parseLenient(text: String): Lenient {
        val root = try {
            json.parseToJsonElement(text).jsonObject
        } catch (e: SerializationException) {
            throw CatalogueException("Catalogue illisible : ${e.message}", e)
        } catch (e: IllegalArgumentException) {
            throw CatalogueException("Catalogue illisible : ${e.message}", e)
        }
        val version = (root["schemaVersion"] as? JsonPrimitive)?.intOrNull
        if (version != SUPPORTED_SCHEMA) {
            throw CatalogueException("schemaVersion $version non prise en charge (attendu $SUPPORTED_SCHEMA)")
        }
        val skipped = mutableListOf<String>()
        val seen = mutableSetOf<String>()
        val channels = (root["channels"] as? JsonArray).orEmpty().mapIndexedNotNull { index, element ->
            val channel = try {
                json.decodeFromJsonElement(Channel.serializer(), element)
            } catch (e: SerializationException) {
                skipped += "chaîne n°${index + 1} : illisible (${e.message})"
                return@mapIndexedNotNull null
            } catch (e: IllegalArgumentException) {
                skipped += "chaîne n°${index + 1} : invalide (${e.message})"
                return@mapIndexedNotNull null
            }
            val problem = channelProblem(channel) ?: if (!seen.add(channel.id)) "identifiant en double" else null
            if (problem != null) skipped += "chaîne « ${channel.id} » : $problem"
            channel.takeIf { problem == null }
        }
        val demo = (root["demo"] as? JsonPrimitive)?.booleanOrNull ?: false
        return Lenient(Catalogue(schemaVersion = SUPPORTED_SCHEMA, demo = demo, channels = channels), skipped)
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
            channelProblem(channel)?.let { throw CatalogueException("chaîne « ${channel.id} » : $it") }
        }
    }

    /** Ce qui rend une chaîne inutilisable, ou `null` si elle est valide. */
    private fun channelProblem(channel: Channel): String? = when {
        channel.id.isBlank() || channel.name.isBlank() -> "id et name sont obligatoires"
        channel.streams.isEmpty() -> "aucun flux"
        channel.streams.any { !it.url.startsWith("https://") } ->
            "flux non HTTPS (${channel.streams.first { !it.url.startsWith("https://") }.url})"
        !colorRegex.matches(channel.color) -> "couleur « ${channel.color} » attendue au format #RRGGBB"
        else -> channel.genres.filter { Genre.fromId(it) == null }.takeIf { it.isNotEmpty() }
            ?.let { "genres inconnus ${it.joinToString()}" }
    }
}

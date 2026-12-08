package com.trigenys.live.data.catalogue

import kotlinx.serialization.Serializable

/** Catalogue de chaînes, au format décrit dans docs/architecture/ARCHITECTURE.md. */
@Serializable
data class Catalogue(
    val schemaVersion: Int,
    /** Vrai tant que le catalogue ne contient que des flux de démonstration libres de droits. */
    val demo: Boolean = false,
    val channels: List<Channel>,
) {
    val activeChannels: List<Channel> get() = channels.filter { it.active }
}

@Serializable
data class Channel(
    val id: String,
    val name: String,
    /** Monogramme affiché tant que le logo n'est pas chargé (2 à 3 caractères). */
    val mono: String,
    /** Couleur de la tuile, au format #RRGGBB. */
    val color: String,
    val country: String,
    val languages: List<String>,
    val genres: List<String>,
    val logo: String? = null,
    val streams: List<Stream>,
    val active: Boolean = true,
    val nowPlaying: String? = null,
    val next: String? = null,
) {
    val primaryStream: Stream get() = streams.first()
}

@Serializable
data class Stream(
    val url: String,
    val type: String = "hls",
    /** Provenance et licence du flux, pour vérifier REQ-10. */
    val source: String? = null,
)

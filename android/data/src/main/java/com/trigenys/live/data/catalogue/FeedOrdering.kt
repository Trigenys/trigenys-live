package com.trigenys.live.data.catalogue

/**
 * Ordre du feed « Pour toi » : d'abord les chaînes qui parlent une langue choisie et
 * couvrent un genre aimé, puis les autres. L'ordre du catalogue départage (tri stable).
 */
object FeedOrdering {
    fun rank(
        channels: List<Channel>,
        likedGenres: Set<String>,
        languages: Set<String>,
    ): List<Channel> = channels.sortedByDescending { score(it, likedGenres, languages) }

    private fun score(channel: Channel, likedGenres: Set<String>, languages: Set<String>): Int {
        val genre = if (channel.genres.any { it in likedGenres }) 2 else 0
        val language = if (languages.isEmpty() || channel.languages.any { it in languages }) 1 else 0
        return genre + language
    }
}

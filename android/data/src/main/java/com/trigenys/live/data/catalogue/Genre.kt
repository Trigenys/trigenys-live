package com.trigenys.live.data.catalogue

/** Genres proposés à l'onboarding ; l'identifiant est celui du catalogue JSON. */
enum class Genre(val id: String, val label: String, val description: String) {
    SPORT("sport", "Sport", "Foot, basket, combat, athlétisme. Les matchs en direct et les résumés."),
    INFO("info", "Info", "Actualité locale et internationale, en continu."),
    FILMS("films", "Films", "Action, drame, comédie, Nollywood et grands classiques."),
    SERIES("series", "Séries", "Feuilletons, télénovelas et séries africaines."),
    MUSIQUE("musique", "Musique", "Clips, concerts, afrobeats, makossa, rap."),
    ENFANTS("enfants", "Enfants", "Dessins animés et programmes jeunesse."),
    DOCS("docs", "Docs", "Nature, histoire, science, voyages."),
    RELIGION("religion", "Religion", "Cultes, prêches et chants."),
    GENERALISTE("generaliste", "Généraliste", "Les grandes chaînes : un peu de tout, toute la journée."),
    DIVERTISSEMENT("divertissement", "Divertissement", "Jeux, humour, talk-shows, téléréalité."),
    ANIMES("animes", "Animés", "Anime japonais : séries, films, shōnen et classiques."),
    ;

    companion object {
        private val byId = entries.associateBy { it.id }
        fun fromId(id: String): Genre? = byId[id]
    }
}

/** Langue de visionnage : nom natif et libellé en français. */
data class Language(val id: String, val native: String, val french: String)

object Languages {
    val all: List<Language> = listOf(
        Language("fr", "Français", "Français"),
        Language("en", "English", "Anglais"),
        Language("pg", "Pidgin", "Pidgin camerounais"),
        Language("ff", "Fulfulde", "Peul"),
        Language("du", "Duálá", "Douala"),
        Language("ew", "Ewondo", "Ewondo"),
        Language("ar", "العربية", "Arabe"),
        Language("ha", "Hausa", "Haoussa"),
        Language("es", "Español", "Espagnol"),
        Language("pt", "Português", "Portugais"),
    )
    const val DEFAULT = "fr"
    fun label(id: String): String = all.firstOrNull { it.id == id }?.native ?: id.uppercase()
}

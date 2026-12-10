package com.trigenys.live.feature.channels

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.trigenys.live.data.catalogue.CatalogueRepository
import com.trigenys.live.data.catalogue.Channel
import com.trigenys.live.data.catalogue.Genre
import com.trigenys.live.data.catalogue.Languages
import com.trigenys.live.data.prefs.PreferencesRepository
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.onStart
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.text.Normalizer

data class ChannelsUiState(
    val loading: Boolean = true,
    /** Le catalogue n'a pas pu être lu : la liste vide ne veut pas dire « aucune chaîne ». */
    val error: Boolean = false,
    val query: String = "",
    val genre: Genre? = null,
    /** Nombre total de chaînes actives, sans filtre. */
    val total: Int = 0,
    val channels: List<Channel> = emptyList(),
    val favorites: Set<String> = emptySet(),
)

class ChannelsViewModel(
    catalogueRepository: CatalogueRepository,
    private val preferences: PreferencesRepository,
) : ViewModel() {

    private val query = MutableStateFlow("")
    private val genre = MutableStateFlow<Genre?>(null)

    /** Chaînes actives et indicateur d'erreur ; `null` tant que le catalogue charge. */
    private val all = flow { emit(runCatching { catalogueRepository.load().activeChannels }) }
        .map<Result<List<Channel>>, Result<List<Channel>>?> { it }
        .onStart { emit(null) }

    val state: StateFlow<ChannelsUiState> = combine(
        all,
        preferences.preferences.map { it.favorites }.onStart { emit(emptySet()) },
        query,
        genre,
    ) { channels, favorites, q, g ->
        val list = channels?.getOrNull().orEmpty()
        ChannelsUiState(
            loading = channels == null,
            error = channels?.isFailure == true,
            query = q,
            genre = g,
            total = list.size,
            channels = filter(list, q, g),
            favorites = favorites,
        )
    }.stateIn(viewModelScope, SharingStarted.Eagerly, ChannelsUiState())

    fun setQuery(value: String) {
        query.value = value
    }

    /** Un seul genre à la fois ; toucher le genre actif revient à « Tout ». */
    fun selectGenre(value: Genre?) {
        genre.value = if (value == genre.value) null else value
    }

    fun toggleFavorite(id: String) {
        viewModelScope.launch { preferences.toggleFavorite(id) }
    }

    companion object {
        /** Recherche tolérante : sans casse ni accents, sur le nom, les genres et les langues. */
        fun filter(channels: List<Channel>, query: String, genre: Genre?): List<Channel> {
            val q = normalize(query.trim())
            return channels
                .filter { genre == null || genre.id in it.genres }
                .filter { ch ->
                    q.isEmpty() || sequenceOf(ch.name)
                        .plus(ch.genres.mapNotNull { Genre.fromId(it)?.label })
                        .plus(ch.languages.map { Languages.label(it) })
                        .any { normalize(it).contains(q) }
                }
                .sortedBy { normalize(it.name) }
        }

        internal fun normalize(value: String): String =
            Normalizer.normalize(value, Normalizer.Form.NFD).replace(Regex("\\p{Mn}+"), "").lowercase()

        fun factory(catalogueRepository: CatalogueRepository, preferences: PreferencesRepository): ViewModelProvider.Factory =
            viewModelFactory { initializer { ChannelsViewModel(catalogueRepository, preferences) } }
    }
}

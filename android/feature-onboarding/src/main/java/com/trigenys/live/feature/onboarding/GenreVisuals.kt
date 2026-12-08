package com.trigenys.live.feature.onboarding

import androidx.annotation.DrawableRes
import androidx.compose.ui.graphics.vector.ImageVector
import com.trigenys.live.coreui.icons.LiveIcons
import com.trigenys.live.data.catalogue.Genre

/** Photos embarquées dans l'APK (WebP ≤ 25 Ko, crédits dans IMAGES-CREDITS.md). */
@DrawableRes
internal fun genreImage(genre: Genre): Int = when (genre) {
    Genre.SPORT -> R.drawable.genre_sport
    Genre.INFO -> R.drawable.genre_info
    Genre.FILMS -> R.drawable.genre_films
    Genre.SERIES -> R.drawable.genre_series
    Genre.MUSIQUE -> R.drawable.genre_musique
    Genre.ENFANTS -> R.drawable.genre_enfants
    Genre.DOCS -> R.drawable.genre_docs
    Genre.RELIGION -> R.drawable.genre_religion
    Genre.GENERALISTE -> R.drawable.genre_generaliste
    Genre.DIVERTISSEMENT -> R.drawable.genre_divertissement
    Genre.ANIMES -> R.drawable.genre_animes
}

/** Religion : un livre ouvert, symbole neutre, aucune confession mise en avant. */
internal fun genreIcon(genre: Genre): ImageVector = when (genre) {
    Genre.SPORT -> LiveIcons.Trophy
    Genre.INFO -> LiveIcons.Newspaper
    Genre.FILMS -> LiveIcons.Film
    Genre.SERIES -> LiveIcons.Tv
    Genre.MUSIQUE -> LiveIcons.Music
    Genre.ENFANTS -> LiveIcons.Smile
    Genre.DOCS -> LiveIcons.Globe
    Genre.RELIGION -> LiveIcons.BookOpen
    Genre.GENERALISTE -> LiveIcons.RadioTower
    Genre.DIVERTISSEMENT -> LiveIcons.Sparkles
    Genre.ANIMES -> LiveIcons.Zap
}

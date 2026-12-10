// Réglages de la landing : un seul endroit à modifier avant la mise en ligne.
export const APK_URL = "https://github.com/Trigenys/trigenys-live/releases/latest";
export const REPO_URL = "https://github.com/Trigenys/trigenys-live";
export const CREDITS_URL =
  "https://github.com/Trigenys/trigenys-live/blob/main/android/feature-onboarding/IMAGES-CREDITS.md";

export interface Genre {
  slug: string;
  name: string;
  line: string;
}

// Même ordre que l'onboarding de l'application (Genre.kt).
export const GENRES: Genre[] = [
  { slug: "sport", name: "Sport", line: "Le direct, jusqu'au coup de sifflet final." },
  { slug: "info", name: "Info", line: "Le monde, à l'heure." },
  { slug: "films", name: "Films", line: "Un film, tout de suite." },
  { slug: "series", name: "Séries", line: "L'épisode d'après." },
  { slug: "musique", name: "Musique", line: "Le son avant l'image." },
  { slug: "enfants", name: "Enfants", line: "Des dessins animés, toute la journée." },
  { slug: "docs", name: "Docs", line: "Comprendre le monde, sans se presser." },
  { slug: "religion", name: "Religion", line: "Offices et prières, en direct." },
  { slug: "generaliste", name: "Généraliste", line: "Un peu de tout, toute la journée." },
  { slug: "divertissement", name: "Divertissement", line: "Jeux, humour, talk-shows." },
  { slug: "animes", name: "Animés", line: "Shōnen, séries, classiques." },
];

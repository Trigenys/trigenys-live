export type MediaKind = "tv" | "films" | "animes";

export interface PrismeChannel {
  id: string;
  name: string;
  mono: string;
  color: string;
  accent: string;
  country: string;
  languages: string[];
  genres: string[];
  kind: MediaKind;
  poster: string;
  logo?: string;
  streamUrl: string;
  streamSource: string;
  /** Autres URL de la même chaîne (même nom, même pays), essayées si le flux principal échoue. */
  altStreams?: string[];
  packId?: string;
  tvgId?: string;
  logoChecked?: boolean;
  nowPlaying: string;
  next: string;
  quality: string;
  epgProgress: number; // 0..100
  year?: string;
  duration?: string;
}

export const LANG_LABELS: Record<string, string> = {
  fr: "Français",
  en: "English",
  pg: "Pidgin",
  du: "Duala",
};

// Aucune chaîne fictive : le catalogue est alimenté par vos sources M3U / iptv-org.
export const PRISME_CATALOGUE: PrismeChannel[] = [];

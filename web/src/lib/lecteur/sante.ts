// Santé technique des flux : quel verdict retenir, combien de temps, et quand masquer une chaîne.
// Ne dit rien des droits de diffusion.

export type StreamHealth = "ok" | "dead" | "geo" | "auth" | "incompatible" | "transient" | "unknown";

/** `n` : échecs passagers consécutifs. Absent des entrées enregistrées par les versions précédentes. */
export interface EntreeSante { s: StreamHealth; at: number; n?: number }

const HEURE = 3600e3;
const JOUR = 24 * HEURE;
const DUREE_VALIDITE: Record<StreamHealth, number> = {
  ok: JOUR, dead: JOUR, geo: JOUR, auth: JOUR, incompatible: 7 * JOUR, transient: HEURE, unknown: 0,
};
/** Un premier échec passager est revérifié vite : seul un second échec masque la chaîne. */
export const DELAI_CONFIRMATION_MS = 60e3;
const ECHECS_POUR_MASQUER = 2;
/** Au-delà, un verdict jamais revérifié ne masque plus rien. */
const MASQUAGE_MAX_MS = 7 * JOUR;
/** Sans succès récent, un échec passager peut venir de la connexion de l'utilisateur : il ne compte pas. */
const RESEAU_PROUVE_MS = 10 * 60e3;

/** L'utilisateur ne peut pas lire ce flux. Passager et inconnu (CORS sans proxy) n'en font pas partie. */
export const estInjouable = (s: StreamHealth) => s === "dead" || s === "geo" || s === "auth" || s === "incompatible";

export function estPerime(e: EntreeSante | undefined, maintenant: number): boolean {
  if (!e) return true;
  const duree = e.s === "transient" && (e.n ?? 1) < ECHECS_POUR_MASQUER ? DELAI_CONFIRMATION_MS : DUREE_VALIDITE[e.s];
  return maintenant - e.at >= duree;
}

export const reseauProuve = (dernierSucces: number, maintenant: number) => maintenant - dernierSucces < RESEAU_PROUVE_MS;

/** Plus de la moitié d'un lot en panne passagère : c'est sans doute la connexion de l'utilisateur, pas les chaînes. */
export const reseauSuspect = (verdicts: readonly StreamHealth[]) =>
  verdicts.length > 1 && verdicts.filter((v) => v === "transient").length * 2 > verdicts.length;

/** Entrée à enregistrer après un verdict. `poids` : 2 pour un échec du lecteur, qui a déjà fait ses propres essais. */
export function entreeSuivante(
  avant: EntreeSante | undefined, s: StreamHealth, maintenant: number, reseauOk: boolean, poids = 1,
): EntreeSante | undefined {
  if (s === "unknown") return avant;
  if (s !== "transient") return { s, at: maintenant };
  if (!reseauOk) return avant;
  // Une panne passagère n'efface pas un verdict définitif encore valable.
  if (avant && estInjouable(avant.s) && !estPerime(avant, maintenant)) return avant;
  return { s, at: maintenant, n: (avant?.s === "transient" ? avant.n ?? 1 : 0) + poids };
}

export function fluxIndisponible(e: EntreeSante | undefined, maintenant: number): boolean {
  if (!e || maintenant - e.at > MASQUAGE_MAX_MS) return false;
  return estInjouable(e.s) || (e.s === "transient" && (e.n ?? 1) >= ECHECS_POUR_MASQUER);
}

/** Une chaîne n'est indisponible que si tous ses flux le sont. */
export function chaineIndisponible(
  flux: string[], sante: ReadonlyMap<string, EntreeSante>, maintenant: number,
): boolean {
  return flux.length > 0 && flux.every((u) => fluxIndisponible(sante.get(u), maintenant));
}

/** Flux jouables d'abord, sans changer l'ordre à l'intérieur de chaque groupe ; aucun n'est retiré. */
export function ordonnerFlux(flux: string[], sante: ReadonlyMap<string, EntreeSante>, maintenant: number): string[] {
  const mauvais = (u: string) => fluxIndisponible(sante.get(u), maintenant);
  return [...flux.filter((u) => !mauvais(u)), ...flux.filter(mauvais)];
}

export function verdictHttp(status: number): StreamHealth {
  if (status === 401) return "auth";
  if (status === 403 || status === 451) return "geo";
  if (status === 404 || status === 410) return "dead";
  if (status >= 200 && status < 300) return "ok";
  if (status === 0 || status === 408 || status === 429 || status >= 500) return "transient";
  return "dead";
}

/** Verdict d'une erreur fatale hls.js survenue avant la première image. */
export function verdictErreur(details: string, status = 0): StreamHealth {
  if (/^manifest(Parsing|IncompatibleCodecs)Error$/.test(details)) return "incompatible";
  // Un segment ou une playlist fille en 404 peut n'être qu'expiré : seul le manifeste prouve la disparition.
  const v = verdictHttp(status);
  if (v === "ok") return "transient";
  return v === "dead" && details !== "manifestLoadError" ? "transient" : v;
}

/** Prochaine ressource à contrôler dans un manifeste : première variante, ou dernier segment (le premier expire). */
export function ressourceSuivante(manifeste: string): { type: "playlist" | "segment"; uri: string } | null {
  const lignes = manifeste.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const uris = lignes.filter((l) => !l.startsWith("#"));
  if (uris.length === 0) return null;
  return lignes.some((l) => l.startsWith("#EXT-X-STREAM-INF"))
    ? { type: "playlist", uri: uris[0] }
    : { type: "segment", uri: uris[uris.length - 1] };
}

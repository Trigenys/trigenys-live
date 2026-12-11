// Mémoire réseau v6 persistée ; jumeau de V6Memory.kt (même format, même règle de session).
import type { Memoire } from "./coeur.ts";

/** Format texte : `cible;poids:durée,poids:durée`. Une entrée illisible est ignorée (null). */
export function encodeMemoire(m: Memoire): string {
  return `${m.target};` + m.gaps.map(([p, d]) => `${p}:${d}`).join(",");
}

const nombre = (s: string): number => {
  const x = s.trim() === "" ? NaN : Number(s);
  if (!Number.isFinite(x) || x < 0) throw new Error("illisible");
  return x;
};

export function decodeMemoire(s: string | null | undefined): Memoire | null {
  try {
    const i = s!.indexOf(";");
    if (i < 0) return null;
    const gaps = s!.slice(i + 1).split(",").filter((g) => g !== "").map((g) => {
      const parts = g.split(":");
      if (parts.length !== 2) throw new Error("illisible");
      return [nombre(parts[0]), nombre(parts[1])] as [number, number];
    });
    return { target: nombre(s!.slice(0, i)), gaps };
  } catch {
    return null;
  }
}

export interface MemoireDepart {
  memoire: Memoire | null;
  reprise: boolean; // même session réseau : les poids ne sont pas divisés par 2
}

/**
 * Session réseau de la page : la mémoire lue sur disque ouvre une session (poids divisés par 2 par le cœur) ;
 * les lecteurs suivants sur le même réseau reprennent la mémoire laissée par le précédent, sans division.
 */
export class SessionMemoire {
  private key: string | null = null;
  private depart: MemoireDepart = { memoire: null, reprise: false };

  open(networkKey: string, fromDisk: () => Memoire | null): MemoireDepart {
    if (networkKey !== this.key) {
      this.key = networkKey;
      this.depart = { memoire: fromDisk(), reprise: false };
    }
    return this.depart;
  }

  /** Fin d'un lecteur : garde sa mémoire si le réseau n'a pas changé depuis son ouverture ; vrai s'il faut l'enregistrer. */
  close(openedKey: string, currentKey: string, out: Memoire): boolean {
    if (openedKey !== currentKey) return false; // appris sur deux réseaux : ne pas polluer l'un ou l'autre
    this.key = currentKey;
    this.depart = { memoire: out, reprise: true };
    return true;
  }
}

/** Clé du réseau : type de connexion (navigator.connection.type) s'il est exposé, sinon "web". */
export function cleReseau(nav: { connection?: { type?: string } } | undefined = globalThis.navigator as never): string {
  return nav?.connection?.type || "web";
}

const PREFIXE = "trigenys.v6.mem.";

/** localStorage peut être absent ou refuser (navigation privée, quota) : on joue alors sans mémoire. */
export const stockageMemoire = {
  load(key: string): string | null {
    try {
      return globalThis.localStorage?.getItem(PREFIXE + key) ?? null;
    } catch {
      return null;
    }
  },
  save(key: string, value: string): void {
    try {
      globalThis.localStorage?.setItem(PREFIXE + key, value);
    } catch {
      // quota ou stockage interdit : la mémoire n'est simplement pas gardée
    }
  },
};

// Débit d'un segment (règle 3) : octets de la seconde moitié / durée de la seconde moitié ; jumeau de
// ThroughputMeter.kt. Un transfert par instance (le chargeur en crée une par segment).

/** Sous cette durée (s), la seconde moitié n'est pas mesurable : repli sur tout le transfert. */
export const HALF_MIN_S = 0.05;

export class MesureTransfert {
  private readonly times: number[] = [];
  private readonly cumulative: number[] = [];
  private readonly start: number;
  private end: number;

  constructor(startS: number) {
    this.start = startS;
    this.end = startS;
  }

  onBytes(nowS: number, bytes: number): void {
    this.times.push(nowS);
    this.cumulative.push((this.cumulative.at(-1) ?? 0) + bytes);
    this.end = nowS;
  }

  onEnd(nowS: number): void {
    this.end = Math.max(this.end, nowS);
  }

  /** Débit (kbit/s), null si aucun octet. */
  kbps(): number | null {
    const total = this.cumulative.at(-1) ?? 0;
    if (total <= 0) return null;
    const i = this.cumulative.findIndex((c) => c * 2 >= total); // premier point à mi-octets
    const dtHalf = this.end - this.times[i];
    if (dtHalf > HALF_MIN_S) return ((total - this.cumulative[i]) * 8) / 1000 / dtHalf;
    const dtAll = this.end - this.start;
    return dtAll > 0 ? (total * 8) / 1000 / dtAll : null;
  }
}

/** Repli sans flux (stats hls.js, en ms) : octets / (fin − premier octet). */
export function debitRepli(loaded: number, firstMs: number, endMs: number): number | null {
  const s = (endMs - firstMs) / 1000;
  return loaded > 0 && s > 0 ? (loaded * 8) / 1000 / s : null;
}

/**
 * Cœur de l'algorithme de lecture v6 (« direct élastique »), sans dépendance à un lecteur, une horloge,
 * le réseau ni un stockage : tout est passé en argument. Jumeau de `android/elastique` ; référence :
 * `rd/simulateur_v6.py` (cf. docs/algorithme/ALGORITHME_V6.md). Conformité : rd/conformite/vecteurs_v6.json.
 */

export const SEG = 4; // durée d'un segment HLS (s)
export const LADDER_PAR_DEFAUT: readonly number[] = [145, 365, 730, 1100, 2000, 3000];

const FLOOR = 12; // retard cible minimal (s)
const MAX_LATENCY = 60; // retard cible maximal (s)
const A_RISK = 30; // poids de la variabilité du débit dans le retard voulu
const CALM = 90; // s de calme avant de redescendre la cible
const TAU = 300; // s : constante de temps du poids des coupures
const RAMP = 0.02; // variation maximale de la vitesse (par s)
const UP_GAP = 8; // s minimum entre deux montées de qualité
const DOWN_MARGIN = 0.3;
const K_SPEED = 0.01;
const DEAD = 0.02;
const GENTLE_SLOW = 0.96;
const GENTLE_FAST = 1.04;
const EMERGENCY = 0.92;
const REPLACE_MARGIN = 1.5; // un segment n'est remplaçable qu'à 1,5 segment au moins de la tête de lecture

export interface Segment {
  start: number; // position (s) du début du segment
  r: number; // débit (kbit/s) de sa qualité
}

/** Mémoire d'une session sur un réseau (rejouée avec poids divisés par 2, sauf reprise) : cible et coupures pondérées [poids, durée]. */
export interface Memoire {
  target: number;
  gaps: [number, number][];
}

const clip = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

export class ElastiqueV6 {
  private readonly samples: number[] = []; // seuls les 8 derniers servent (risque)
  private fast: number | null = null;
  private slow: number | null = null;
  private stallTimes: number[] = [];
  private lastStall = -1e9;
  private calmSince = 0;
  private lastUp = -1e9;
  private rate = 1;
  private now = 0;
  private oldGaps: [number, number][];
  private newGaps: [number, number][] = []; // (instant, durée)
  /** Retard cible courant (s). */
  target: number;
  /** Qualité du dernier choix (kbit/s), null avant le premier. */
  cur: number | null = null;

  private ladder: readonly number[];
  private readonly minGain: number;

  // pas de « parameter properties » : Node les refuse en mode « strip-only »
  constructor(ladder: readonly number[] = LADDER_PAR_DEFAUT, memoire: Memoire | null = null, minGain = 1, reprise = false) {
    this.ladder = ladder;
    this.minGain = minGain;
    this.oldGaps = (memoire?.gaps ?? []).map(([w, g]): [number, number] => [reprise ? w : w / 2, g]).filter(([w]) => w > 0.05);
    this.target = Math.max(FLOOR, Math.min(MAX_LATENCY, memoire?.target ?? FLOOR));
  }

  startLatency(): number {
    return this.target;
  }

  observe(kbps: number): void {
    this.samples.push(kbps);
    if (this.samples.length > 8) this.samples.shift();
    this.fast = this.fast === null ? kbps : 0.5 * kbps + 0.5 * this.fast;
    this.slow = this.slow === null ? kbps : 0.1 * kbps + 0.9 * this.slow;
  }

  onStall(t: number): void {
    this.stallTimes.push(t);
    this.lastStall = t;
  }

  /** Coupure réseau (débit sous le seuil pendant un transfert), durée connue à la reprise. */
  onOutage(now: number, seconds: number): void {
    this.now = now;
    this.newGaps.push([now, seconds]);
  }

  /** Forcer la qualité courante (hors choix). */
  setCur(r: number): void {
    this.cur = r;
  }

  /**
   * Change l'échelle de qualités sans toucher à l'état réseau (estimation, échantillons, coupures, cible, montée) ;
   * la qualité courante est ramenée au palier valide le plus proche.
   */
  setLadder(kbps: readonly number[]): void {
    const next = [...new Set(kbps)].sort((a, b) => a - b);
    if (next.length === 0) throw new Error('échelle vide');
    this.ladder = next;
    const c = this.cur;
    if (c !== null) this.cur = next.reduce((best, x) => (Math.abs(x - c) < Math.abs(best - c) ? x : best), next[0]);
  }

  /** Téléchargement abandonné : le débit observé alimente l'estimateur et on repasse au palier le plus bas. */
  onAbandon(speedKbps: number): void {
    this.observe(Math.max(speedKbps, 1));
    this.cur = this.ladder[0];
  }

  private risk(): number {
    const s = this.samples.slice(-8);
    if (s.length < 3) return 0.3;
    const m = mean(s);
    if (m <= 0) return 1;
    const sd = Math.sqrt(mean(s.map((x) => (x - m) ** 2)));
    return clip(sd / m, 0, 1);
  }

  estimate(): number | null {
    return this.fast === null || this.slow === null ? null : Math.min(this.fast, this.slow);
  }

  factor(buffer: number): number {
    return (0.5 + 0.45 * clip((buffer - SEG) / (4 * SEG), 0, 1)) * (1 - 0.25 * this.risk());
  }

  private weightedGaps(): [number, number][] {
    const w: [number, number][] = [...this.oldGaps];
    for (const [tg, g] of this.newGaps) w.push([Math.exp(-(this.now - tg) / TAU), g]);
    return w.filter(([a]) => a > 0.05);
  }

  private gapNeed(): number {
    const wg = this.weightedGaps();
    if (wg.length === 0) return 0;
    const total = wg.reduce((s, [a]) => s + a, 0);
    if (total < 1) return 1.5 * Math.max(...wg.map(([, g]) => g));
    const m = wg.reduce((s, [a, g]) => s + a * g, 0) / total;
    const variance = wg.reduce((s, [a, g]) => s + a * (g - m) ** 2, 0) / total;
    return m + 3 * Math.sqrt(variance);
  }

  private snap(x: number): number {
    return Math.max(FLOOR, Math.min(MAX_LATENCY, Math.ceil(x)));
  }

  /** Un segment vient d'être ajouté au tampon : met à jour le retard cible. */
  onSegmentAppended(t: number, _buffer: number, _latency: number): void {
    this.now = t;
    const recent = this.stallTimes.filter((x) => t - x < 180).length;
    const need = this.gapNeed() + 2 * SEG + 1;
    const wanted = this.snap(Math.max(need, FLOOR + A_RISK * this.risk() + 15 * recent));
    if (wanted > this.target) {
      this.target = wanted;
      this.calmSince = t;
    } else if (wanted < this.target && t - this.lastStall > CALM && t - this.calmSince > CALM) {
      this.target = Math.max(wanted, this.target - 1);
    }
  }

  private targetRate(buffer: number): number {
    const est = this.estimate();
    if (est === null) return this.ladder[0];
    return this.highestUnder(this.factor(buffer) * est);
  }

  private highestUnder(limit: number): number {
    let r = this.ladder[0];
    for (const x of this.ladder) if (x <= limit) r = x;
    return r;
  }

  chooseBitrate(t: number, buffer: number, latency: number): number {
    this.now = t;
    const est = this.estimate();
    if (est === null) return this.ladder[0];
    const f = this.factor(buffer);
    let r = this.highestUnder(f * est);
    const cur = this.cur;
    if (cur !== null) {
      if (r > cur) {
        const need = Math.min(10, 0.75 * Math.max(0, latency - SEG));
        if (buffer >= need && t - this.lastUp >= UP_GAP) {
          r = this.ladder[this.ladder.indexOf(cur) + 1];
          this.lastUp = t;
        } else {
          r = cur;
        }
      } else if (r < cur && buffer >= 2 * SEG && cur <= (f + DOWN_MARGIN) * est) {
        r = cur;
      }
    }
    this.cur = r;
    return r;
  }

  /** Vrai si le téléchargement en cours ne finira pas avant que le tampon soit vide. */
  shouldAbandon(buffer: number, remainingSeconds: number): boolean {
    return remainingSeconds > buffer;
  }

  /** Segment du tampon à remplacer pendant une pause du direct (du plus proche au plus lointain), ou null. */
  pickReplacement(_t: number, play: number, segs: readonly Segment[], buffer: number): { seg: Segment; rate: number } | null {
    const est = this.estimate();
    if (est === null) return null;
    const b = this.targetRate(buffer);
    for (const seg of segs) {
      const ahead = seg.start - play;
      if (ahead < REPLACE_MARGIN * SEG || this.ladder.indexOf(b) - this.ladder.indexOf(seg.r) < this.minGain) continue;
      if ((b * SEG) / Math.max(0.7 * est, 1) < ahead - SEG) return { seg, rate: b };
    }
    return null;
  }

  /** Vitesse de lecture (rampe de 0,02/s) ; à appeler à chaque pas dt. */
  playbackRate(buffer: number, latency: number, dt: number): number {
    let want: number;
    if (buffer < 1.5 * SEG) {
      want = EMERGENCY;
    } else {
      const err = latency - this.target;
      if (Math.abs(err) <= Math.max(1, DEAD * this.target)) want = 1;
      else if (err < 0) want = Math.max(GENTLE_SLOW, 1 + K_SPEED * err);
      else want = Math.min(GENTLE_FAST, 1 + K_SPEED * err);
    }
    const step = RAMP * dt;
    this.rate += Math.max(-step, Math.min(step, want - this.rate));
    return this.rate;
  }

  memoryOut(): Memoire {
    return { target: this.target, gaps: this.weightedGaps().slice(-30) };
  }
}

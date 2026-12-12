// Colle entre le cœur v6 (pur) et un lecteur : jumeau de V6Engine.kt. Tient le cœur, convertit les horloges,
// applique le plafond d'économie de données comme palier maximal de l'échelle. Aucun type hls.js ici.
import { ElastiqueV6, type Memoire } from "./coeur.ts";

export interface DebugV6 {
  tierKbps: number | null;
  estimateKbps: number | null;
  targetS: number;
  speed: number;
  latencyS: number;
  bufferS: number;
}

export class MoteurV6 {
  private tracks: number[] = [];
  private capKbps: number | null = null;
  private core: ElastiqueV6 | null = null;
  private readonly t0: number;
  private lastSpeedAt: number | null = null;
  private speed = 1;
  private lastDebugAt = -1e9;
  private latencyS = 0;
  private bufferS = 0;
  private readonly clockS: () => number;
  private readonly memory: Memoire | null;
  private readonly reprise: boolean;
  private readonly onDebug: (d: DebugV6) => void;

  constructor(clockS: () => number, memory: Memoire | null = null, reprise = false, onDebug: (d: DebugV6) => void = () => {}) {
    this.clockS = clockS;
    this.memory = memory;
    this.reprise = reprise; // même session réseau qu'un lecteur précédent : poids gardés
    this.onDebug = onDebug;
    this.t0 = clockS();
  }

  private t(): number {
    return this.clockS() - this.t0;
  }

  private ladder(): number[] {
    const sorted = [...new Set(this.tracks)].sort((a, b) => a - b);
    const cap = this.capKbps;
    const capped = cap === null ? sorted : sorted.filter((k) => k <= cap);
    return capped.length > 0 ? capped : sorted.slice(0, 1); // plafond sous le palier le plus bas : on garde le plus bas
  }

  /** Nouvelle lecture (changement de chaîne) : le réseau n'est pas oublié ; seuls le pas de vitesse et la vitesse repartent. */
  reset(): void {
    this.lastSpeedAt = null;
    this.speed = 1;
  }

  setTracks(kbps: readonly number[]): void {
    const next = [...kbps].sort((a, b) => a - b);
    const cur = [...this.tracks].sort((a, b) => a - b);
    if (next.length === cur.length && next.every((k, i) => k === cur[i])) return;
    this.tracks = [...kbps];
    this.rebuild();
  }

  setCap(kbps: number | null): void {
    if (kbps === this.capKbps) return;
    this.capKbps = kbps;
    this.rebuild();
  }

  /** Nouvelle échelle (pistes ou plafond) : le cœur garde tout son état réseau, seule l'échelle change. */
  private rebuild(): void {
    if (this.tracks.length === 0) return;
    this.core?.setLadder(this.ladder());
  }

  private c(): ElastiqueV6 | null {
    if (this.core === null && this.tracks.length > 0) this.core = new ElastiqueV6(this.ladder(), this.memory, 1, this.reprise);
    return this.core;
  }

  /** Mémoire à garder pour ce réseau ; null si le cœur n'a jamais tourné (rien appris). */
  memoryOut(): Memoire | null {
    return this.core?.memoryOut() ?? null;
  }

  /** Retard cible (s) que le lecteur doit viser. */
  targetLatencyS(): number {
    return this.c()?.target ?? this.memory?.target ?? new ElastiqueV6().target;
  }

  onLiveStats(latency: number, buffer: number): void {
    this.latencyS = latency;
    this.bufferS = buffer;
  }

  /** Palier (kbit/s) pour le prochain segment. */
  choose(bufferS: number): number | null {
    const c = this.c();
    if (c === null) return null;
    const r = c.chooseBitrate(this.t(), bufferS, this.latencyS);
    this.publish(true);
    return r;
  }

  onSegmentAppended(bufferS: number): void {
    this.c()?.onSegmentAppended(this.t(), bufferS, this.latencyS);
  }

  observe(kbps: number): void {
    this.c()?.observe(kbps);
  }

  onStall(): void {
    this.c()?.onStall(this.t());
  }

  onOutage(deadS: number): void {
    this.c()?.onOutage(this.t(), deadS);
  }

  /** Vitesse de lecture ; le pas est le temps écoulé depuis l'appel précédent (borné à 1 s). */
  playbackSpeed(latency: number, buffer: number): number {
    this.latencyS = latency;
    this.bufferS = buffer;
    const c = this.c();
    if (c === null) return 1;
    const now = this.t();
    const dt = Math.min(1, Math.max(0, now - (this.lastSpeedAt ?? now)));
    this.lastSpeedAt = now;
    this.speed = c.playbackRate(buffer, latency, dt);
    this.publish(false);
    return this.speed;
  }

  private publish(force: boolean): void {
    const now = this.t();
    if (!force && now - this.lastDebugAt < 0.5) return;
    this.lastDebugAt = now;
    const c = this.core;
    if (c === null) return;
    const e = c.estimate();
    this.onDebug({ tierKbps: c.cur, estimateKbps: e === null ? null : Math.trunc(e), targetS: c.target, speed: this.speed, latencyS: this.latencyS, bufferS: this.bufferS });
  }
}

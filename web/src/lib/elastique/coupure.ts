// Détection des coupures pendant un transfert ; jumeau de OutageDetector.kt (mêmes constantes, mêmes tests).
// Le temps mort est le temps réel sans débit suffisant :
// - trou entre deux arrivées (>= OUTAGE_GAP_MIN_S) : intervalle moins le temps actif, médiane des derniers
//   intervalles entre arrivées (indépendante de la taille d'une rafale de rattrapage) ;
// - filet continu : tout intervalle dont le débit instantané, ou celui de la dernière fenêtre, est sous le seuil.
// On ne remonte jamais avant la dernière arrivée ; le cumul est signalé quand le débit repart ou en fin de transfert.

/** Débit sous lequel un transfert est considéré à l'arrêt (kbit/s). À recalibrer avec les traces netlogger. */
export const OUTAGE_THRESHOLD_KBPS = 50;
/** Fenêtre glissante d'observation d'une panne (s). À recalibrer avec les traces netlogger. */
export const OUTAGE_WINDOW_S = 1;
/** Temps sans débit en deçà duquel un trou n'est pas compté (s). À recalibrer avec les traces netlogger. */
export const OUTAGE_GAP_MIN_S = 0.2;

const SPAN_MIN_S = 0.1; // sous cette durée, le débit de la fenêtre n'est pas mesurable
const STEPS_KEPT = 10; // intervalles entre arrivées retenus pour la médiane du temps actif

const kbps = (bytes: number, s: number) => (bytes * 8) / 1000 / s;

function median(xs: readonly number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export class DetecteurCoupure {
  private window: Array<[number, number]> = []; // (instant d'arrivée, octets)
  private steps: number[] = [];
  private epoch = 0; // instant où le débit a repris après un trou : la fenêtre ne remonte pas avant
  private last: number | null = null;
  private dead = 0;
  private rateAtLast: number | null = null;
  private readonly onOutage: (nowS: number, deadS: number) => void;

  constructor(onOutage: (nowS: number, deadS: number) => void) {
    this.onOutage = onOutage;
  }

  onTransferStart(nowS: number): void {
    this.window = [];
    this.steps = [];
    this.epoch = nowS;
    this.last = nowS;
    this.dead = 0;
    this.rateAtLast = null;
  }

  private windowRate(now: number): number | null {
    const from = Math.max(now - OUTAGE_WINDOW_S, this.epoch);
    const span = now - from;
    if (span < SPAN_MIN_S) return null;
    return kbps(this.window.reduce((a, [t, b]) => (t > from ? a + b : a), 0), span);
  }

  onBytes(nowS: number, bytes: number): void {
    const prev = this.last;
    if (prev === null) return;
    const dt = nowS - prev;
    const before = this.rateAtLast;
    if (dt <= 0) { // arrivées simultanées : pas d'intervalle à juger
      this.window.push([nowS, bytes]);
      this.rateAtLast = this.windowRate(nowS);
      return;
    }
    const inst = kbps(bytes, dt);
    let wholeDead = false;
    if (dt >= OUTAGE_GAP_MIN_S) {
      if (before !== null && before >= OUTAGE_THRESHOLD_KBPS && this.steps.length > 0) {
        const active = Math.min(dt, median(this.steps));
        if (dt - active >= OUTAGE_GAP_MIN_S) {
          this.dead += dt - active;
          this.epoch = nowS - active;
        }
      } else if (inst < OUTAGE_THRESHOLD_KBPS) {
        this.dead += dt;
        wholeDead = true;
      }
    }
    this.steps.push(dt);
    if (this.steps.length > STEPS_KEPT) this.steps.shift();
    this.window.push([nowS, bytes]);
    const floor = Math.max(nowS - OUTAGE_WINDOW_S, this.epoch);
    while (this.window.length > 0 && this.window[0][0] <= floor) this.window.shift();
    const now = this.windowRate(nowS);
    if (dt < OUTAGE_GAP_MIN_S && (inst < OUTAGE_THRESHOLD_KBPS || (now !== null && now < OUTAGE_THRESHOLD_KBPS))) {
      this.dead += dt;
      wholeDead = true;
    }
    this.rateAtLast = now;
    this.last = nowS;
    if (this.dead > 0 && !wholeDead && now !== null && now >= OUTAGE_THRESHOLD_KBPS) {
      this.onOutage(nowS, this.dead);
      this.dead = 0;
    }
  }

  /** Fin de transfert : un silence d'au moins OUTAGE_GAP_MIN_S avant la fermeture compte ; la panne en cours est signalée. */
  onTransferEnd(nowS: number): void {
    const prev = this.last;
    if (prev === null) return;
    if (nowS - prev >= OUTAGE_GAP_MIN_S) this.dead += nowS - prev;
    if (this.dead > 0) this.onOutage(nowS, this.dead);
    this.last = null;
    this.dead = 0;
    this.window = [];
  }
}

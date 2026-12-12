// Adaptateur hls.js du cœur v6, derrière l'interrupteur default | v6 (default par défaut, ?algo=v6 pour tester).
// Aucun import de hls.js : la classe Hls est passée en argument et seuls les membres utilisés sont typés ici,
// pour que le module reste testable sous Node et indépendant de la version exacte.
import { MoteurV6, type DebugV6 } from "./moteurv6.ts";
import { DetecteurCoupure } from "./coupure.ts";
import { MesureTransfert, debitRepli } from "./debit.ts";
import { SessionMemoire, cleReseau, decodeMemoire, encodeMemoire, stockageMemoire } from "./memoire.ts";

export type Algo = "default" | "v6";

/** Interrupteur : v6 seulement si l'URL le demande (`?algo=v6`). */
export function algoDepuisUrl(search: string): Algo {
  return new URLSearchParams(search).get("algo") === "v6" ? "v6" : "default";
}

/** Retard maximal toléré par hls.js avant de resynchroniser (s) : au-delà du retard cible maximal du cœur (60 s). À recalibrer avec les traces netlogger. */
export const HLS_MAX_LATENCY_S = 90;
/** Pas de la boucle de vitesse et de retard cible (ms). À recalibrer avec les traces netlogger. */
export const SPEED_TICK_MS = 250;
/** Écart de retard cible (s) en deçà duquel hls.js n'est pas mis à jour. À recalibrer avec les traces netlogger. */
export const TARGET_EPSILON_S = 0.5;
/** Plafond en mode économie (kbit/s), comme DataSaverMode.MAX_SAVING côté Android. À recalibrer avec les traces netlogger. */
export const PLAFOND_ECO_KBPS = 365;

// --- Types structurels minimaux (hls.js 1.x) ---
interface Timing { start: number; first: number; end: number }
interface Stats { aborted: boolean; loaded: number; retry: number; total: number; chunkCount: number; bwEstimate: number; loading: Timing; parsing: { start: number; end: number }; buffering: Timing }
interface Ctx { url: string; responseType: string; rangeStart?: number; rangeEnd?: number; frag?: { type?: string; sn?: number | string } }
interface LoadConf { timeout: number; loadPolicy?: { maxLoadTimeMs?: number } }
interface Callbacks {
  onSuccess(r: { url: string; data: ArrayBuffer }, s: Stats, c: Ctx, n: unknown): void;
  onError(e: { code: number; text: string }, c: Ctx, n: unknown, s: Stats): void;
  onTimeout(s: Stats, c: Ctx, n: unknown): void;
  onAbort?(s: Stats, c: Ctx, n: unknown): void;
}
interface Level { bitrate: number; width?: number; height?: number }
export interface HlsLike {
  levels: Level[];
  latency: number;
  targetLatency: number | null;
  on(event: string, cb: (e: string, data: any) => void): void;
}
export interface HlsClass { Events: Record<string, string>; ErrorDetails: Record<string, string> }

const clockS = () => performance.now() / 1000;
const session = new SessionMemoire(); // une session réseau par page

/** Tampon devant la tête de lecture (s). */
export function bufferAhead(v: { currentTime: number; buffered: { length: number; start(i: number): number; end(i: number): number } }): number {
  for (let i = 0; i < v.buffered.length; i++) {
    if (v.buffered.start(i) <= v.currentTime + 0.1 && v.currentTime <= v.buffered.end(i)) return v.buffered.end(i) - v.currentTime;
  }
  return 0;
}

/** Indice du niveau hls.js dont le débit (arrondi en kbit/s) est le palier choisi ; -1 si aucun. */
export function niveauPour(levels: readonly Level[], kbps: number): number {
  return levels.findIndex((l) => Math.round(l.bitrate / 1000) === kbps);
}

/**
 * Plafond taille du lecteur (kbit/s), même règle que CapLevelController.getMaxLevelByMediaSize de hls.js :
 * premier niveau (débits croissants) dont largeur ou hauteur ≥ max(largeur, hauteur) affichée × devicePixelRatio,
 * le plus haut débit parmi les niveaux de même taille. null = pas de plafond (lecteur invisible, < 2 niveaux,
 * ou écran plus grand que tous les niveaux).
 */
export function plafondTaille(levels: readonly Level[], widthPx: number, heightPx: number, dpr: number): number | null {
  if (levels.length < 2 || widthPx <= 0 || heightPx <= 0) return null;
  const side = Math.max(widthPx, heightPx) * dpr;
  for (let i = 0; i < levels.length - 1; i++) {
    const l = levels[i], n = levels[i + 1];
    if (((l.width ?? 0) >= side || (l.height ?? 0) >= side) && (l.width !== n.width || l.height !== n.height)) {
      return Math.round(l.bitrate / 1000);
    }
  }
  return null;
}

/** Plus petit des plafonds connus ; null si aucun. */
export function plafondMin(...caps: (number | null)[]): number | null {
  const known = caps.filter((c): c is number => c !== null);
  return known.length ? Math.min(...known) : null;
}

export interface Ecart { flux: number; repli: number }

interface Hooks {
  onSegment(kbps: number, ecart: Ecart | null): void;
  onOutage(deadS: number): void;
}

/** Chargeur de segments en `fetch` lu en flux : chaque morceau date ses octets (débit seconde moitié, coupures). */
function fabriqueChargeur(hooks: Hooks) {
  return class ChargeurFlux {
    context: Ctx | null = null;
    stats: Stats = {
      aborted: false, loaded: 0, retry: 0, total: 0, chunkCount: 0, bwEstimate: 0,
      loading: { start: 0, first: 0, end: 0 }, parsing: { start: 0, end: 0 }, buffering: { start: 0, first: 0, end: 0 },
    };
    private ctl: AbortController | null = null;
    private timer: ReturnType<typeof setTimeout> | undefined;
    private callbacks: Callbacks | null = null;

    constructor(_config: unknown) {}

    load(context: Ctx, config: LoadConf, callbacks: Callbacks): void {
      this.context = context;
      this.callbacks = callbacks;
      const stats = this.stats;
      stats.loading.start = performance.now();
      const ctl = new AbortController();
      this.ctl = ctl;
      const timeout = config.loadPolicy?.maxLoadTimeMs ?? config.timeout;
      if (timeout > 0 && Number.isFinite(timeout)) {
        this.timer = setTimeout(() => { ctl.abort(); callbacks.onTimeout(stats, context, null); }, timeout);
      }
      const headers = new Headers();
      if (context.rangeEnd) headers.set("Range", `bytes=${context.rangeStart ?? 0}-${context.rangeEnd - 1}`);
      const video = context.frag?.type === "main" && context.frag.sn !== "initSegment"; // le segment d'init fausserait le débit
      const mesure = new MesureTransfert(clockS());
      const coupures = new DetecteurCoupure((_n, dead) => hooks.onOutage(dead));
      if (video) coupures.onTransferStart(clockS());
      fetch(context.url, { signal: ctl.signal, headers })
        .then(async (res) => {
          if (!res.ok || !res.body) {
            clearTimeout(this.timer);
            callbacks.onError({ code: res.status, text: res.statusText }, context, res, stats);
            return;
          }
          const reader = res.body.getReader();
          const chunks: Uint8Array[] = [];
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            const t = clockS();
            if (stats.loading.first === 0) stats.loading.first = performance.now();
            chunks.push(value);
            stats.loaded += value.byteLength;
            stats.chunkCount++;
            mesure.onBytes(t, value.byteLength);
            if (video) coupures.onBytes(t, value.byteLength);
          }
          clearTimeout(this.timer);
          const t = clockS();
          stats.loading.end = performance.now();
          stats.total = stats.loaded;
          mesure.onEnd(t);
          if (video) coupures.onTransferEnd(t);
          const data = new Uint8Array(stats.loaded);
          let o = 0;
          for (const c of chunks) { data.set(c, o); o += c.byteLength; }
          const flux = mesure.kbps();
          if (video && flux !== null) {
            const repli = debitRepli(stats.loaded, stats.loading.first, stats.loading.end);
            hooks.onSegment(flux, repli === null ? null : { flux, repli });
          }
          callbacks.onSuccess({ url: res.url || context.url, data: data.buffer }, stats, context, res);
        })
        .catch((e: unknown) => {
          clearTimeout(this.timer);
          if (ctl.signal.aborted) return; // abandon ou délai : déjà signalé
          callbacks.onError({ code: 0, text: e instanceof Error ? e.message : String(e) }, context, null, stats);
        });
    }

    abort(): void {
      clearTimeout(this.timer);
      if (this.ctl && !this.ctl.signal.aborted) {
        this.ctl.abort();
        this.stats.aborted = true;
        if (this.context) this.callbacks?.onAbort?.(this.stats, this.context, null);
      }
    }

    destroy(): void {
      this.callbacks = null; // pas de rappel après destruction
      this.abort();
    }
  };
}

/** Contrôleur ABR : le palier vient du cœur, à chaque segment. */
function fabriqueAbr(engine: MoteurV6, video: () => HTMLMediaElement | null) {
  return class AbrV6 {
    private readonly hls: HlsLike;
    forcedAutoLevel = -1;
    private manual = -1;

    constructor(hls: HlsLike) {
      this.hls = hls;
    }

    get firstAutoLevel(): number {
      return 0; // sans estimation, le cœur part du palier le plus bas
    }

    get nextAutoLevel(): number {
      if (this.manual >= 0) return this.manual;
      const v = video();
      const kbps = engine.choose(v ? bufferAhead(v) : 0);
      const i = kbps === null ? -1 : niveauPour(this.hls.levels, kbps);
      return i >= 0 ? i : 0;
    }

    set nextAutoLevel(level: number) {
      this.manual = level;
    }

    resetEstimator(): void {}
    destroy(): void {}
  };
}

export interface OptionsV6 {
  /** Plafond d'économie de données (kbit/s), palier maximal transmis au cœur ; null = sans plafond. */
  capKbps?: number | null; // le plafond taille du lecteur (comme capLevelToPlayerSize) s'y ajoute toujours
  onDebug?: (d: DebugV6) => void;
  /** Écart débit en flux / repli, par segment vidéo (mesure de la PR). */
  onEcart?: (e: Ecart) => void;
}

/**
 * Prépare une lecture v6 : `config` est à fusionner dans la config Hls, `attach` est appelé une fois Hls créé.
 * Un lecteur par chaîne ; la mémoire réseau est gardée entre lecteurs de la même page et dans localStorage.
 */
export function preparerV6(H: HlsClass, opts: OptionsV6 = {}) {
  const key = cleReseau();
  const depart = session.open(key, () => decodeMemoire(stockageMemoire.load(key)));
  const engine = new MoteurV6(clockS, depart.memoire, depart.reprise, opts.onDebug);
  let eco = opts.capKbps ?? null;
  let taille: number | null = null;
  engine.setCap(eco);
  const applyCap = () => engine.setCap(plafondMin(eco, taille)); // setCap reconstruit l'échelle via setLadder
  let resize: (() => void) | null = null;
  let observer: ResizeObserver | null = null;
  let media: HTMLMediaElement | null = null;
  let tick: ReturnType<typeof setInterval> | undefined;
  let saved = false;

  const save = () => {
    if (saved) return;
    const out = engine.memoryOut();
    if (out === null) return;
    saved = true;
    if (session.close(key, cleReseau(), out)) stockageMemoire.save(key, encodeMemoire(out));
  };

  const config = {
    fLoader: fabriqueChargeur({
      onSegment: (kbps, ecart) => {
        engine.observe(kbps);
        if (ecart) opts.onEcart?.(ecart);
      },
      onOutage: (dead) => engine.onOutage(dead),
    }),
    abrController: fabriqueAbr(engine, () => media),
    lowLatencyMode: false,
    maxLiveSyncPlaybackRate: 1, // la vitesse est pilotée par le cœur
    liveSyncDuration: engine.targetLatencyS(),
    liveMaxLatencyDuration: HLS_MAX_LATENCY_S,
    maxMaxBufferLength: HLS_MAX_LATENCY_S, // le tampon suit le retard cible du cœur (jusqu'à 60 s)
  };

  function attach(hls: HlsLike, video: HTMLMediaElement): void {
    media = video;
    const ev = H.Events;
    resize = () => {
      const r = video.getBoundingClientRect();
      const t = plafondTaille(hls.levels, r.width, r.height, globalThis.devicePixelRatio || 1);
      if (t !== taille) { taille = t; applyCap(); }
    };
    const tracks = () => {
      engine.setTracks(hls.levels.map((l) => Math.round(l.bitrate / 1000)));
      resize?.();
    };
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => resize?.());
      observer.observe(video);
    } else {
      globalThis.addEventListener?.("resize", resize);
    }
    hls.on(ev.MANIFEST_PARSED, tracks);
    hls.on(ev.LEVELS_UPDATED, tracks);
    hls.on(ev.FRAG_BUFFERED, (_e, data) => {
      if (data?.frag?.type === "main") engine.onSegmentAppended(bufferAhead(video));
    });
    hls.on(ev.ERROR, (_e, data) => {
      if (data?.details === H.ErrorDetails.BUFFER_STALLED_ERROR) engine.onStall();
    });
    tick = setInterval(() => {
      if (video.paused) return;
      const latency = Number.isFinite(hls.latency) ? hls.latency : 0;
      video.playbackRate = engine.playbackSpeed(latency, bufferAhead(video));
      const target = engine.targetLatencyS();
      if (hls.targetLatency === null || Math.abs(hls.targetLatency - target) > TARGET_EPSILON_S) hls.targetLatency = target;
    }, SPEED_TICK_MS);
    globalThis.addEventListener?.("pagehide", save);
  }

  return {
    config,
    attach,
    /** Plafond d'économie (kbit/s) ; le cœur reçoit le plus petit de ce plafond et du plafond taille. */
    setCap: (kbps: number | null) => { eco = kbps; applyCap(); },
    /** À appeler avant hls.destroy() : arrête la boucle et garde la mémoire réseau. */
    destroy(): void {
      clearInterval(tick);
      observer?.disconnect();
      if (resize) globalThis.removeEventListener?.("resize", resize);
      globalThis.removeEventListener?.("pagehide", save);
      if (media) media.playbackRate = 1;
      save();
    },
  };
}

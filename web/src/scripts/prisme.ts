import Hls, { type HlsConfig } from "hls.js";
import { algoDepuisUrl, preparerV6, PLAFOND_ECO_KBPS } from "../lib/elastique/hlsv6";
import { HEALTH_GLOBAL_LIMIT, runPool } from "../lib/lecteur/pool";
import { DELAI_CONFIRMATION_MS, chaineIndisponible, entreeSuivante, estInjouable, estPerime, ordonnerFlux, reseauProuve, reseauSuspect, ressourceSuivante,
  verdictErreur, verdictHttp, type EntreeSante, type StreamHealth } from "../lib/lecteur/sante";
import { retardDirect } from "../lib/lecteur/direct";
import { Reserve } from "../lib/lecteur/reserve";
import { PRISME_CATALOGUE, LANG_LABELS, type PrismeChannel, type MediaKind } from "../data/prisme";

type TabId = "home" | MediaKind | "vod" | "favorites" | "sources";

interface Settings {
  quality: "auto" | "eco" | "hd";
  dataSaver: boolean;
  hoverPreview: boolean;
  showStats: boolean;
  autoplay: boolean;
  showUnavailable: boolean;
  languages: string[];
}

const DEFAULT_SETTINGS: Settings = {
  quality: "auto",
  dataSaver: false,
  hoverPreview: true,
  showStats: false,
  autoplay: true,
  showUnavailable: false,
  languages: ["fr", "en", "pg", "du"],
};

const STORAGE_SETTINGS = "prisme.settings.v1";
const STORAGE_FAVS = "prisme.favs.v1";
const STORAGE_CUSTOM = "prisme.custom.v2";
try { localStorage.removeItem("prisme.custom.v1"); } catch {}
const STORAGE_ANIME_CFG = "prisme.anime.cfg.v1";
interface AnimeProviderConfig {
  consumetUrl: string;
  aniwatchUrl: string;
}
let animeCfg: AnimeProviderConfig = loadJson(STORAGE_ANIME_CFG, { consumetUrl: "", aniwatchUrl: "" });
let anilistItems: any[] = [];
let anilistQueryLoaded = "__init__";
let anilistLoading = false;

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}

function loadArray<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

let settings: Settings = loadJson(STORAGE_SETTINGS, DEFAULT_SETTINGS);
let favorites = new Set<string>(loadArray<string>(STORAGE_FAVS));
let customChannels: PrismeChannel[] = loadArray<PrismeChannel>(STORAGE_CUSTOM);

function openPrismeDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("prisme_db", 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains("kv")) req.result.createObjectStore("kv");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// Le catalogue vit dans IndexedDB (+ profil local), plus dans localStorage (quota ~5 Mo saturé vers 5k chaînes).
// Règle de synchro : l'instantané le plus récent (updatedAt) gagne, même s'il a moins de chaînes ;
// un échec de lecture ou d'écriture garde le dernier état valide.
const STORAGE_CATALOG = "prisme.catalog.v3";
let catalogUpdatedAt = 0;
let saveTimer: ReturnType<typeof setTimeout> | undefined;

function saveCustomChannels() {
  itemsCache = null;
  catalogUpdatedAt = Date.now();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushCustomChannels, 400);
}

function flushCustomChannels() {
  const snapshot = { updatedAt: catalogUpdatedAt, channels: customChannels };
  openPrismeDb()
    .then((db) => {
      const tx = db.transaction("kv", "readwrite");
      tx.objectStore("kv").put(snapshot, STORAGE_CATALOG);
      tx.oncomplete = () => { try { localStorage.removeItem(STORAGE_CUSTOM); } catch {} };
    })
    .catch(() => {});
  if (!proxyAvailable) return;
  fetch("/api/profile", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ updatedAt: catalogUpdatedAt, customChannels, favorites: [...favorites], settings }),
  }).catch(() => {});
}

async function hydrateCustomChannelsFromIdb() {
  // Ancien format (tableau nu, localStorage ou IDB v2) = updatedAt 0 : n'importe quel instantané daté le remplace.
  try {
    const db = await openPrismeDb();
    const get = (key: string) => new Promise<unknown>((resolve) => {
      const req = db.transaction("kv", "readonly").objectStore("kv").get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(undefined);
    });
    const snap = (await get(STORAGE_CATALOG)) as { updatedAt?: number; channels?: PrismeChannel[] } | undefined;
    if (snap && Array.isArray(snap.channels) && (snap.updatedAt ?? 0) >= catalogUpdatedAt) {
      customChannels = snap.channels;
      catalogUpdatedAt = snap.updatedAt ?? 0;
      renderAll();
    } else if (!snap) {
      const legacy = await get(STORAGE_CUSTOM);
      if (Array.isArray(legacy) && legacy.length > customChannels.length) {
        customChannels = legacy as PrismeChannel[];
        renderAll();
      }
    }
  } catch {}
  if (!proxyAvailable) return;
  try {
    const r = await fetch("/api/profile");
    if (!r.ok) return;
    const prof = await r.json();
    const remoteAt = Number(prof?.updatedAt) || 0;
    if (Array.isArray(prof?.customChannels) && remoteAt > catalogUpdatedAt) {
      customChannels = prof.customChannels;
      catalogUpdatedAt = remoteAt;
      if (Array.isArray(prof.favorites)) {
        favorites = new Set(prof.favorites);
        try { localStorage.setItem(STORAGE_FAVS, JSON.stringify([...favorites])); } catch {}
      }
      renderAll();
    } else if (catalogUpdatedAt > remoteAt && customChannels.length > 0) {
      const keep = catalogUpdatedAt;
      saveCustomChannels();
      catalogUpdatedAt = keep;
    }
  } catch {}
}

let activeTab: TabId = "home";
let activeGenre = "Tous";
let navGenreLocked = false;
let activeLang = "all";
let searchQuery = "";
let proxyAvailable = false;

function proxify(url: string): string {
  if (!proxyAvailable || url.startsWith("/api/proxy")) return url;
  return `/api/proxy?url=${encodeURIComponent(url)}`;
}

async function detectProxy() {
  try {
    const r = await fetch("/api/health");
    if (r.ok) {
      const data = await r.json();
      proxyAvailable = Boolean(data?.proxy);
      syncNetPill();
    }
  } catch {
    proxyAvailable = false;
  }
}

function channelHue(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360;
  return h;
}

// Mémoïsé : recalculé seulement quand le tableau change (réassignation, longueur) ou après une sauvegarde.
let itemsCache: { src: PrismeChannel[]; len: number; out: PrismeChannel[] } | null = null;
const allItems = (): PrismeChannel[] => {
  if (itemsCache && itemsCache.src === customChannels && itemsCache.len === customChannels.length) return itemsCache.out;
  const out = computeAllItems();
  itemsCache = { src: customChannels, len: customChannels.length, out };
  return out;
};
const computeAllItems = (): PrismeChannel[] => {
  return [...PRISME_CATALOGUE, ...customChannels].map((ch) => {
    const mapped = mapCategory(ch.genres[0] ?? "", ch.name);
    return {
      ...ch,
      genres: [mapped.genre],
      kind: ch.kind || mapped.kind,
      poster: mapped.poster,
    };
  });
};

const fluxDe = (ch: PrismeChannel) => [ch.streamUrl, ...(ch.altStreams ?? [])];
const estIndisponible = (ch: PrismeChannel) => chaineIndisponible(fluxDe(ch), healthCache, Date.now());
/** Les favoris restent toujours visibles : l'utilisateur les a choisis. */
const estMasquee = (ch: PrismeChannel) => !settings.showUnavailable && !favorites.has(ch.id) && estIndisponible(ch);

let visiblesCache: { src: PrismeChannel[]; cle: string; favs: Set<string>; out: PrismeChannel[] } | null = null;
/** Chaînes proposées partout (grille, rail, zapping) : sans celles dont tous les flux sont injouables. */
function visibleItems(): PrismeChannel[] {
  const src = allItems();
  const cle = `${santeVersion}|${settings.showUnavailable}|${favorites.size}`;
  if (visiblesCache?.src === src && visiblesCache.cle === cle && visiblesCache.favs === favorites) return visiblesCache.out;
  visiblesCache = { src, cle, favs: favorites, out: src.filter((ch) => !estMasquee(ch)) };
  return visiblesCache.out;
}

// DOM refs
const mainGrid = document.getElementById("cards-grid")!;
const sectionTitle = document.getElementById("section-title")!;
const sectionCount = document.getElementById("section-count")!;
const genreChipsEl = document.getElementById("genre-chips")!;
const langSelect = document.getElementById("lang-filter") as HTMLSelectElement;
const searchInput = document.getElementById("search-input") as HTMLInputElement;
const featuredEl = document.getElementById("featured-banner")!;
const sourcesPanel = document.getElementById("sources-panel")!;
const netPill = document.getElementById("net-pill")!;
const netPillText = document.getElementById("net-pill-text")!;
const favCountBadge = document.getElementById("fav-count")!;

// Channel logo: real tvg-logo image when available, with crisp monogram fallback
function channelLogoHtml(ch: PrismeChannel): string {
  if (ch.logo) {
    return `<div class="ch-logo" style="background:linear-gradient(135deg, ${ch.color}, #101014);color:${ch.accent}" aria-hidden="true"><img src="${escapeHtml(ch.logo)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()" /><span>${escapeHtml(ch.mono)}</span></div>`;
  }
  return `<div class="ch-logo" style="background:linear-gradient(135deg, ${ch.color}, #101014);color:${ch.accent}" aria-hidden="true">${escapeHtml(ch.mono)}</div>`;
}

/** FNV-1a 32 bits : id stable d'un flux d'une session à l'autre (les favoris survivent à un rechargement). */
function stableHash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function saveSettings() {
  localStorage.setItem(STORAGE_SETTINGS, JSON.stringify(settings));
  syncNetPill();
}

function syncNetPill() {
  netPill.classList.toggle("eco", settings.dataSaver);
  if (!navigator.onLine) {
    netPillText.textContent = "Hors ligne";
  } else if (settings.dataSaver) {
    netPillText.textContent = "Économie de données (360p)";
  } else {
    netPillText.textContent = "Réseau prêt · HLS adaptatif";
  }
}

function filteredItems(source = visibleItems()): PrismeChannel[] {
  const q = searchQuery.trim().toLowerCase();
  return source.filter((item) => {
    if (activeTab === "favorites" && !favorites.has(item.id)) return false;
    if (activeTab === "tv" && item.kind !== "tv") return false;
    if (activeTab === "vod" && item.kind !== "films" && item.kind !== "animes" && !item.genres.includes("Séries & Télénovelas")) return false;
    if (activeTab === "films" && item.kind !== "films" && !item.genres.includes("Séries & Télénovelas")) return false;
    if (activeTab === "animes" && item.kind !== "animes") return false;
    if (activeGenre !== "Tous" && !item.genres.includes(activeGenre)) return false;
    if (activeLang !== "all" && !item.languages.includes(activeLang)) return false;
    if (activeTab === "home" && activeLang === "all" && settings.languages.length > 0) {
      if (!item.languages.some((l) => settings.languages.includes(l))) return false;
    }
    if (q) {
      const hay = `${item.name} ${item.nowPlaying} ${item.genres.join(" ")}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderGenres() {
  genreChipsEl.style.display = navGenreLocked ? "none" : "";
  const items = visibleItems().filter((i) => {
    if (activeTab === "vod") return i.kind === "films" || i.kind === "animes" || i.genres.includes("Séries & Télénovelas");
    if (activeTab === "films") return i.kind === "films" || i.genres.includes("Séries & Télénovelas");
    if (activeTab === "tv" || activeTab === "animes") return i.kind === activeTab;
    return true;
  });
  const genres = ["Tous", ...new Set(items.flatMap((i) => i.genres))];
  if (!genres.includes(activeGenre)) activeGenre = "Tous";
  genreChipsEl.innerHTML = genres
    .map(
      (g) =>
        `<button class="chip" type="button" data-genre="${escapeHtml(g)}" aria-pressed="${g === activeGenre}">${escapeHtml(g)}</button>`,
    )
    .join("");
}

function renderFeatured() {
  const pool = filteredItems();
  const hero = pool[0] ?? visibleItems()[0];
  if (!hero) {
    featuredEl.hidden = true;
    featuredEl.innerHTML = "";
    return;
  }
  featuredEl.hidden = activeTab === "sources";
  const isLive = hero.kind === "tv";
  featuredEl.innerHTML = `
    <img class="featured-bg" src="${escapeHtml(hero.poster)}" alt="" />
    <div class="featured-inner">
      <div class="featured-meta">
        <span class="live-pill"><i></i>${isLive ? "EN DIRECT" : hero.kind === "films" ? "FILM · VOD" : "ANIMÉ"}</span>
        <span>${escapeHtml(hero.genres.join(" · "))}</span>
        <span>${hero.languages.map((l) => LANG_LABELS[l] ?? l.toUpperCase()).join(" / ")}</span>
      </div>
      <h1>${escapeHtml(hero.name)}</h1>
      <p>${escapeHtml(hero.nowPlaying)} — ${escapeHtml(hero.next)}</p>
      <div class="featured-actions">
        <button class="icon-btn primary" type="button" data-play="${escapeHtml(hero.id)}">
          <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5-11-6.5Z"/></svg>
          Regarder maintenant
        </button>
        <button class="icon-btn" type="button" data-fav="${escapeHtml(hero.id)}">
          ${favorites.has(hero.id) ? "Retirer des favoris" : "Ajouter aux favoris"}
        </button>
      </div>
    </div>
  `;
}

// ---------- Lectures hls.js : réglages communs et préparation à l'avance ----------
const BUFFER_S = 30;
const APERCU_BUFFER_S = 4;

/** Lecture hls.js standard. Le retard sur le direct est fixé à la première playlist, avant le premier segment. */
/**
 * Sous-titres incrustés dans la vidéo (CEA-608) ignorés : beaucoup de flux y répètent leur piste texte, que le bouton
 * CC pilote seule, et le navigateur affichait alors les deux.
 */
const SANS_SOUS_TITRES_INTEGRES = { enableCEA708Captions: false } as const;

function creerLecture(reglages: Partial<HlsConfig> = {}): Hls {
  const lecture = new Hls({
    enableWorker: true,
    lowLatencyMode: false, ...SANS_SOUS_TITRES_INTEGRES, // priorité à la continuité : quelques secondes de retard contre moins de coupures
    capLevelToPlayerSize: true,
    maxMaxBufferLength: settings.dataSaver ? 12 : BUFFER_S,
    ...reglages,
  });
  lecture.once(Hls.Events.LEVEL_UPDATED, (_e, { details }) => {
    const retard = details.live ? retardDirect(details) : null;
    if (retard !== null) lecture.targetLatency = retard;
  });
  return lecture;
}

/** Le cœur v6 est lié à son lecteur dès sa création : une lecture préparée ne peut pas lui être cédée. */
const prechargePossible = () => Hls.isSupported() && !settings.dataSaver && algoDepuisUrl(location.search) !== "v6"
  && !(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;

const reserve = new Reserve<Hls>();

/** Charge manifeste et playlist, sans segment : la chaîne démarre plus vite et une chaîne morte est repérée. */
function preparer(url: string, siMorte?: () => void) {
  if (!prechargePossible() || reserve.contient(url) || hoverUrl === url) return;
  const lecture = creerLecture();
  reserve.poser(url, lecture);
  // Une fois cédée au lecteur, cette lecture ne doit plus être arrêtée ni jugée d'ici.
  const enReserve = () => reserve.garde(lecture);
  lecture.once(Hls.Events.LEVEL_LOADED, () => { if (enReserve()) lecture.stopLoad(); });
  lecture.on(Hls.Events.ERROR, (_e, data) => {
    if (!data.fatal || !enReserve()) return;
    noterSante(url, verdictErreur(data.details, data.response?.code));
    reserve.vider();
    siMorte?.();
  });
  lecture.loadSource(proxify(url));
}

/** Reprend l'aperçu en cours ou la lecture en réserve pour ce flux ; `null` s'il faut partir de zéro. */
function reprendreLecture(url: string): Hls | null {
  if (!prechargePossible()) return null;
  let lecture: Hls | null = null;
  if (hoverHls && hoverUrl === url) {
    lecture = hoverHls;
    hoverHls = null;
    lecture.detachMedia();
    lecture.config.maxBufferLength = BUFFER_S;
    // Le débit est déjà mesuré par l'aperçu : partir de la qualité qu'il permet, pas de la plus basse.
    lecture.config.testBandwidth = false;
    lecture.startLevel = -1;
  }
  lecture ??= reserve.prendre(url);
  if (!lecture) return null;
  // Manifeste pas encore reçu : laisser son chargement finir, l'arrêter ferait tout recommencer.
  if (lecture.levels.length > 0) lecture.stopLoad();
  return lecture;
}

// Active hover preview HLS instance (only one at a time)
let hoverHls: Hls | null = null;
let hoverUrl = "";
let hoverTimer: number | null = null;

function stopHoverPreview(wrap?: HTMLElement | null) {
  if (hoverTimer) {
    clearTimeout(hoverTimer);
    hoverTimer = null;
  }
  if (hoverHls) {
    hoverHls.destroy();
    hoverHls = null;
  }
  hoverUrl = "";
  previewVideo.pause();
  previewVideo.removeAttribute("src");
  previewVideo.load();
  previewVideo.parentElement?.classList.remove("previewing");
  previewVideo.remove();
  if (wrap) wrap.classList.remove("previewing");
}

// Un seul <video> d'aperçu pour toute la grille, déplacé dans la carte survolée.
const previewVideo = document.createElement("video");
previewVideo.setAttribute("aria-hidden", "true");
previewVideo.preload = "none";

function startHoverPreview(wrap: HTMLElement, streamUrl: string) {
  if (!settings.hoverPreview || settings.dataSaver) return;
  stopHoverPreview();
  hoverTimer = window.setTimeout(() => {
    const video = previewVideo;
    wrap.insertBefore(video, wrap.querySelector(".ch-top-badges"));
    video.muted = true;
    video.playsInline = true;
    const lireApercu = () => {
      video.play().then(() => wrap.classList.add("previewing")).catch(() => {});
    };
    if (Hls.isSupported()) {
      const apercu = creerLecture({ maxBufferLength: APERCU_BUFFER_S, startLevel: 0 });
      hoverHls = apercu;
      hoverUrl = streamUrl;
      apercu.loadSource(proxify(streamUrl));
      apercu.attachMedia(video);
      apercu.on(Hls.Events.MANIFEST_PARSED, () => { if (hoverHls === apercu) lireApercu(); });
      apercu.on(Hls.Events.ERROR, (_e, data) => {
        if (!data.fatal || hoverHls !== apercu) return;
        noterSante(streamUrl, verdictErreur(data.details, data.response?.code));
        stopHoverPreview(wrap);
      });
    } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = proxify(streamUrl);
      lireApercu();
    }
  }, 360);
}

function syncSectionCount(nb = filteredItems().length) {
  const total = `${nb} élément${nb > 1 ? "s" : ""}`;
  const nbIndisponibles = filteredItems(allItems()).filter((ch) => estIndisponible(ch) && !favorites.has(ch.id)).length;
  sectionCount.innerHTML = nbIndisponibles === 0 ? total
    : `${total} · <button class="lien-indispo" type="button" id="toggle-indispo">${settings.showUnavailable ? "Masquer" : "Afficher"} ${nbIndisponibles} indisponible${nbIndisponibles > 1 ? "s" : ""}</button>`;
}
sectionCount.addEventListener("click", (e) => {
  if (!(e.target as HTMLElement).closest("#toggle-indispo")) return;
  settings.showUnavailable = !settings.showUnavailable;
  saveSettings();
  renderAll();
});

function renderCards() {
  favCountBadge.textContent = String(favorites.size);
  const items = filteredItems();
  const titles: Record<TabId, string> = {
    home: "Pour vous · Chaînes & sélection",
    tv: "TV en direct",
    vod: "VOD · Films, Séries & Animés",
    films: "Films & Séries",
    animes: "Animés",
    favorites: "Vos favoris",
    sources: "Sources & Playlists M3U",
  };
  sectionTitle.textContent = navGenreLocked ? `${titles[activeTab]} · ${activeGenre === "Docs" ? "Documentaires" : activeGenre}` : titles[activeTab];
  syncSectionCount(items.length);

  const filtersSec = document.getElementById("filters-section");
  const catalogueSec = document.getElementById("catalogue-section");
  const isSources = activeTab === "sources";
  sourcesPanel.hidden = !isSources;
  if (filtersSec) filtersSec.hidden = isSources;
  if (catalogueSec) catalogueSec.hidden = isSources;
  featuredEl.hidden = isSources || items.length === 0;

  if (isSources) {
    renderCustomSources();
    syncAnimeSourceInputs();
    return;
  }

  if (activeTab === "animes" && anilistQueryLoaded !== searchQuery) {
    loadAnilistCatalog(searchQuery);
  }

  if (activeTab === "animes" && anilistItems.length > 0 && items.length === 0) {
    sectionCount.textContent = `${anilistItems.length} animés`;
    mainGrid.innerHTML = renderAnilistCardsHtml();
    return;
  }

  if (activeTab === "animes" && anilistLoading && items.length === 0) {
    mainGrid.innerHTML = `<div class="empty-box" style="grid-column:1/-1"><strong>Chargement du catalogue AniList…</strong></div>`;
    return;
  }

  if (items.length === 0) {
    if (allItems().length === 0) {
      mainGrid.innerHTML = `
        <div class="empty-box" style="grid-column:1/-1">
          <strong>Aucune chaîne chargée pour l'instant.</strong>
          <p style="color:var(--muted)">Chargez une playlist publique iptv-org (avec vrais logos) ou importez votre propre fichier .m3u.</p>
          <div style="display:flex;flex-wrap:wrap;gap:8px">
            <button class="icon-btn primary" type="button" data-preset-m3u="https://raw.githubusercontent.com/Free-TV/IPTV/master/playlist.m3u8">Charger Free-TV (chaînes qui passent)</button>
            <button class="icon-btn" type="button" data-tab="sources">Importer un .m3u</button>
          </div>
        </div>
      `;
      return;
    }
    mainGrid.innerHTML = `
      <div class="empty-box" style="grid-column:1/-1">
        <strong>Aucun résultat pour ces filtres.</strong>
        <p style="color:var(--muted)">Essayez un autre genre, une autre langue ou videz votre recherche.</p>
        <div><button class="icon-btn" type="button" id="reset-filters-btn">Réinitialiser les filtres</button></div>
      </div>
    `;
    document.getElementById("reset-filters-btn")?.addEventListener("click", () => {
      activeGenre = "Tous";
      activeLang = "all";
      searchQuery = "";
      searchInput.value = "";
      langSelect.value = "all";
      renderAll();
    });
    return;
  }

  stopHoverPreview();
  gridItems = items;
  gridRendered = 0;
  gridWithAnilist = activeTab === "animes" && anilistItems.length > 0;
  if (gridWithAnilist) sectionCount.textContent = `${items.length + anilistItems.length} éléments`;
  mainGrid.innerHTML = "";
  appendGridChunk();
}

// Rendu fenêtré : 60 cartes à la fois, la suite quand la sentinelle approche de l'écran.
const GRID_CHUNK = 60;
let gridItems: PrismeChannel[] = [];
let gridRendered = 0;
let gridWithAnilist = false;
const gridSentinel = document.createElement("div");
gridSentinel.style.gridColumn = "1/-1";
const gridObserver = new IntersectionObserver((entries) => {
  if (entries.some((e) => e.isIntersecting)) appendGridChunk();
}, { rootMargin: "800px 0px" });

function appendGridChunk() {
  gridObserver.disconnect();
  gridSentinel.remove();
  const next = gridItems.slice(gridRendered, gridRendered + GRID_CHUNK);
  gridRendered += next.length;
  mainGrid.insertAdjacentHTML("beforeend", next.map(cardHtml).join(""));
  if (gridRendered < gridItems.length) {
    mainGrid.append(gridSentinel);
    gridObserver.observe(gridSentinel);
  } else if (gridWithAnilist) {
    mainGrid.insertAdjacentHTML("beforeend", renderAnilistCardsHtml());
  }
  planifierVerification();
}

function cardHtml(ch: PrismeChannel): string {
      const isFav = favorites.has(ch.id);
      const isLive = ch.kind === "tv";
      const indispo = estIndisponible(ch);
      const hue = channelHue(ch.name);
      const stageStyle = ch.logo
        ? `background:radial-gradient(circle at 50% 45%, hsla(${hue}, 65%, 48%, 0.26), #111116 74%)`
        : "";
      const visualHtml = ch.logo
        ? `<img class="ch-stage-logo" src="${escapeHtml(ch.logo)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()" />`
        : `<img class="ch-bg" src="${escapeHtml(ch.poster)}" alt="" loading="lazy" />`;
      return `
      <article class="ch-card${indispo ? " indisponible" : ""}" data-id="${escapeHtml(ch.id)}">
        <div class="ch-preview" style="${stageStyle}" tabindex="0" role="button" aria-label="Lire ${escapeHtml(ch.name)}" data-play="${escapeHtml(ch.id)}" data-stream="${escapeHtml(ordonnerFlux(fluxDe(ch), healthCache, Date.now())[0])}">
          ${visualHtml}
          <div class="ch-top-badges">
            <span class="ch-badge ${isLive && !indispo ? "is-live" : ""}"><i></i>${indispo ? "INDISPONIBLE" : isLive ? "EN DIRECT" : ch.year ?? "VOD"}</span>
            <button class="fav-btn" type="button" data-fav="${escapeHtml(ch.id)}" aria-label="${isFav ? "Retirer des favoris" : "Ajouter aux favoris"}" aria-pressed="${isFav}">
              <svg viewBox="0 0 24 24" fill="${isFav ? "currentColor" : "none"}" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.6-9.3C.9 8.3 3 4.8 6.4 4.8c2 0 3.5 1.1 4.3 2.4h2.6c.8-1.3 2.3-2.4 4.3-2.4 3.4 0 5.5 3.5 4 6.9C19.5 16.4 12 21 12 21Z"/></svg>
            </button>
          </div>
          <span class="ch-play-orb" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l11-6.5-11-6.5Z"/></svg>
          </span>
        </div>
        <div class="ch-body">
          <div class="ch-head">
            ${channelLogoHtml(ch)}
            <div class="ch-titles">
              <h3>${escapeHtml(ch.name)}</h3>
              <p>${escapeHtml(ch.nowPlaying)}</p>
            </div>
          </div>
          <div class="ch-epg">
            <div class="ch-progress" aria-hidden="true"><span style="width:${ch.epgProgress}%"></span></div>
            <div class="ch-foot">
              <span>${escapeHtml(ch.next)}</span>
              <span>${ch.languages.map((l) => l.toUpperCase()).join(" · ")}</span>
            </div>
          </div>
        </div>
      </article>
    `;
}

// Délégation : trois écouteurs pour toute la grille au lieu de trois par carte.
const previewOf = (t: EventTarget | null) => (t instanceof Element ? t.closest<HTMLElement>(".ch-preview[data-stream]") : null);
mainGrid.addEventListener("mouseover", (e) => {
  const p = previewOf(e.target);
  if (p && p !== previewOf(e.relatedTarget)) startHoverPreview(p, p.dataset.stream!);
});
mainGrid.addEventListener("mouseout", (e) => {
  const p = previewOf(e.target);
  if (p && p !== previewOf(e.relatedTarget)) stopHoverPreview(p);
});
mainGrid.addEventListener("keydown", (e) => {
  const p = previewOf(e.target);
  if (p && e.target === p && (e.key === "Enter" || e.key === " ")) {
    e.preventDefault();
    openPlayer(p.dataset.play!);
  }
});

// Bouton « Regarder maintenant » : préparer la chaîne dès que le pointeur approche.
featuredEl.addEventListener("mouseover", (e) => {
  const id = (e.target as HTMLElement).closest<HTMLElement>("[data-play]")?.dataset.play;
  const ch = id && allItems().find((c) => c.id === id);
  if (ch) preparer(ordonnerFlux(fluxDe(ch), healthCache, Date.now())[0]);
});

function syncNavCounts() {
  const all = visibleItems();
  const tvItems = all.filter((i) => i.kind === "tv");
  const navCounts: Record<string, number> = {
    home: all.length,
    tv: tvItems.length,
    "tv:Sport": tvItems.filter((i) => i.genres.includes("Sport")).length,
    "tv:Info": tvItems.filter((i) => i.genres.includes("Info")).length,
    "tv:Musique": tvItems.filter((i) => i.genres.includes("Musique")).length,
    "tv:Docs": tvItems.filter((i) => i.genres.includes("Docs")).length,
    "tv:Tech & Science": tvItems.filter((i) => i.genres.includes("Tech & Science")).length,
    "tv:Radio": tvItems.filter((i) => i.genres.includes("Radio")).length,
    vod: all.filter((i) => i.kind === "films" || i.kind === "animes" || i.genres.includes("Séries & Télénovelas")).length,
    films: all.filter((i) => i.kind === "films" || i.genres.includes("Séries & Télénovelas")).length,
    animes: all.filter((i) => i.kind === "animes").length + anilistItems.length,
  };
  document.querySelectorAll<HTMLElement>("[data-nav-count]").forEach((el) => {
    const key = el.dataset.navCount || "";
    if (key in navCounts) el.textContent = String(navCounts[key]);
  });
}

function renderAll() {
  syncNavCounts();
  renderGenres();
  renderFeatured();
  renderCards();
}

// ---------- Custom M3U / HLS Sources & Category Mapping ----------
interface PresetMeta {
  packId?: string;
  languages?: string[];
  country?: string;
  forceGenre?: string;
  forceKind?: MediaKind;
  freeTvFilter?: boolean;
  nameFilter?: RegExp;
}

function mapCategory(rawGroup: string, name: string, meta?: PresetMeta): { genre: string; kind: MediaKind; poster: string } {
  const g = rawGroup.toLowerCase();
  const n = name.toLowerCase();
  if (meta?.forceGenre) {
    const posterMap: Record<string, string> = {
      Films: "/genres/genre_films.webp",
      Animés: "/genres/genre_animes.webp",
      "Séries & Télénovelas": "/genres/genre_series.webp",
      "Tech & Science": "/genres/genre_docs.webp",
    };
    return {
      genre: meta.forceGenre,
      kind: meta.forceKind ?? "tv",
      poster: posterMap[meta.forceGenre] ?? "/genres/genre_generaliste.webp",
    };
  }
  if (/novela|telenovela|soap|series|drama/.test(g) || /\b(novela|telenovela|drama|series)\b/.test(n)) {
    return { genre: "Séries & Télénovelas", kind: "tv", poster: "/genres/genre_series.webp" };
  }
  if (/\bradio\b/.test(n) || /^radio$/.test(g)) return { genre: "Radio", kind: "tv", poster: "/genres/genre_musique.webp" };
  if (/anim|anime/.test(g) || /\b(anime|manga|toon)\b/.test(n)) return { genre: "Animés", kind: "animes", poster: "/genres/genre_animes.webp" };
  if (/movie|film|cinema/.test(g) || /\b(film|cin[eé]|cinema|movie|movies|rakuten)\b/.test(n)) return { genre: "Films", kind: "films", poster: "/genres/genre_films.webp" };
  if (/sport/.test(g) || /\b(sport|sports|foot|espn|equipe|bein|red bull)\b/.test(n)) return { genre: "Sport", kind: "tv", poster: "/genres/genre_sport.webp" };
  if (/news|info/.test(g) || /\b(news|info|infos|24|france 24|euronews|bbc|cnn|cbs|abc|nbc|al jazeera|bfm|cnews|lci|africa 24)\b/.test(n)) return { genre: "Info", kind: "tv", poster: "/genres/genre_info.webp" };
  if (/music|musique/.test(g) || /\b(music|musique|mtv|vevo|nrj|trace|mezzo|stingray|clubbing|jazz|k-pop|concert)\b/.test(n)) return { genre: "Musique", kind: "tv", poster: "/genres/genre_musique.webp" };
  if (/kid|enfant/.test(g) || /\b(kids|enfant|gulli|cartoon|disney|nick|baby)\b/.test(n)) return { genre: "Enfants", kind: "tv", poster: "/genres/genre_enfants.webp" };
  if (/doc|science|tech/.test(g) || /\b(doc|docs|arte|science|nature|history|discovery|nat geo|tech|ai)\b/.test(n)) return { genre: /science|tech/.test(g) ? "Tech & Science" : "Docs", kind: "tv", poster: "/genres/genre_docs.webp" };
  if (/relig/.test(g)) return { genre: "Religion", kind: "tv", poster: "/genres/genre_religion.webp" };
  if (/entertain|comedy|divert/.test(g) || /\b(comedy|humour|fun|entertainment)\b/.test(n)) return { genre: "Divertissement", kind: "tv", poster: "/genres/genre_divertissement.webp" };
  return { genre: "Généraliste", kind: "tv", poster: "/genres/genre_generaliste.webp" };
}

function parseM3u(text: string, meta?: PresetMeta): PrismeChannel[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const out: PrismeChannel[] = [];
  let pendingName = "";
  let pendingGroup = "";
  let pendingLogo: string | undefined;
  let pendingTvgId: string | undefined;
  for (const line of lines) {
    if (line.startsWith("#EXTINF:")) {
      const idMatch = line.match(/tvg-id="([^"]+)"/i);
      pendingTvgId = idMatch?.[1]?.trim() || undefined;
      const comma = line.lastIndexOf(",");
      pendingName = comma >= 0 ? line.slice(comma + 1).trim() : "Chaîne M3U";
      const grpMatch = line.match(/group-title="([^"]+)"/i);
      pendingGroup = grpMatch ? grpMatch[1].split(";")[0] || "" : "";
      const logoMatch = line.match(/tvg-logo="([^"]+)"/i);
      pendingLogo = logoMatch?.[1]?.trim() || undefined;
    } else if (!line.startsWith("#") && (/^https?:\/\//i.test(line) || line.startsWith("/api/proxy"))) {
      const rawName = pendingName || `Flux ${out.length + 1}`;
      if (/\[Geo-blocked\]|\[Not 24\/7\]/i.test(rawName)) {
        pendingName = "";
        pendingLogo = undefined;
        continue;
      }
      if (meta?.freeTvFilter) {
        const gLow = pendingGroup.toLowerCase();
        const isCgtn = /cgtn/i.test(rawName);
        const allowed = isCgtn || /^(cameroon|france|united kingdom|uk|united states|usa|canada|belgium|switzerland|international|ivory coast|senegal|africa)$/i.test(gLow);
        if (!allowed) {
          pendingName = "";
          pendingLogo = undefined;
          continue;
        }
      }
      if (meta?.nameFilter && !meta.nameFilter.test(rawName)) {
        pendingName = "";
        pendingLogo = undefined;
        continue;
      }
      const name = rawName.replace(/\s*\(\d+p\)\s*/gi, " ").trim();
      const mapped = mapCategory(meta?.freeTvFilter ? "" : pendingGroup, name, meta);
      const langGuess = meta?.freeTvFilter
        ? /^(united kingdom|uk|united states|usa)$/i.test(pendingGroup)
          ? ["en"]
          : /^(france|belgium|switzerland|cameroon|ivory coast|senegal)$/i.test(pendingGroup)
            ? ["fr"]
            : ["fr", "en"]
        : (meta?.languages ?? ["fr"]);
      const countryLabel = meta?.freeTvFilter ? pendingGroup || "FREE-TV" : (meta?.country ?? "M3U");
      out.push({
        id: `m3u-${stableHash(line)}`,
        name,
        mono: name.replace(/[^a-zA-Z0-9]/g, "").slice(0, 2).toUpperCase() || "TV",
        color: "#1B1B22",
        accent: "#FF6A2B",
        country: countryLabel,
        languages: langGuess,
        genres: [mapped.genre],
        kind: mapped.kind,
        poster: mapped.poster,
        logo: pendingLogo,
        tvgId: pendingTvgId,
        streamUrl: line,
        streamSource: `Free-TV · ${countryLabel}`,
        nowPlaying: `${mapped.genre} · ${countryLabel}`,
        next: "Direct",
        quality: "HLS",
        epgProgress: 50,
      });
      pendingName = "";
      pendingLogo = undefined;
    }
  }
  return out;
}

let logoEnrichRunning = false;
async function enrichMissingLogos() {
  if (logoEnrichRunning) return;
  const missing = customChannels.filter((c) => !c.logo && !c.logoChecked);
  if (missing.length === 0) return;
  logoEnrichRunning = true;
  try {
    const res = await fetch("/api/logos/resolve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(missing.map((c) => ({ id: c.id, tvgId: c.tvgId, name: c.name }))),
    });
    if (!res.ok) return;
    const found: Record<string, string> = await res.json();
    let changed = 0;
    for (const ch of customChannels) {
      if (ch.logo || ch.logoChecked) continue;
      ch.logoChecked = true;
      if (found[ch.id]) {
        ch.logo = found[ch.id];
        changed += 1;
      }
    }
    saveCustomChannels();
    if (changed > 0) renderAll();
  } catch {
    // logo lookup is best-effort
  } finally {
    logoEnrichRunning = false;
  }
}

// ---------- Stream health (kept apart from catalogue metadata) ----------
// Technical availability only: it says nothing about publication rights.
// Bench (5k, mock 429 above 4 in flight/origin): 32 global at 2-4/origin = 70 s, no 429; batches of 16 = 611 s.
// Behind the local proxy every check hits one host, and browsers allow 6 connections per host.
const HEALTH_PROXY_LIMIT = 6;
const STORAGE_HEALTH = "prisme.health.v1";
let healthCache = new Map<string, EntreeSante>();
/** Change à chaque verdict : invalide la liste des chaînes visibles. */
let santeVersion = 0;
let dernierSucces = 0;
let santeTimer: ReturnType<typeof setTimeout> | undefined;

function noterSante(url: string, s: StreamHealth, poids = 1) {
  const maintenant = Date.now();
  if (s === "ok") dernierSucces = maintenant;
  const avant = healthCache.get(url);
  const apres = entreeSuivante(avant, s, maintenant, navigator.onLine && reseauProuve(dernierSucces, maintenant), poids);
  if (!apres || apres === avant) return;
  healthCache.set(url, apres);
  santeVersion++;
  clearTimeout(santeTimer);
  santeTimer = setTimeout(saveHealthCache, 2000);
}

/** Suit le flux jusqu'au premier segment : un manifeste qui répond ne prouve pas que la chaîne passe. */
async function checkStream(url: string): Promise<StreamHealth> {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 9000);
  try {
    let cible = proxify(url);
    for (let etape = 0; etape < 3; etape++) {
      const res = await fetch(cible, { signal: ac.signal });
      if (!res.ok) {
        const v = verdictHttp(res.status);
        return v === "dead" && etape > 0 ? "transient" : v;
      }
      const ct = (res.headers.get("content-type") || "").toLowerCase();
      if (ct.includes("text/html")) return "incompatible";
      if (!ct.includes("mpegurl") && !(etape === 0 && url.includes(".m3u8"))) return "ok";
      const texte = await res.text();
      if (!texte.includes("#EXTM3U")) return "incompatible";
      const suite = ressourceSuivante(texte);
      if (!suite) return "transient"; // playlist vide : direct pas encore démarré ou en panne
      // Derrière le proxy, les adresses du manifeste passent déjà par lui.
      cible = new URL(suite.uri, res.url).href;
      if (suite.type === "segment") {
        const seg = await fetch(cible, { signal: ac.signal });
        const v = verdictHttp(seg.status);
        return v === "dead" ? "transient" : v;
      }
    }
    return "ok";
  } catch {
    // Timeout or network error. Without the local proxy this is usually CORS: not proof of death.
    return proxyAvailable && ac.signal.aborted ? "transient" : "unknown";
  } finally {
    clearTimeout(t);
    ac.abort(); // stop any media body still downloading once we have a verdict
  }
}

async function cachedHealth(url: string): Promise<StreamHealth> {
  const hit = healthCache.get(url);
  if (hit && !estPerime(hit, Date.now())) return hit.s;
  const s = await checkStream(url);
  noterSante(url, s);
  return s;
}

function originOf(url: string): string {
  try { return new URL(url).host; } catch { return ""; }
}

async function loadHealthCache() {
  try {
    const db = await openPrismeDb();
    const req = db.transaction("kv", "readonly").objectStore("kv").get(STORAGE_HEALTH);
    const saved = await new Promise<[string, EntreeSante][] | undefined>((resolve) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(undefined);
    });
    if (Array.isArray(saved)) {
      healthCache = new Map([...saved, ...healthCache]);
      santeVersion++;
      if (saved.some(([, e]) => e.s !== "ok")) renderAll();
    }
  } catch {}
}

function saveHealthCache() {
  openPrismeDb()
    .then((db) => db.transaction("kv", "readwrite").objectStore("kv").put([...healthCache], STORAGE_HEALTH))
    .catch(() => {});
}

/** Checks streams in the background and drops the ones the user cannot play. Never blocks display. */
async function qualifyInBackground(channels: PrismeChannel[], onProgress?: (done: number, removed: number) => void): Promise<number> {
  const urls = [...new Set(channels.flatMap((c) => [c.streamUrl, ...(c.altStreams ?? [])]))];
  const verdicts = await runPool(urls, originOf, cachedHealth, (done) => onProgress?.(done, 0),
    proxyAvailable ? HEALTH_PROXY_LIMIT : HEALTH_GLOBAL_LIMIT);
  saveHealthCache();
  const bad = new Set(urls.filter((_, i) => estInjouable(verdicts[i])));
  if (bad.size === 0) return 0;
  const before = customChannels.length;
  // Une chaîne n'est retirée que si tous ses flux sont injouables ; sinon le premier flux sain devient principal.
  customChannels = customChannels.flatMap((c) => {
    const all = [c.streamUrl, ...(c.altStreams ?? [])];
    if (!all.some((u) => bad.has(u))) return [c];
    const ok = all.filter((u) => !bad.has(u));
    if (ok.length === 0) return [];
    return [{ ...c, streamUrl: ok[0], altStreams: ok.slice(1) }];
  });
  saveCustomChannels();
  renderAll();
  return before - customChannels.length;
}

// ---------- Vérification des chaînes affichées ----------
const VERIF_LOT = 8;
const VERIF_SIMULTANEES = 3; // le navigateur ouvre 6 connexions par hôte : en laisser à l'aperçu et aux logos
const VERIF_MASQUEES_MAX = 40; // chaînes masquées revérifiées par session, pour les faire revenir
let verifEnCours = false;
let verifTimer: ReturnType<typeof setTimeout> | undefined;
let masqueesRestantes = VERIF_MASQUEES_MAX;
const sansVerdict = new Set<string>(); // CORS sans proxy : inutile de réessayer dans la session

function planifierVerification(delaiMs = 800) {
  clearTimeout(verifTimer);
  verifTimer = setTimeout(verifierAffichees, delaiMs);
}

/** Jamais pendant une lecture : le contrôle ne doit pas prendre de débit à la vidéo. */
const verificationPossible = () =>
  !playerDialog.open && !document.hidden && navigator.onLine && !settings.dataSaver && activeTab !== "sources";

function aVerifier(ch: PrismeChannel): boolean {
  return fluxDe(ch).some((u) => !sansVerdict.has(u) && estPerime(healthCache.get(u), Date.now()));
}

async function verifierAffichees() {
  if (verifEnCours || !verificationPossible()) return;
  verifEnCours = true;
  let aConfirmer = false;
  try {
    while (verificationPossible()) {
      let lot = gridItems.slice(0, gridRendered).filter(aVerifier).slice(0, VERIF_LOT);
      if (lot.length === 0) {
        lot = allItems().filter((ch) => estMasquee(ch) && aVerifier(ch)).slice(0, Math.min(VERIF_LOT, masqueesRestantes));
        masqueesRestantes -= lot.length;
      }
      if (lot.length === 0) break;
      const urls = [...new Set(lot.flatMap(fluxDe))].filter((u) => !sansVerdict.has(u) && estPerime(healthCache.get(u), Date.now()));
      const verdicts = await runPool(urls, originOf, checkStream, undefined, VERIF_SIMULTANEES);
      // Les succès d'abord : ils prouvent que le réseau de l'utilisateur marche, donc que les échecs comptent.
      const ordre = urls.map((u, i) => [u, verdicts[i] ?? "unknown"] as const).sort((a, b) => Number(b[1] === "ok") - Number(a[1] === "ok"));
      // Chaînes saines déjà en cache : rien ne prouve que le réseau marche, on revérifie l'une d'elles comme témoin.
      if (verdicts.includes("transient") && !verdicts.includes("ok") && !reseauProuve(dernierSucces, Date.now())) {
        const temoin = [...healthCache].find(([u, e]) => e.s === "ok" && !urls.includes(u))?.[0];
        if (temoin && await checkStream(temoin) === "ok") noterSante(temoin, "ok");
      }
      const suspect = reseauSuspect(verdicts);
      for (const [u, v] of ordre) {
        if (!(v === "transient" && suspect)) noterSante(u, v);
        if (v === "transient") aConfirmer = true;
        if (estPerime(healthCache.get(u), Date.now())) sansVerdict.add(u);
      }
      for (const ch of lot) actualiserCarte(ch);
      syncSectionCount();
      syncNavCounts();
    }
  } finally {
    verifEnCours = false;
  }
  if (aConfirmer) planifierVerification(DELAI_CONFIRMATION_MS + 1000);
}

/** Sous l'écran, la carte disparaît ; à l'écran, elle est seulement grisée pour ne rien déplacer sous le curseur. */
function actualiserCarte(ch: PrismeChannel) {
  const carte = mainGrid.querySelector<HTMLElement>(`.ch-card[data-id="${CSS.escape(ch.id)}"]`);
  if (!carte || carte.classList.contains("indisponible") === estIndisponible(ch)) return;
  if (estMasquee(ch) && carte.getBoundingClientRect().top > innerHeight) carte.remove();
  else carte.outerHTML = cardHtml(ch);
}

document.addEventListener("visibilitychange", () => planifierVerification());

const PLEX_REGIONS: { id: string; label: string; url: string }[] = [
  { id: "all", label: "Toutes les régions (Plex All)", url: "https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/plex_all.m3u" },
  { id: "fr", label: "France (plex_fr)", url: "https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/plex_fr.m3u" },
  { id: "us", label: "États-Unis (plex_us)", url: "https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/plex_us.m3u" },
  { id: "ca", label: "Canada (plex_ca)", url: "https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/plex_ca.m3u" },
  { id: "gb", label: "Royaume-Uni (plex_gb)", url: "https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/plex_gb.m3u" },
  { id: "es", label: "Espagne (plex_es)", url: "https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/plex_es.m3u" },
  { id: "mx", label: "Mexique (plex_mx)", url: "https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/plex_mx.m3u" },
  { id: "au", label: "Australie (plex_au)", url: "https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/plex_au.m3u" },
];
let selectedPlexRegion = "all";
try {
  selectedPlexRegion = localStorage.getItem("prisme_plex_region") || "all";
} catch {}

const FAST_PLATFORMS: { id: string; label: string; lang: string; url: string }[] = [
  { id: "plutotv_fr", label: "Pluto TV · France", lang: "fr", url: "https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/plutotv_fr.m3u" },
  { id: "plutotv_us", label: "Pluto TV · USA", lang: "en", url: "https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/plutotv_us.m3u" },
  { id: "plutotv_all", label: "Pluto TV · Toutes régions", lang: "en", url: "https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/plutotv_all.m3u" },
  { id: "samsung_fr", label: "Samsung TV Plus · France", lang: "fr", url: "https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/samsungtvplus_fr.m3u" },
  { id: "samsung_us", label: "Samsung TV Plus · USA", lang: "en", url: "https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/samsungtvplus_us.m3u" },
  { id: "samsung_all", label: "Samsung TV Plus · Toutes régions", lang: "en", url: "https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/samsungtvplus_all.m3u" },
  { id: "roku_all", label: "Roku Channel · All", lang: "en", url: "https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/roku_all.m3u" },
  { id: "tubi_all", label: "Tubi TV · All", lang: "en", url: "https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/tubi_all.m3u" },
  { id: "plex_fr", label: "Plex Live · France", lang: "fr", url: "https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/plex_fr.m3u" },
  { id: "plex_all", label: "Plex Live · Toutes régions", lang: "en", url: "https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/plex_all.m3u" },
];
let selectedFastPlatform = "plutotv_fr";
try {
  selectedFastPlatform = localStorage.getItem("prisme_fast_platform") || "plutotv_fr";
} catch {}

interface ActiveTask {
  id: string;
  label: string;
  color: string;
  pct: number;
  detail: string;
}
const loadingPacks = new Set<string>();
const activeTasks = new Map<string, ActiveTask>();
let verifyingAll = false;

function renderTasksDock() {
  const dock = document.getElementById("tasks-dock");
  if (!dock) return;
  if (activeTasks.size === 0) {
    dock.hidden = true;
    dock.innerHTML = "";
    return;
  }
  dock.hidden = false;
  dock.innerHTML = [...activeTasks.values()]
    .map(
      (t) => `
      <div class="task-pill" style="--task-accent:${t.color}">
        <div class="task-pill-top">
          <span class="task-hourglass" aria-hidden="true">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 22h14"/><path d="M5 2h14"/><path d="M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22"/><path d="M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2"/></svg>
          </span>
          <div class="task-pill-text">
            <strong>${escapeHtml(t.label)}</strong>
            <small>${escapeHtml(t.detail)}</small>
          </div>
          <span class="task-pill-pct tnum">${t.pct}%</span>
        </div>
        <div class="task-pill-bar"><i style="width:${t.pct}%"></i></div>
      </div>
    `,
    )
    .join("");
}

async function pruneDeadChannels() {
  if (customChannels.length === 0) return;
  verifyingAll = true;
  renderBouquetsList();
  const bar = document.getElementById("verify-bar");
  const fill = document.getElementById("verify-bar-fill");
  bar?.classList.add("on");
  if (fill) fill.style.width = "4%";
  if (m3uMsg) m3uMsg.textContent = `Vérification de ${customChannels.length} flux en cours…`;
  try {
    // Recent verdicts come from the health cache: a refresh only re-checks expired entries.
    const total = new Set(customChannels.map((c) => c.streamUrl)).size;
    const removed = await qualifyInBackground(customChannels, (done) => {
      if (fill) fill.style.width = `${Math.round((done / total) * 100)}%`;
      if (m3uMsg) m3uMsg.textContent = `Vérification : ${done} / ${total}…`;
    });
    if (m3uMsg) m3uMsg.textContent = `Terminé : ${customChannels.length} chaîne(s) conservée(s), ${removed} flux injouable(s) retiré(s).`;
    setTimeout(() => bar?.classList.remove("on"), 1200);
  } finally {
    verifyingAll = false;
    renderAll();
  }
}

function renderBouquetsList() {
  const box = document.getElementById("bouquets-list");
  if (!box) return;
  const counts = new Map<string, number>();
  for (const ch of customChannels) {
    const pid = inferPackId(ch);
    counts.set(pid, (counts.get(pid) || 0) + 1);
  }
  box.innerHTML = BOUQUETS.map((b) => {
    const n = counts.get(b.id) || 0;
    const isBusy = loadingPacks.has(b.id) || (verifyingAll && n > 0);
    const statusHtml = isBusy
      ? `<span class="pack-status loading"><svg class="spin" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg> ${n > 0 ? "Vérification…" : "Chargement…"}</span>`
      : n > 0
        ? `<span class="pack-status tnum"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg> ${n} chaîne${n > 1 ? "s" : ""}</span>`
        : `<span class="pack-status empty">Non importé</span>`;
    const dis = isBusy ? " disabled" : "";
    const btnsHtml = n > 0
      ? `<button class="apple-action" type="button" ${b.attr}${dis}><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg> Actualiser</button><button class="apple-action danger" type="button" data-clear-pack="${b.id}"${dis}><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg> Vider</button>`
      : `<button class="apple-action primary" type="button" ${b.attr}${dis}><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg> Ajouter</button>`;
    const submenuHtml = b.id === "music"
      ? `<div class="pack-submenu">
          <label for="plex-region-select">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>
            Source Plex
          </label>
          <select id="plex-region-select" class="pack-subselect" data-pack-sub="music" aria-label="Choisir la région Plex"${dis}>
            ${PLEX_REGIONS.map((r) => `<option value="${r.id}"${r.id === selectedPlexRegion ? " selected" : ""}>${r.label}</option>`).join("")}
          </select>
        </div>`
      : b.id === "fast"
        ? `<div class="pack-submenu">
            <label for="fast-platform-select">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
              Plateforme
            </label>
            <select id="fast-platform-select" class="pack-subselect" data-pack-sub="fast" aria-label="Choisir la plateforme FAST"${dis}>
              ${FAST_PLATFORMS.map((f) => `<option value="${f.id}"${f.id === selectedFastPlatform ? " selected" : ""}>${f.label}</option>`).join("")}
            </select>
          </div>`
        : "";
    return `
      <article class="apple-group pack-card" style="--pack-accent:${b.tint}">
        <div class="pack-card-head">
          <div class="pack-card-title">
            <span class="pack-icon" aria-hidden="true">${b.svg}</span>
            <div>
              <strong>${b.name}</strong>
              <span class="pack-meta">${b.sourcesLabel}</span>
            </div>
          </div>
          ${statusHtml}
        </div>
        <p class="pack-desc">${b.desc}</p>
        ${submenuHtml}
        <div class="pack-card-foot">
          ${btnsHtml}
        </div>
      </article>
    `;
  }).join("");
}

function renderCustomSources() {
  renderBouquetsList();
  const listEl = document.getElementById("custom-sources-list");
  if (!listEl) return;
  const items = allItems();
  const genresCount = new Set(items.flatMap((c) => c.genres)).size;
  const withLogoCount = items.filter((c) => Boolean(c.logo)).length;
  listEl.innerHTML = `
    <div class="health-stats tnum">
      <div class="health-stat"><b>${items.length}</b><span>Chaînes</span></div>
      <div class="health-stat"><b>${genresCount}</b><span>Catégories</span></div>
      <div class="health-stat"><b>${withLogoCount}</b><span>Avec logo</span></div>
    </div>
    <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px">
      <span style="font-size:0.82rem;color:var(--muted)">${items.length === 0 ? "Aucune chaîne chargée." : "Stocké localement dans votre navigateur."}</span>
      <div style="display:flex;gap:8px">
        <button class="apple-action" type="button" id="prune-dead-inline">Vérifier les flux</button>
        <button class="apple-action" type="button" id="clear-custom-btn">Tout vider</button>
      </div>
    </div>
  `;
  document.getElementById("prune-dead-inline")?.addEventListener("click", pruneDeadChannels);
  document.getElementById("clear-custom-btn")?.addEventListener("click", () => {
    customChannels = [];
    saveCustomChannels();
    renderAll();
  });
}

// ---------- Modern Apple TV+ / Netflix-style HLS Player ----------
const playerDialog = document.getElementById("player-dialog") as HTMLDialogElement;
const playerStage = document.getElementById("player-stage")!;
const videoEl = document.getElementById("video-el") as HTMLVideoElement;
const pTitle = document.getElementById("p-title")!;
const pSub = document.getElementById("p-sub")!;
const pLoading = document.getElementById("p-loading")!;
const pError = document.getElementById("p-error")!;
const pErrorMsg = document.getElementById("p-error-msg")!;
const pRetry = document.getElementById("p-retry")!;
const pPlayBtn = document.getElementById("p-play")!;
const pPlayCenter = document.getElementById("p-play-center")!;
const pPlayIcon = document.getElementById("p-play-icon")!;
const pPlayCenterIcon = document.getElementById("p-play-center-icon")!;
const pLiveBtn = document.getElementById("p-live-btn")!;
const pSeek = document.getElementById("p-seek") as HTMLInputElement;
const pTime = document.getElementById("p-time")!;
const pMute = document.getElementById("p-mute")!;
const pVolIcon = document.getElementById("p-vol-icon")!;
const pVol = document.getElementById("p-vol") as HTMLInputElement;
const pSpeed = document.getElementById("p-speed") as HTMLSelectElement;
const pQuality = document.getElementById("p-quality") as HTMLSelectElement;
const pAudio = document.getElementById("p-audio") as HTMLSelectElement;
const pAudioWrap = document.getElementById("p-audio-wrap")!;
const pSubs = document.getElementById("p-subs")!;
const pPip = document.getElementById("p-pip")!;
const pFs = document.getElementById("p-fs")!;
const pStatsBtn = document.getElementById("p-stats-btn")!;
const pStatsHud = document.getElementById("p-stats-hud")!;
const pPopover = document.getElementById("p-popover")!;
const pMenuBtn = document.getElementById("p-menu-btn")!;
const pRail = document.getElementById("p-rail")!;
const pRailList = document.getElementById("p-rail-list")!;

let hudTimer: number | null = null;
function showHud() {
  playerStage.classList.add("hud-visible");
  if (hudTimer) clearTimeout(hudTimer);
  hudTimer = window.setTimeout(() => {
    if (!videoEl.paused && !pPopover.classList.contains("on") && !pRail.classList.contains("on")) {
      playerStage.classList.remove("hud-visible");
    }
  }, 2800);
}
playerStage.addEventListener("mousemove", showHud);
playerStage.addEventListener("pointerdown", showHud);

const ICON_PLAY = `<path d="M8 5.5v13l11-6.5-11-6.5Z"/>`;
const ICON_PAUSE = `<path d="M7 5h3v14H7V5Zm7 0h3v14h-3V5Z"/>`;
const ICON_VOL_ON = `<path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>`;
const ICON_VOL_OFF = `<path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="m22 9-6 6M16 9l6 6"/>`;

function syncPlayIcons() {
  const path = videoEl.paused ? ICON_PLAY : ICON_PAUSE;
  pPlayIcon.innerHTML = path;
  pPlayCenterIcon.innerHTML = path;
  playerStage.classList.toggle("is-paused", videoEl.paused);
}

let hls: Hls | null = null;
let currentChannel: PrismeChannel | null = null;
let statsInterval: number | null = null;

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "00:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function updateStatsHud() {
  if (!currentChannel) return;
  const buf = videoEl.buffered.length ? videoEl.buffered.end(videoEl.buffered.length - 1) - videoEl.currentTime : 0;
  const level = hls && hls.currentLevel >= 0 ? hls.levels[hls.currentLevel] : null;
  const res = level ? `${level.height}p` : videoEl.videoHeight ? `${videoEl.videoHeight}p` : "Auto";
  const mbps = level ? `${(level.bitrate / 1_000_000).toFixed(2)} Mb/s` : "—";
  pStatsHud.innerHTML = `
    <div><strong>Prisme HLS</strong> · ${escapeHtml(currentChannel.streamSource)}</div>
    <div>Résolution : <strong>${res}</strong> (${mbps})</div>
    <div>Buffer : <strong>${Math.max(0, buf).toFixed(1)} s</strong> · Éco : <strong>${settings.dataSaver ? "ON" : "OFF"}</strong></div>
  `;
}

// Algorithme v6 (expérimental) seulement avec ?algo=v6 ; sinon hls.js par défaut, inchangé.
let v6: ReturnType<typeof preparerV6> | null = null;

function destroyPlayer() {
  if (statsInterval) {
    clearInterval(statsInterval);
    statsInterval = null;
  }
  v6?.destroy();
  v6 = null;
  if (hls) {
    hls.destroy();
    hls = null;
  }
  videoEl.pause();
  videoEl.removeAttribute("src");
  videoEl.load();
}

function renderPlayerRail() {
  const list = allItems().filter((ch) => ch.id === currentChannel?.id || !estMasquee(ch));
  pRailList.innerHTML = list
    .map(
      (ch) => `
    <button class="rail-ch ${currentChannel?.id === ch.id ? "active" : ""}" type="button" data-zap="${escapeHtml(ch.id)}">
      ${channelLogoHtml(ch)}
      <div style="min-width:0">
        <strong>${escapeHtml(ch.name)}</strong>
        <span>${escapeHtml(ch.nowPlaying)}</span>
      </div>
    </button>
  `,
    )
    .join("");
  pRailList.querySelectorAll<HTMLElement>("[data-zap]").forEach((btn) => {
    btn.addEventListener("click", () => openPlayer(btn.dataset.zap!));
  });
}

function openPlayer(channelId: string, fluxRestants?: string[]) {
  const ch = allItems().find((c) => c.id === channelId);
  if (!ch) return;
  // Flux alternatifs (même chaîne, même pays) : essayés dans l'ordre si le flux courant échoue.
  const streams = fluxRestants ?? ordonnerFlux(fluxDe(ch), healthCache, Date.now());
  const streamUrl = streams[0];
  const tryNext = () => streams.length > 1 && (openPlayer(channelId, streams.slice(1)), true);
  const reprise = reprendreLecture(streamUrl);
  stopHoverPreview();
  reserve.vider();
  clearTimeout(prechargeTimer);
  currentChannel = ch;
  pTitle.textContent = ch.name;
  pSub.textContent = `${ch.nowPlaying} · ${ch.genres.join(", ")}`;
  pLoading.classList.add("on");
  pError.classList.remove("on");
  pStatsHud.classList.toggle("on", settings.showStats);
  renderPlayerRail();

  if (!playerDialog.open) {
    playerDialog.showModal();
  }

  destroyPlayer();
  fluxCourant = streamUrl;
  premiereImage = false;
  pPopover.classList.remove("on");
  pRail.classList.remove("on");
  pQuality.innerHTML = `<option value="-1">Auto</option>`;
  pAudio.innerHTML = `<option value="0">Défaut</option>`;
  pAudioWrap.hidden = true;
  pSubs.hidden = true;
  showHud();

  const startPlay = () => {
    pLoading.classList.remove("on");
    if (settings.autoplay) {
      videoEl.play().catch(() => {});
    }
  };

  if (Hls.isSupported()) {
    const eco = settings.dataSaver || settings.quality === "eco";
    v6 = algoDepuisUrl(location.search) === "v6" ? preparerV6(Hls, { capKbps: eco ? PLAFOND_ECO_KBPS : null }) : null;
    const capLevel = eco && !v6 ? 0 : -1; // en v6, le plafond d'économie passe par le cœur
    const lecture = reprise ?? (v6
      // Le cœur v6 ne dépend pas des types hls.js (contexte de chargeur minimal) : conversion ici, au branchement.
      // Il gère lui-même son retard sur le direct.
      ? new Hls({ enableWorker: true, capLevelToPlayerSize: true, ...SANS_SOUS_TITRES_INTEGRES, ...(v6?.config as unknown as Partial<HlsConfig>) })
      : creerLecture());
    hls = lecture;

    const surManifeste = () => {
      const opts = [`<option value="-1">Auto</option>`];
      lecture.levels.forEach((lvl, idx) => {
        const label = lvl.height ? `${lvl.height}p` : `${Math.round(lvl.bitrate / 1000)} kbps`;
        opts.push(`<option value="${idx}">${label}</option>`);
      });
      pQuality.innerHTML = opts.join("");
      if (capLevel >= 0 && lecture.levels.length > 0) {
        lecture.currentLevel = 0;
        pQuality.value = "0";
      }
      startPlay();
    };
    const surPistesAudio = () => {
      if (lecture.audioTracks.length > 1) {
        pAudioWrap.hidden = false;
        pAudio.innerHTML = lecture.audioTracks
          .map((t, idx) => `<option value="${idx}">${escapeHtml(t.name || t.lang || `Piste ${idx + 1}`)}</option>`)
          .join("");
      }
    };
    const surSousTitres = () => {
      pSubs.hidden = lecture.subtitleTracks.length === 0;
      pSubs.classList.toggle("active", lecture.subtitleTrack >= 0); // une piste peut être activée par défaut par le flux
    };

    if (!reprise) lecture.loadSource(proxify(streamUrl));
    lecture.attachMedia(videoEl);
    v6?.attach(lecture, videoEl);
    lecture.on(Hls.Events.MANIFEST_PARSED, surManifeste);
    if (lecture.levels.length > 0) {
      // Lecture préparée : ces événements sont déjà passés.
      surManifeste();
      surPistesAudio();
      surSousTitres();
      lecture.startLoad(-1);
    }

    lecture.on(Hls.Events.AUDIO_TRACKS_UPDATED, surPistesAudio);
    lecture.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, surSousTitres);
    lecture.on(Hls.Events.SUBTITLE_TRACK_SWITCH, surSousTitres);

    lecture.on(Hls.Events.ERROR, (_e, data) => {
      if (!data.fatal || hls !== lecture) return;
      // Une coupure en cours de lecture ne prouve pas que la chaîne est morte.
      if (!premiereImage) noterSante(streamUrl, verdictErreur(data.details, data.response?.code), 2);
      if (tryNext()) return;
      pLoading.classList.remove("on");
      pError.classList.add("on");
      pErrorMsg.textContent = `Lecture interrompue (${data.details}).`;
    });
  } else if (videoEl.canPlayType("application/vnd.apple.mpegurl")) {
    videoEl.src = proxify(streamUrl);
    videoEl.addEventListener("loadedmetadata", startPlay, { once: true });
    videoEl.addEventListener(
      "error",
      () => {
        if (tryNext()) return;
        pLoading.classList.remove("on");
        pError.classList.add("on");
        pErrorMsg.textContent = "Impossible de charger ce flux vidéo.";
      },
      { once: true },
    );
  } else {
    pLoading.classList.remove("on");
    pError.classList.add("on");
    pErrorMsg.textContent = "Votre navigateur ne supporte pas le format HLS.";
  }

  statsInterval = window.setInterval(updateStatsHud, 1000);
}

// ---------- Préchargement de la chaîne suivante ----------
const PRECHARGE_APRES_MS = 8000; // lecture d'abord stabilisée
const PRECHARGE_BUFFER_MIN_S = 8;
const PRECHARGE_ESSAIS = 3;
let prechargeTimer: ReturnType<typeof setTimeout> | undefined;
let fluxCourant = "";
let premiereImage = false;
let sensZapping = 1;

function preparerVoisine(essais = PRECHARGE_ESSAIS) {
  if (!playerDialog.open || videoEl.paused || essais === 0) return;
  const { buffered, currentTime } = videoEl;
  const avance = buffered.length ? buffered.end(buffered.length - 1) - currentTime : 0;
  if (avance < PRECHARGE_BUFFER_MIN_S) return; // réseau juste : tout pour la chaîne regardée
  const ch = voisine(sensZapping);
  if (ch) preparer(ordonnerFlux(fluxDe(ch), healthCache, Date.now())[0], () => preparerVoisine(essais - 1));
}

videoEl.addEventListener("playing", () => {
  if (!premiereImage && fluxCourant) {
    premiereImage = true;
    noterSante(fluxCourant, "ok");
  }
  clearTimeout(prechargeTimer);
  prechargeTimer = setTimeout(() => preparerVoisine(), PRECHARGE_APRES_MS);
});

/** Chaîne visible la plus proche dans ce sens, même si la chaîne courante vient d'être masquée. */
function voisine(sens: number): PrismeChannel | null {
  const list = allItems();
  const idx = list.findIndex((c) => c.id === currentChannel?.id);
  if (idx < 0) return null;
  for (let pas = 1; pas < list.length; pas++) {
    const ch = list[(idx + sens * pas + list.length * pas) % list.length];
    if (!estMasquee(ch)) return ch;
  }
  return null;
}

function zapChannel(delta: number) {
  sensZapping = delta < 0 ? -1 : 1;
  const ch = voisine(sensZapping);
  if (ch) openPlayer(ch.id);
}

// Player controls wiring
let flashTimer: number | null = null;
function flashCenter() {
  playerStage.classList.add("center-flash");
  if (flashTimer) clearTimeout(flashTimer);
  flashTimer = window.setTimeout(() => {
    playerStage.classList.remove("center-flash");
  }, 650);
}

function togglePlay() {
  if (videoEl.paused) videoEl.play().catch(() => {});
  else videoEl.pause();
  flashCenter();
}
pPlayBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  togglePlay();
});
pPlayCenter.addEventListener("click", (e) => {
  e.stopPropagation();
  togglePlay();
});
document.getElementById("video-wrap")!.addEventListener("click", (e) => {
  if ((e.target as HTMLElement).closest(".player-overlay-state")) return;
  if (pPopover.classList.contains("on")) {
    pPopover.classList.remove("on");
    return;
  }
  togglePlay();
  showHud();
});
document.getElementById("video-wrap")!.addEventListener("dblclick", () => pFs.click());

videoEl.addEventListener("play", () => {
  syncPlayIcons();
  pLoading.classList.remove("on");
  showHud();
});
videoEl.addEventListener("pause", syncPlayIcons);
videoEl.addEventListener("waiting", () => pLoading.classList.add("on"));
videoEl.addEventListener("playing", () => pLoading.classList.remove("on"));

videoEl.addEventListener("timeupdate", () => {
  const dur = videoEl.duration;
  if (Number.isFinite(dur) && dur > 0) {
    pSeek.value = String((videoEl.currentTime / dur) * 100);
    pTime.textContent = `${formatTime(videoEl.currentTime)} / ${formatTime(dur)}`;
  } else {
    pTime.textContent = `${formatTime(videoEl.currentTime)} · DIRECT`;
  }
});

pSeek.addEventListener("input", () => {
  const dur = videoEl.duration;
  if (Number.isFinite(dur) && dur > 0) {
    videoEl.currentTime = (Number(pSeek.value) / 100) * dur;
  }
});

document.getElementById("p-back10")!.addEventListener("click", () => {
  videoEl.currentTime = Math.max(0, videoEl.currentTime - 10);
});
document.getElementById("p-fwd10")!.addEventListener("click", () => {
  videoEl.currentTime = videoEl.currentTime + 10;
});
pLiveBtn.addEventListener("click", () => {
  if (hls && hls.liveSyncPosition) {
    videoEl.currentTime = hls.liveSyncPosition;
  } else if (Number.isFinite(videoEl.duration)) {
    videoEl.currentTime = Math.max(0, videoEl.duration - 2);
  }
});

pMute.addEventListener("click", () => {
  videoEl.muted = !videoEl.muted;
  pVolIcon.innerHTML = videoEl.muted ? ICON_VOL_OFF : ICON_VOL_ON;
});
pVol.addEventListener("input", () => {
  videoEl.volume = Number(pVol.value);
  videoEl.muted = videoEl.volume === 0;
  pVolIcon.innerHTML = videoEl.muted ? ICON_VOL_OFF : ICON_VOL_ON;
});
pSpeed.addEventListener("change", () => {
  videoEl.playbackRate = Number(pSpeed.value);
});
pQuality.addEventListener("change", () => {
  if (hls) hls.currentLevel = Number(pQuality.value);
});
pAudio.addEventListener("change", () => {
  if (hls) hls.audioTrack = Number(pAudio.value);
});
pSubs.addEventListener("click", () => {
  if (!hls || hls.subtitleTracks.length === 0) return;
  hls.subtitleTrack = hls.subtitleTrack >= 0 ? -1 : 0;
  pSubs.classList.toggle("active", hls.subtitleTrack >= 0);
});
pPip.addEventListener("click", () => {
  if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {});
  else videoEl.requestPictureInPicture?.().catch(() => {});
});
pFs.addEventListener("click", () => {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else playerStage.requestFullscreen?.().catch(() => {});
});
pStatsBtn.addEventListener("click", () => {
  const on = pStatsHud.classList.toggle("on");
  pStatsBtn.classList.toggle("active", on);
});
pMenuBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  pPopover.classList.toggle("on");
  showHud();
});
pPopover.addEventListener("click", (e) => e.stopPropagation());
playerStage.addEventListener("click", () => pPopover.classList.remove("on"));
document.getElementById("p-rail-toggle")!.addEventListener("click", () => pRail.classList.toggle("on"));
document.getElementById("p-rail-close")!.addEventListener("click", () => pRail.classList.remove("on"));
document.getElementById("p-prev-ch")!.addEventListener("click", () => zapChannel(-1));
document.getElementById("p-next-ch")!.addEventListener("click", () => zapChannel(1));
pRetry.addEventListener("click", () => currentChannel && openPlayer(currentChannel.id));
document.getElementById("p-remove-ch")?.addEventListener("click", () => {
  if (!currentChannel) return;
  const id = currentChannel.id;
  customChannels = customChannels.filter((c) => c.id !== id);
  saveCustomChannels();
  playerDialog.close();
  renderAll();
});
document.getElementById("prune-dead-btn")?.addEventListener("click", pruneDeadChannels);
document.getElementById("p-close")!.addEventListener("click", () => playerDialog.close());

playerDialog.addEventListener("close", () => {
  destroyPlayer();
  clearTimeout(prechargeTimer);
  reserve.vider();
  renderAll(); // la lecture a pu révéler des chaînes mortes
  planifierVerification();
});

// Keyboard shortcuts inside player
playerDialog.addEventListener("keydown", (e) => {
  if (["INPUT", "SELECT", "TEXTAREA"].includes((e.target as HTMLElement).tagName)) return;
  if (e.key === " " || e.key.toLowerCase() === "k") {
    e.preventDefault();
    pPlayBtn.click();
  } else if (e.key.toLowerCase() === "m") {
    pMute.click();
  } else if (e.key.toLowerCase() === "f") {
    pFs.click();
  } else if (e.key === "ArrowLeft" || e.key.toLowerCase() === "j") {
    videoEl.currentTime = Math.max(0, videoEl.currentTime - 10);
  } else if (e.key === "ArrowRight" || e.key.toLowerCase() === "l") {
    videoEl.currentTime += 10;
  } else if (e.key.toLowerCase() === "n") {
    zapChannel(1);
  } else if (e.key.toLowerCase() === "p") {
    zapChannel(-1);
  } else if (e.key.toLowerCase() === "i") {
    pStatsBtn.click();
  }
});

// ---------- Settings Dialog (<dialog closedby="any"> + fallback) ----------
const settingsDialog = document.getElementById("settings-dialog") as HTMLDialogElement;
const sQuality = document.getElementById("s-quality") as HTMLSelectElement;
const sDataSaver = document.getElementById("s-datasaver") as HTMLInputElement;
const sHover = document.getElementById("s-hover") as HTMLInputElement;
const sStats = document.getElementById("s-stats") as HTMLInputElement;
const sAutoplay = document.getElementById("s-autoplay") as HTMLInputElement;
const sUnavailable = document.getElementById("s-unavailable") as HTMLInputElement;
const sLangs = [...document.querySelectorAll<HTMLInputElement>("[data-set-lang]")];

function syncSettingsUi() {
  sQuality.value = settings.quality;
  sDataSaver.checked = settings.dataSaver;
  sHover.checked = settings.hoverPreview;
  sStats.checked = settings.showStats;
  sAutoplay.checked = settings.autoplay;
  sUnavailable.checked = settings.showUnavailable;
  sLangs.forEach((cb) => (cb.checked = settings.languages.includes(cb.dataset.setLang!)));
}

document.getElementById("open-settings")?.addEventListener("click", () => {
  syncSettingsUi();
  settingsDialog.showModal();
});
document.getElementById("open-settings-mobile")?.addEventListener("click", () => {
  closeMobileDrawer();
  syncSettingsUi();
  settingsDialog.showModal();
});
document.getElementById("close-settings")?.addEventListener("click", () => settingsDialog.close());

// Fallback for browsers without closedby="any" (per light-dismiss-a-dialog guide)
if (!("closedBy" in HTMLDialogElement.prototype)) {
  [settingsDialog, playerDialog].forEach((dlg) => {
    let pressedOutside = false;
    dlg.addEventListener("pointerdown", (e) => {
      const r = dlg.getBoundingClientRect();
      pressedOutside = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    });
    dlg.addEventListener("pointerup", (e) => {
      const r = dlg.getBoundingClientRect();
      const upOutside = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      if (pressedOutside && upOutside) dlg.close();
    });
  });
}

sQuality.addEventListener("change", () => {
  settings.quality = sQuality.value as Settings["quality"];
  saveSettings();
});
sDataSaver.addEventListener("change", () => {
  settings.dataSaver = sDataSaver.checked;
  saveSettings();
});
sHover.addEventListener("change", () => {
  settings.hoverPreview = sHover.checked;
  saveSettings();
});
sStats.addEventListener("change", () => {
  settings.showStats = sStats.checked;
  saveSettings();
});
sAutoplay.addEventListener("change", () => {
  settings.autoplay = sAutoplay.checked;
  saveSettings();
});
sUnavailable.addEventListener("change", () => {
  settings.showUnavailable = sUnavailable.checked;
  saveSettings();
  renderAll();
});
sLangs.forEach((cb) =>
  cb.addEventListener("change", () => {
    settings.languages = sLangs.filter((c) => c.checked).map((c) => c.dataset.setLang!);
    saveSettings();
    renderAll();
  }),
);

// ---------- Mobile Navigation Drawer (<dialog> scroll-snap pattern) ----------
const drawer = document.getElementById("mobile-drawer") as HTMLDialogElement;
const openDrawerBtn = document.getElementById("drawer-open")!;
const closeDrawerBtn = document.getElementById("drawer-close")!;
const drawerScroller = drawer.querySelector<HTMLElement>(".Drawer-scroller")!;
const drawerSheet = drawer.querySelector<HTMLElement>(".Drawer-sheet")!;

async function openMobileDrawer() {
  drawer.showModal();
  if (!CSS.supports("scroll-initial-target", "nearest")) {
    drawerScroller.scrollTo({ left: drawerScroller.offsetWidth, behavior: "instant" as ScrollBehavior });
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  }
  drawerScroller.scrollTo({ left: 0, behavior: "auto" });
}
function closeMobileDrawer() {
  if (!drawer.open) return;
  drawerScroller.scrollTo({ left: drawerScroller.offsetWidth, behavior: "auto" });
}

if (!CSS.supports("animation-timeline: scroll()")) {
  drawerScroller.addEventListener("scroll", () => {
    const ratio = 1 - drawerScroller.scrollLeft / Math.max(1, drawerSheet.offsetWidth);
    drawer.style.setProperty("--drawer-backdrop", String(Math.max(0, Math.min(1, ratio))));
  });
}
const visibleThreshold = 1 / Math.max(320, window.innerWidth);
new IntersectionObserver(
  (entries) => {
    const entry = entries.at(-1);
    if (!entry) return;
    if (entry.intersectionRatio < visibleThreshold && drawer.open) {
      drawer.close();
      openDrawerBtn.setAttribute("aria-expanded", "false");
    }
    if (entry.intersectionRatio === 1) {
      openDrawerBtn.setAttribute("aria-expanded", "true");
    }
  },
  { root: drawer, threshold: [visibleThreshold, 1] },
).observe(drawerSheet);

openDrawerBtn.addEventListener("click", openMobileDrawer);
closeDrawerBtn.addEventListener("click", closeMobileDrawer);
drawer.addEventListener("click", (e) => {
  if (!drawerSheet.contains(e.target as Node)) closeMobileDrawer();
});
drawer.addEventListener("cancel", (e) => {
  if (e.cancelable) {
    e.preventDefault();
    closeMobileDrawer();
  }
});

// ---------- Global Event Delegation (Nav, Genres, Fav, Play, Search, M3U) ----------
const VALID_TABS: TabId[] = ["home", "tv", "vod", "films", "animes", "favorites", "sources"];

function setTab(tab: TabId, genre = "Tous") {
  const safeTab: TabId = VALID_TABS.includes(tab) ? tab : "home";
  activeTab = safeTab;
  activeGenre = genre;
  navGenreLocked = genre !== "Tous";
  try {
    sessionStorage.setItem("prisme_active_tab", safeTab);
  } catch {}
  const nextHash = safeTab === "home" ? "" : `#${safeTab}`;
  if (location.hash !== nextHash) {
    history.replaceState(null, "", `${location.pathname}${location.search}${nextHash}`);
  }
  document.querySelectorAll<HTMLElement>("[data-tab]").forEach((btn) => {
    const btnGenre = btn.dataset.tabGenre || "Tous";
    const isMatch = btn.dataset.tab === safeTab && btnGenre === activeGenre;
    btn.setAttribute("aria-current", isMatch ? "page" : "false");
  });
  closeMobileDrawer();
  renderAll();
}

document.addEventListener("click", (e) => {
  const target = e.target as HTMLElement;
  const tabBtn = target.closest<HTMLElement>("[data-tab]");
  if (tabBtn) {
    setTab(tabBtn.dataset.tab as TabId, tabBtn.dataset.tabGenre || "Tous");
    return;
  }
  const genreBtn = target.closest<HTMLElement>("[data-genre]");
  if (genreBtn) {
    activeGenre = genreBtn.dataset.genre!;
    renderAll();
    return;
  }
  const favBtn = target.closest<HTMLElement>("[data-fav]");
  if (favBtn) {
    e.stopPropagation();
    const id = favBtn.dataset.fav!;
    if (favorites.has(id)) favorites.delete(id);
    else favorites.add(id);
    localStorage.setItem(STORAGE_FAVS, JSON.stringify([...favorites]));
    renderFeatured();
    renderCards();
    return;
  }
  const playBtn = target.closest<HTMLElement>("[data-play]");
  if (playBtn) {
    openPlayer(playBtn.dataset.play!);
    return;
  }
  const packBtn = target.closest<HTMLElement>("[data-preset-pack]");
  if (packBtn) {
    loadPackById(packBtn.dataset.presetPack!);
    return;
  }
  const singlePresetBtn = target.closest<HTMLElement>("[data-preset]");
  if (singlePresetBtn) {
    const found = PRESET_SOURCES.find((p) => p.id === singlePresetBtn.dataset.preset);
    if (found) loadPresetM3u(found.url, found.meta, found.limit);
    return;
  }
  const presetBtn = target.closest<HTMLElement>("[data-preset-m3u]");
  if (presetBtn) {
    const url = presetBtn.dataset.presetM3u!;
    const found = PRESET_SOURCES.find((p) => p.url === url);
    loadPresetM3u(url, found?.meta, found?.limit ?? 50);
    return;
  }
  if (target.closest("[data-load-all-presets]")) {
    loadAllPresets();
  }
});

document.addEventListener("change", (e) => {
  const sel = (e.target as HTMLElement).closest<HTMLSelectElement>("[data-pack-sub]");
  if (!sel) return;
  if (sel.dataset.packSub === "music") {
    selectedPlexRegion = sel.value || "all";
    try { localStorage.setItem("prisme_plex_region", selectedPlexRegion); } catch {}
  } else if (sel.dataset.packSub === "fast") {
    selectedFastPlatform = sel.value || "plutotv_fr";
    try { localStorage.setItem("prisme_fast_platform", selectedFastPlatform); } catch {}
  }
});

langSelect.addEventListener("change", () => {
  activeLang = langSelect.value;
  renderAll();
});

let searchTimer: ReturnType<typeof setTimeout> | undefined;
searchInput.addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    searchQuery = searchInput.value;
    renderFeatured();
    renderCards();
  }, 150);
});

document.addEventListener("keydown", (e) => {
  if ((e.key === "/" || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k")) && document.activeElement !== searchInput && !playerDialog.open && !settingsDialog.open) {
    e.preventDefault();
    searchInput.focus();
  }
});

// M3U / HLS import form
const m3uForm = document.getElementById("m3u-form") as HTMLFormElement | null;
const m3uUrlInput = document.getElementById("m3u-url") as HTMLInputElement | null;
const m3uFileInput = document.getElementById("m3u-file") as HTMLInputElement | null;
const m3uMsg = document.getElementById("m3u-msg");

m3uForm?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const url = m3uUrlInput?.value.trim();
  if (!url) return;
  if (url.includes(".m3u8")) {
    const added: PrismeChannel = {
      id: `hls-${Date.now()}`,
      name: "Flux HLS personnalisé",
      mono: "HL",
      color: "#1B1B22",
      accent: "#FF6A2B",
      country: "WEB",
      languages: ["fr"],
      genres: ["Généraliste"],
      kind: "tv",
      poster: "/genres/genre_generaliste.webp",
      streamUrl: url,
      streamSource: "URL HLS personnalisée",
      nowPlaying: url,
      next: "Flux direct",
      quality: "HLS",
      epgProgress: 100,
    };
    customChannels = [added, ...customChannels];
    saveCustomChannels();
    if (m3uMsg) m3uMsg.textContent = "Flux HLS ajouté !";
    m3uUrlInput!.value = "";
    renderAll();
    return;
  }
  try {
    const res = await fetch(url);
    const txt = await res.text();
    const parsed = parseM3u(txt);
    if (parsed.length === 0) {
      if (m3uMsg) m3uMsg.textContent = "Aucune chaîne trouvée dans cette playlist.";
      return;
    }
    customChannels = [...parsed, ...customChannels];
    saveCustomChannels();
    if (m3uMsg) m3uMsg.textContent = `${parsed.length} chaîne(s) importée(s).`;
    m3uUrlInput!.value = "";
    renderAll();
  } catch {
    if (m3uMsg) m3uMsg.textContent = "Impossible de récupérer l'URL (CORS ou réseau). Utilisez un fichier .m3u local.";
  }
});

m3uFileInput?.addEventListener("change", async () => {
  const file = m3uFileInput.files?.[0];
  if (!file) return;
  const txt = await file.text();
  const parsed = parseM3u(txt);
  customChannels = [...parsed, ...customChannels];
  saveCustomChannels();
  if (m3uMsg) m3uMsg.textContent = `${parsed.length} chaîne(s) importée(s) depuis ${file.name}.`;
  renderAll();
});

const SPORTS_URLS = [
  "https://cdn.jsdelivr.net/gh/streamline-iptv/iptv-playlists@dist/categories/sports.m3u",
  "https://iptv-org.github.io/iptv/categories/sports.m3u",
  "https://nexonic-technologies.github.io/nexonic-iptv/playlists/categories/sports.m3u",
  "https://raw.githubusercontent.com/freecasthub/public-iptv/main/sports.m3u",
  "https://doubo.tv/m3u/topics/football.m3u",
];

const ANIME_URLS = [
  "https://doubo.tv/m3u/topics/cartoons.m3u",
  "https://nexonic-technologies.github.io/nexonic-iptv/playlists/categories/kids.m3u",
  "https://iptv-org.github.io/iptv/categories/animation.m3u",
  "https://iptv-org.github.io/iptv/categories/kids.m3u",
];

const TECH_URLS = [
  "https://doubo.tv/m3u/topics/ai-tech.m3u",
  "https://iptv-org.github.io/iptv/categories/science.m3u",
  "https://cdn.jsdelivr.net/gh/streamline-iptv/iptv-playlists@dist/categories/science.m3u",
];

const DOCS_URLS = [
  "https://iptv-org.github.io/iptv/categories/documentary.m3u",
  "https://nexonic-technologies.github.io/nexonic-iptv/playlists/categories/documentary.m3u",
  "https://cdn.jsdelivr.net/gh/streamline-iptv/iptv-playlists@dist/categories/documentary.m3u",
  "https://doubo.tv/m3u/topics/documentaries.m3u",
  "https://nexonic-technologies.github.io/nexonic-iptv/playlists/media/documentary.m3u",
];

const MOVIES_URLS = [
  "https://doubo.tv/m3u/topics/movies.m3u",
  "https://raw.githubusercontent.com/Free-TV/IPTV/master/playlists/playlist_zz_movies.m3u8",
  "https://dearbulut.github.io/iptv/playlists/vod/movies.m3u",
  "https://nexonic-technologies.github.io/nexonic-iptv/playlists/vod/movies.m3u",
  "https://nexonic-technologies.github.io/nexonic-iptv/playlists/vod/series.m3u",
];

const BOUQUETS: { id: string; tint: string; sourcesLabel: string; svg: string; name: string; desc: string; attr: string }[] = [
  {
    id: "freetv",
    tint: "#FF6A2B",
    sourcesLabel: "Sélection vérifiée",
    svg: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="7" width="20" height="15" rx="2" ry="2"/><polyline points="17 2 12 7 7 2"/></svg>`,
    name: "Free-TV (Sélection stable)",
    desc: "Cameroun, France, UK, US · flux stables sans liens morts",
    attr: 'data-preset-pack="freetv"',
  },
  {
    id: "sports",
    tint: "#34D399",
    sourcesLabel: "Pack 5 sources",
    svg: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/></svg>`,
    name: "Sports",
    desc: "streamline, iptv-org, Nexonic, FreeCastHub, Doubo Football",
    attr: 'data-preset-pack="sports"',
  },
  {
    id: "cgtn",
    tint: "#F87171",
    sourcesLabel: "1080p · Direct",
    svg: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>`,
    name: "CGTN Français",
    desc: "Chaîne chinoise d'information internationale en français",
    attr: 'data-preset="cgtn-fr"',
  },
  {
    id: "tech",
    tint: "#60A5FA",
    sourcesLabel: "Pack 3 sources",
    svg: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><line x1="9" y1="1" x2="9" y2="4"/><line x1="15" y1="1" x2="15" y2="4"/><line x1="9" y1="20" x2="9" y2="23"/><line x1="15" y1="20" x2="15" y2="23"/><line x1="20" y1="9" x2="23" y2="9"/><line x1="20" y1="14" x2="23" y2="14"/><line x1="1" y1="9" x2="4" y2="9"/><line x1="1" y1="14" x2="4" y2="14"/></svg>`,
    name: "Tech & Science",
    desc: "Doubo AI/Tech, iptv-org & streamline science · dédoublonné",
    attr: 'data-preset-pack="tech"',
  },
  {
    id: "docs",
    tint: "#FBBF24",
    sourcesLabel: "Pack 5 sources",
    svg: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/></svg>`,
    name: "Documentaires",
    desc: "iptv-org, Nexonic (Live + VOD), streamline, Doubo · dédoublonné",
    attr: 'data-preset-pack="docs"',
  },
  {
    id: "movies",
    tint: "#A78BFA",
    sourcesLabel: "Pack 4 sources",
    svg: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="2" width="20" height="20" rx="2.18" ry="2.18"/><line x1="7" y1="2" x2="7" y2="22"/><line x1="17" y1="2" x2="17" y2="22"/><line x1="2" y1="12" x2="22" y2="12"/><line x1="2" y1="7" x2="7" y2="7"/><line x1="2" y1="17" x2="7" y2="17"/><line x1="17" y1="17" x2="22" y2="17"/><line x1="17" y1="7" x2="22" y2="7"/></svg>`,
    name: "Films",
    desc: "Doubo, Free-TV, Dearbulut, Nexonic Films VOD · dédoublonné",
    attr: 'data-preset-pack="movies"',
  },
  {
    id: "series",
    tint: "#FB923C",
    sourcesLabel: "Pack 7 sources",
    svg: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20.2 6 3 11l-.9-2.4c-.3-1.1.3-2.2 1.3-2.5l13.5-4c1.1-.3 2.2.3 2.5 1.3Z"/><path d="m6.2 5.3 3.1 3.9"/><path d="m12.4 3.4 3.1 4"/><path d="M3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg>`,
    name: "Séries & Télénovelas",
    desc: "streamline, Nexonic, Doubo, Pluto, BelmY FTA, Pluto Col, iptv-org",
    attr: 'data-preset-pack="series"',
  },
  {
    id: "anime",
    tint: "#F472B6",
    sourcesLabel: "Pack 4 sources",
    svg: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/><path d="M5 3v4"/><path d="M19 17v4"/><path d="M3 5h4"/><path d="M17 19h4"/></svg>`,
    name: "Animés & Jeunesse",
    desc: "Doubo, Nexonic, iptv-org animation & kids · dédoublonné",
    attr: 'data-preset-pack="anime"',
  },
  {
    id: "music",
    tint: "#14B8A6",
    sourcesLabel: "Pack 3 sources + Plex",
    svg: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>`,
    name: "Chaînes musicales",
    desc: "streamline Music, Pluto US & Plex (région au choix ci-dessous)",
    attr: 'data-preset-pack="music"',
  },
  {
    id: "fast",
    tint: "#38BDF8",
    sourcesLabel: "Pluto · Samsung · Roku · Tubi · Plex",
    svg: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>`,
    name: "Plateformes FAST (TV + VOD)",
    desc: "BuddyChewChew · Pluto TV, Samsung TV+, Roku, Tubi & Plex avec EPG",
    attr: 'data-preset-pack="fast"',
  },
];

function inferPackId(ch: PrismeChannel): string {
  if (ch.packId) return ch.packId;
  const c = (ch.country || "").toUpperCase();
  if (c.startsWith("FAST-")) return "fast";
  if (c.startsWith("SPORT") || c === "FREECAST" || (c === "NEXONIC" && ch.genres?.includes("Sport"))) return "sports";
  if (c === "CN-FR" || /cgtn/i.test(ch.name)) return "cgtn";
  if (c === "TECH" || c.startsWith("SCI-")) return "tech";
  if (c.startsWith("DOCS-")) return "docs";
  if (c.startsWith("MOV-") || c === "VOD") return "movies";
  if (c.startsWith("SER-") || c === "TV") return "series";
  if (c.startsWith("MUS-") || c.startsWith("PLEX-")) return "music";
  if (c === "DOUBO" || c.startsWith("ANI") || c === "KIDS-ORG" || (c === "NEXONIC" && ch.kind === "animes")) return "anime";
  if (c === "WEB" || ch.streamSource?.includes("personnalisée")) return "custom";
  return "freetv";
}

function clearPack(packId: string) {
  const before = customChannels.length;
  customChannels = customChannels.filter((ch) => inferPackId(ch) !== packId);
  const removed = before - customChannels.length;
  saveCustomChannels();
  const label = BOUQUETS.find((b) => b.id === packId)?.name ?? packId;
  if (m3uMsg) m3uMsg.textContent = `${removed} chaîne(s) retirée(s) du bouquet ${label}.`;
  renderAll();
}

const PRESET_SOURCES: { id: string; url: string; meta: PresetMeta; limit: number }[] = [
  { id: "freetv", url: "https://raw.githubusercontent.com/Free-TV/IPTV/master/playlist.m3u8", meta: { packId: "freetv", freeTvFilter: true, country: "FREE-TV" }, limit: 500 },
  { id: "sports-sl", url: SPORTS_URLS[0], meta: { packId: "sports", languages: ["en", "fr"], country: "SPORT", forceGenre: "Sport", forceKind: "tv" }, limit: 500 },
  { id: "sports-org", url: SPORTS_URLS[1], meta: { packId: "sports", languages: ["en", "fr"], country: "SPORT-ORG", forceGenre: "Sport", forceKind: "tv" }, limit: 500 },
  { id: "sports-nex", url: SPORTS_URLS[2], meta: { packId: "sports", languages: ["en", "fr"], country: "NEXONIC", forceGenre: "Sport", forceKind: "tv" }, limit: 500 },
  { id: "sports-fch", url: SPORTS_URLS[3], meta: { packId: "sports", languages: ["en", "fr"], country: "FREECAST", forceGenre: "Sport", forceKind: "tv" }, limit: 500 },
  { id: "sports-doubo", url: SPORTS_URLS[4], meta: { packId: "sports", languages: ["en", "fr"], country: "SPORT-DB", forceGenre: "Sport", forceKind: "tv" }, limit: 500 },
  { id: "anime-doubo", url: ANIME_URLS[0], meta: { packId: "anime", languages: ["en", "fr"], country: "DOUBO", forceGenre: "Animés", forceKind: "animes" }, limit: 500 },
  { id: "anime-nex", url: ANIME_URLS[1], meta: { packId: "anime", languages: ["en", "fr"], country: "NEXONIC", forceGenre: "Animés", forceKind: "animes" }, limit: 500 },
  { id: "anime-org", url: ANIME_URLS[2], meta: { packId: "anime", languages: ["en", "fr"], country: "ANI-ORG", forceGenre: "Animés", forceKind: "animes" }, limit: 500 },
  { id: "anime-kids", url: ANIME_URLS[3], meta: { packId: "anime", languages: ["en", "fr"], country: "KIDS-ORG", forceGenre: "Animés", forceKind: "animes" }, limit: 500 },
  { id: "tech-doubo", url: TECH_URLS[0], meta: { packId: "tech", languages: ["en", "fr"], country: "TECH", forceGenre: "Tech & Science", forceKind: "tv" }, limit: 500 },
  { id: "tech-org", url: TECH_URLS[1], meta: { packId: "tech", languages: ["en", "fr"], country: "SCI-ORG", forceGenre: "Tech & Science", forceKind: "tv" }, limit: 500 },
  { id: "tech-sl", url: TECH_URLS[2], meta: { packId: "tech", languages: ["en", "fr"], country: "SCI-SL", forceGenre: "Tech & Science", forceKind: "tv" }, limit: 500 },
  { id: "docs-org", url: DOCS_URLS[0], meta: { packId: "docs", languages: ["en", "fr"], country: "DOCS-ORG", forceGenre: "Docs", forceKind: "tv" }, limit: 500 },
  { id: "docs-nex", url: DOCS_URLS[1], meta: { packId: "docs", languages: ["en", "fr"], country: "DOCS-NEX", forceGenre: "Docs", forceKind: "tv" }, limit: 500 },
  { id: "docs-sl", url: DOCS_URLS[2], meta: { packId: "docs", languages: ["en", "fr"], country: "DOCS-SL", forceGenre: "Docs", forceKind: "tv" }, limit: 500 },
  { id: "docs-doubo", url: DOCS_URLS[3], meta: { packId: "docs", languages: ["en", "fr"], country: "DOCS-DB", forceGenre: "Docs", forceKind: "tv" }, limit: 500 },
  { id: "docs-vod", url: DOCS_URLS[4], meta: { packId: "docs", languages: ["en", "fr"], country: "DOCS-VOD", forceGenre: "Docs", forceKind: "films" }, limit: 500 },
  { id: "movies-doubo", url: MOVIES_URLS[0], meta: { packId: "movies", languages: ["en", "fr"], country: "MOV-DB", forceGenre: "Films", forceKind: "films" }, limit: 500 },
  { id: "movies-freetv", url: MOVIES_URLS[1], meta: { packId: "movies", languages: ["en", "fr"], country: "MOV-FTV", forceGenre: "Films", forceKind: "films" }, limit: 500 },
  { id: "movies-dear", url: MOVIES_URLS[2], meta: { packId: "movies", languages: ["en", "fr"], country: "MOV-VOD", forceGenre: "Films", forceKind: "films" }, limit: 500 },
  { id: "movies-nex", url: MOVIES_URLS[3], meta: { packId: "movies", languages: ["en", "fr"], country: "MOV-NEX", forceGenre: "Films", forceKind: "films" }, limit: 500 },
  { id: "series-sl", url: "https://cdn.jsdelivr.net/gh/streamline-iptv/iptv-playlists@dist/categories/series.m3u", meta: { packId: "series", languages: ["en", "fr"], country: "SER-SL", forceGenre: "Séries & Télénovelas", forceKind: "tv" }, limit: 500 },
  { id: "series-nex", url: MOVIES_URLS[4], meta: { packId: "series", languages: ["en", "fr"], country: "SER-VOD", forceGenre: "Séries & Télénovelas", forceKind: "films" }, limit: 500 },
  { id: "series-doubo", url: "https://doubo.tv/m3u/topics/asian-dramas.m3u", meta: { packId: "series", languages: ["en", "fr"], country: "SER-DB", forceGenre: "Séries & Télénovelas", forceKind: "films" }, limit: 500 },
  { id: "series-pluto", url: "https://github.com/iprtl/m3u/raw/live/Pluto.m3u", meta: { packId: "series", languages: ["en", "fr"], country: "SER-PLT", forceGenre: "Séries & Télénovelas", forceKind: "tv" }, limit: 500 },
  { id: "series-belmy", url: "https://raw.githubusercontent.com/BelmY/lista-canales-FTA-m3u/main/canales_v2_con_logos.m3u", meta: { packId: "series", languages: ["en", "fr"], country: "SER-FTA", forceGenre: "Séries & Télénovelas", forceKind: "tv" }, limit: 500 },
  { id: "series-col", url: "https://raw.githubusercontent.com/jarecot/pluto-tv-col/main/playlist.m3u", meta: { packId: "series", languages: ["en", "fr"], country: "SER-COL", forceGenre: "Séries & Télénovelas", forceKind: "tv" }, limit: 500 },
  { id: "cgtn-fr", url: "https://iptv-org.github.io/iptv/languages/fra.m3u", meta: { packId: "cgtn", languages: ["fr"], country: "CN-FR", forceGenre: "Info", forceKind: "tv", nameFilter: /cgtn/i }, limit: 50 },
  { id: "cm", url: "https://iptv-org.github.io/iptv/countries/cm.m3u", meta: { packId: "freetv", languages: ["fr", "en"], country: "CM" }, limit: 500 },
  { id: "fr", url: "https://iptv-org.github.io/iptv/countries/fr.m3u", meta: { packId: "freetv", languages: ["fr"], country: "FR" }, limit: 500 },
  { id: "fra", url: "https://iptv-org.github.io/iptv/languages/fra.m3u", meta: { packId: "freetv", languages: ["fr"], country: "FRA" }, limit: 500 },
  { id: "uk", url: "https://iptv-org.github.io/iptv/countries/uk.m3u", meta: { packId: "freetv", languages: ["en"], country: "UK" }, limit: 500 },
  { id: "us", url: "https://iptv-org.github.io/iptv/countries/us.m3u", meta: { packId: "freetv", languages: ["en"], country: "US" }, limit: 500 },
  { id: "series", url: "https://iptv-org.github.io/iptv/categories/series.m3u", meta: { packId: "series", languages: ["en", "fr"], country: "TV", forceGenre: "Séries & Télénovelas", forceKind: "tv" }, limit: 500 },
  { id: "movies", url: "https://iptv-org.github.io/iptv/categories/movies.m3u", meta: { packId: "movies", languages: ["en", "fr"], country: "VOD", forceGenre: "Films", forceKind: "films" }, limit: 500 },
  { id: "music-sl", url: "https://cdn.jsdelivr.net/gh/streamline-iptv/iptv-playlists@dist/categories/music.m3u", meta: { packId: "music", languages: ["en", "fr"], country: "MUS-SL", forceGenre: "Musique", forceKind: "tv" }, limit: 500 },
  { id: "music-pluto", url: "https://raw.githubusercontent.com/iptv-org/iptv/master/streams/us_pluto.m3u", meta: { packId: "music", languages: ["en"], country: "MUS-PLT", forceGenre: "Musique", forceKind: "tv", nameFilter: /\b(music|musique|mtv|vevo|nrj|trace|mezzo|radio|stingray|clubbing|jazz|k-pop|concert)\b/i }, limit: 500 },
  { id: "animation", url: "https://iptv-org.github.io/iptv/categories/animation.m3u", meta: { packId: "anime", languages: ["en", "fr"], country: "ANI", forceGenre: "Animés", forceKind: "animes" }, limit: 500 },
];

// Identité logique = nom + pays (les variantes régionales restent distinctes) ;
// une même chaîne vue sur une autre URL devient un flux alternatif, pas un doublon perdu.
const channelKey = (c: PrismeChannel) => `${c.country.trim().toLowerCase()}|${c.name.trim().toLowerCase()}`;

function filterUniqueCandidates(incoming: PrismeChannel[], dedupeName = true): PrismeChannel[] {
  const seenUrl = new Set<string>();
  for (const c of customChannels) [c.streamUrl, ...(c.altStreams ?? [])].forEach((u) => seenUrl.add(u));
  const byKey = new Map(customChannels.map((c) => [channelKey(c), c]));
  const fresh: PrismeChannel[] = [];
  for (const c of incoming) {
    if (seenUrl.has(c.streamUrl)) continue;
    seenUrl.add(c.streamUrl);
    const twin = dedupeName ? byKey.get(channelKey(c)) : undefined;
    if (twin) {
      (twin.altStreams ??= []).push(c.streamUrl);
      continue;
    }
    if (dedupeName) byKey.set(channelKey(c), c);
    fresh.push(c);
  }
  return fresh;
}

function mergeUniqueChannels(incoming: PrismeChannel[]) {
  const fresh = filterUniqueCandidates(incoming);
  customChannels = [...fresh, ...customChannels];
  saveCustomChannels();
  if (fresh.some((c) => !c.logo)) void enrichMissingLogos();
  return fresh.length;
}

/** Shows the new channels at once, then qualifies them in the background (task pill shows progress). */
async function addThenQualify(candidates: PrismeChannel[], taskId: string, label: string) {
  const added = mergeUniqueChannels(candidates);
  renderAll();
  if (m3uMsg) m3uMsg.textContent = added > 0 ? `${label} : ${added} chaîne(s) ajoutée(s), vérification en arrière-plan…` : `${label} : déjà à jour.`;
  if (added === 0) return;
  const fresh = customChannels.slice(0, added);
  const removed = await qualifyInBackground(fresh, (done) => {
    const task = activeTasks.get(taskId);
    if (task) {
      task.pct = Math.max(15, Math.round((done / fresh.length) * 100));
      task.detail = `${done}/${fresh.length} vérifiés`;
      renderTasksDock();
    }
  });
  if (m3uMsg) m3uMsg.textContent = `${label} : ${added - removed} chaîne(s) gardée(s), ${removed} injouable(s) retirée(s).`;
}

async function fetchTextWithTimeout(url: string, timeoutMs = 9000): Promise<string | null> {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(proxify(url), { signal: ac.signal });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

async function loadPresetM3u(url: string, meta?: PresetMeta, limit = 50) {
  const pid = meta?.packId ?? "custom";
  const bMeta = BOUQUETS.find((b) => b.id === pid);
  const label = bMeta?.name ?? "Playlist";
  if (loadingPacks.has(pid)) return;
  loadingPacks.add(pid);
  activeTasks.set(pid, { id: pid, label, color: bMeta?.tint ?? "#FF6A2B", pct: 8, detail: "Téléchargement…" });
  renderTasksDock();
  renderBouquetsList();
  try {
    const txt = await fetchTextWithTimeout(url, 10000);
    if (!txt) throw new Error("Fetch failed");
    const parsed = parseM3u(txt, meta).slice(0, limit);
    await addThenQualify(parsed, pid, label);
  } catch {
    if (m3uMsg) m3uMsg.textContent = `${label} : échec du chargement (réseau ou CORS).`;
  } finally {
    loadingPacks.delete(pid);
    activeTasks.delete(pid);
    renderTasksDock();
    renderBouquetsList();
  }
}

async function loadPackById(packId: string) {
  const bMeta = BOUQUETS.find((b) => b.id === packId);
  const label = bMeta?.name ?? packId;
  if (loadingPacks.has(packId)) return;
  let presets = PRESET_SOURCES.filter((p) => (p.meta.packId ?? p.id) === packId);
  if (packId === "music") {
    const plex = PLEX_REGIONS.find((r) => r.id === selectedPlexRegion) ?? PLEX_REGIONS[0];
    presets = [
      ...presets,
      {
        id: `plex-${plex.id}`,
        url: plex.url,
        meta: { packId: "music", languages: [plex.id === "fr" ? "fr" : "en"], country: `PLEX-${plex.id.toUpperCase()}`, forceGenre: "Musique", forceKind: "tv", nameFilter: /\b(music|musique|mtv|vevo|nrj|trace|mezzo|radio|stingray|clubbing|jazz|k-pop|concert)\b/i },
        limit: 500,
      },
    ];
  }
  if (packId === "fast") {
    const fp = FAST_PLATFORMS.find((f) => f.id === selectedFastPlatform) ?? FAST_PLATFORMS[0];
    presets = [
      {
        id: `fast-${fp.id}`,
        url: fp.url,
        meta: { packId: "fast", languages: [fp.lang], country: `FAST-${fp.id.toUpperCase()}` },
        limit: 500,
      },
    ];
  }
  if (presets.length === 0) return;
  loadingPacks.add(packId);
  activeTasks.set(packId, {
    id: packId,
    label,
    color: bMeta?.tint ?? "#FF6A2B",
    pct: 5,
    detail: `Téléchargement (0/${presets.length} sources)…`,
  });
  renderTasksDock();
  renderBouquetsList();
  try {
    const collected: PrismeChannel[] = [];
    let fetched = 0;
    await Promise.all(
      presets.map(async (p) => {
        const txt = await fetchTextWithTimeout(p.url, 9000);
        if (txt) collected.push(...parseM3u(txt, p.meta).slice(0, p.limit));
        fetched += 1;
        const task = activeTasks.get(packId);
        if (task) {
          task.pct = Math.max(5, Math.round((fetched / presets.length) * 15));
          task.detail = `Téléchargement (${fetched}/${presets.length} sources)…`;
          renderTasksDock();
        }
      }),
    );
    await addThenQualify(collected, packId, label);
  } finally {
    loadingPacks.delete(packId);
    activeTasks.delete(packId);
    renderTasksDock();
    renderBouquetsList();
  }
}

async function loadAllPresets() {
  if (m3uMsg) m3uMsg.textContent = "Chargement de toutes les playlists (CM, FR, UK, US, Télénovelas, Films, Animés)…";
  const collected: PrismeChannel[] = [];
  await Promise.all(
    PRESET_SOURCES.map(async (p) => {
      // A failed source adds nothing and removes nothing: the last good catalogue stays.
      const txt = await fetchTextWithTimeout(p.url, 9000);
      if (txt) collected.push(...parseM3u(txt, p.meta).slice(0, p.limit));
    }),
  );
  const totalAdded = mergeUniqueChannels(collected); // one merge, one save, not one per source
  if (m3uMsg) m3uMsg.textContent = `${totalAdded} chaîne(s) importée(s) et rangée(s) par catégorie !`;
  renderAll();
}

// ---------- AniList + 3 Anime Providers (Consumet, Aniwatch, Mangayomi) ----------
async function loadAnilistCatalog(q: string) {
  anilistQueryLoaded = q;
  anilistLoading = true;
  try {
    const res = await fetch(`/api/anime/catalog?search=${encodeURIComponent(q)}`);
    if (!res.ok) return;
    const data = await res.json();
    anilistItems = Array.isArray(data?.items) ? data.items : [];
  } catch {
    // ignore
  } finally {
    anilistLoading = false;
    if (activeTab === "animes") {
      renderFeatured();
      renderCards();
    }
  }
}

function renderAnilistCardsHtml(): string {
  return anilistItems
    .map((m) => {
      const title = m.title?.english || m.title?.romaji || "Animé";
      const cover = m.bannerImage || m.coverImage?.extraLarge || m.coverImage?.large || "/genres/genre_animes.webp";
      const eps = m.episodes ? `${m.episodes} ép.` : "En cours";
      const score = m.averageScore ? `${m.averageScore}%` : "AniList";
      const genres = (m.genres || ["Animés"]).slice(0, 2).join(" · ");
      return `
      <article class="ch-card" data-anilist-open="${m.id}">
        <div class="ch-preview" tabindex="0" role="button" aria-label="Ouvrir ${escapeHtml(title)}" data-anilist-open="${m.id}">
          <img class="ch-bg" src="${escapeHtml(cover)}" alt="" loading="lazy" />
          <div class="ch-top-badges">
            <span class="ch-badge">${escapeHtml(score)}</span>
          </div>
          <span class="ch-play-orb" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l11-6.5-11-6.5Z"/></svg>
          </span>
        </div>
        <div class="ch-body">
          <div class="ch-head">
            <div class="ch-logo" style="background:${escapeHtml(m.coverImage?.color || "#1c1c21")};color:#fff" aria-hidden="true">AN</div>
            <div class="ch-titles">
              <h3>${escapeHtml(title)}</h3>
              <p>${escapeHtml(genres)}</p>
            </div>
          </div>
          <div class="ch-epg">
            <div class="ch-foot">
              <span>${escapeHtml(eps)}</span>
              <span>${m.seasonYear ?? ""}</span>
            </div>
          </div>
        </div>
      </article>
    `;
    })
    .join("");
}

const animeDialog = document.getElementById("anime-dialog") as HTMLDialogElement | null;
const animeDlgTitle = document.getElementById("anime-dlg-title");
const animeDlgMeta = document.getElementById("anime-dlg-meta");
const animeDlgEps = document.getElementById("anime-dlg-eps");
const animeDlgStreams = document.getElementById("anime-dlg-streams");
document.getElementById("close-anime-dlg")?.addEventListener("click", () => animeDialog?.close());

function openAnimeModal(id: number) {
  const m = anilistItems.find((x) => x.id === id);
  if (!m || !animeDialog || !animeDlgTitle || !animeDlgMeta || !animeDlgEps || !animeDlgStreams) return;
  const title = m.title?.english || m.title?.romaji || "Animé";
  animeDlgTitle.textContent = title;
  animeDlgMeta.textContent = `${(m.genres || []).join(" · ")} · ${m.episodes ? `${m.episodes} épisodes` : "Série en cours"}`;
  const totalEps = Math.min(24, Math.max(1, m.episodes || 12));
  animeDlgEps.innerHTML = Array.from({ length: totalEps }, (_, idx) => {
    const n = idx + 1;
    return `<button class="ep-btn" type="button" data-ep-num="${n}">Ép. ${n}</button>`;
  }).join("");
  animeDlgStreams.innerHTML = `<p style="color:var(--muted);font-size:0.84rem">Choisissez un épisode pour rechercher les flux qui passent sur Consumet, Aniwatch et Mangayomi.</p>`;
  animeDialog.showModal();

  animeDlgEps.querySelectorAll<HTMLElement>("[data-ep-num]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      animeDlgEps.querySelectorAll("[data-ep-num]").forEach((b) => b.setAttribute("aria-pressed", "false"));
      btn.setAttribute("aria-pressed", "true");
      const ep = btn.dataset.epNum!;
      animeDlgStreams.innerHTML = `<p style="color:var(--orange);font-size:0.84rem">Recherche & vérification des flux (sans doublons) pour l'épisode ${ep}…</p>`;
      try {
        const q = new URLSearchParams({
          title: m.title?.romaji || title,
          ep,
          consumet: animeCfg.consumetUrl,
          aniwatch: animeCfg.aniwatchUrl,
        });
        const res = await fetch(`/api/anime/streams?${q.toString()}`);
        const data = await res.json();
        const streams = Array.isArray(data?.streams) ? data.streams : [];
        if (streams.length === 0) {
          animeDlgStreams.innerHTML = `
            <div class="setting-row" style="flex-direction:column;align-items:flex-start;gap:6px">
              <strong>Aucun flux actif trouvé pour l'instant</strong>
              <small>Configurez votre URL Consumet ou Aniwatch dans l'onglet « Sources M3U » (Moteurs Animés) pour lire cet épisode directement dans Prisme.</small>
            </div>
          `;
          return;
        }
        animeDlgStreams.innerHTML = streams
          .map(
            (s: any, idx: number) => `
          <div class="setting-row">
            <div><strong>${escapeHtml(s.provider)} · ${escapeHtml(s.quality)}</strong><small>Flux vérifié prêt à lire</small></div>
            <button class="apple-action primary" type="button" data-play-anime-idx="${idx}">Lire</button>
          </div>
        `,
          )
          .join("");
        animeDlgStreams.querySelectorAll<HTMLElement>("[data-play-anime-idx]").forEach((pBtn) => {
          pBtn.addEventListener("click", () => {
            const s = streams[Number(pBtn.dataset.playAnimeIdx)];
            if (!s) return;
            const tempCh: PrismeChannel = {
              id: `anime-${m.id}-${ep}`,
              name: `${title} — Ép. ${ep}`,
              mono: "AN",
              color: "#1c1c21",
              accent: "#ff6a2b",
              country: "JP",
              languages: ["fr", "en"],
              genres: ["Animés"],
              kind: "animes",
              poster: m.bannerImage || m.coverImage?.large || "/genres/genre_animes.webp",
              streamUrl: s.url,
              streamSource: `${s.provider} · ${s.quality}`,
              nowPlaying: `Épisode ${ep}`,
              next: title,
              quality: s.quality,
              epgProgress: 100,
            };
            customChannels = [tempCh, ...customChannels.filter((c) => c.id !== tempCh.id)];
            animeDialog.close();
            openPlayer(tempCh.id);
          });
        });
      } catch {
        animeDlgStreams.innerHTML = `<p style="color:var(--red);font-size:0.84rem">Erreur lors de la recherche de flux.</p>`;
      }
    });
  });
}

function syncAnimeSourceInputs() {
  const cIn = document.getElementById("url-consumet") as HTMLInputElement | null;
  const aIn = document.getElementById("url-aniwatch") as HTMLInputElement | null;
  if (cIn) cIn.value = animeCfg.consumetUrl;
  if (aIn) aIn.value = animeCfg.aniwatchUrl;
}

async function checkAnimeSources() {
  const cIn = document.getElementById("url-consumet") as HTMLInputElement | null;
  const aIn = document.getElementById("url-aniwatch") as HTMLInputElement | null;
  if (cIn) animeCfg.consumetUrl = cIn.value.trim();
  if (aIn) animeCfg.aniwatchUrl = aIn.value.trim();
  localStorage.setItem(STORAGE_ANIME_CFG, JSON.stringify(animeCfg));

  const sC = document.getElementById("status-consumet");
  const sA = document.getElementById("status-aniwatch");
  const bM = document.getElementById("badge-mangayomi");
  if (bM) bM.textContent = "Test…";
  try {
    const q = new URLSearchParams({ consumet: animeCfg.consumetUrl, aniwatch: animeCfg.aniwatchUrl });
    const data = await fetch(`/api/anime/sources?${q.toString()}`).then((r) => r.json());
    if (sC) sC.textContent = data.consumet?.ok ? "Connecté (en ligne)" : data.consumet?.configured ? "Hors ligne / injoignable" : "URL locale (ex. http://127.0.0.1:3000)";
    if (sA) sA.textContent = data.aniwatch?.ok ? "Connecté (en ligne)" : data.aniwatch?.configured ? "Hors ligne / injoignable" : "URL locale (ex. http://127.0.0.1:4000)";
    if (bM) bM.textContent = data.mangayomi?.ok ? `${data.mangayomi.count} sources` : "Hors ligne";
  } catch {
    if (bM) bM.textContent = "Erreur";
  }
}

document.getElementById("check-anime-sources-btn")?.addEventListener("click", checkAnimeSources);
document.addEventListener("click", (e) => {
  const aniCard = (e.target as HTMLElement).closest<HTMLElement>("[data-anilist-open]");
  if (aniCard) {
    openAnimeModal(Number(aniCard.dataset.anilistOpen));
  }
});

window.addEventListener("online", syncNetPill);
window.addEventListener("offline", syncNetPill);
window.addEventListener("hashchange", () => {
  const h = location.hash.replace("#", "") as TabId;
  if (VALID_TABS.includes(h) && h !== activeTab) setTab(h);
  else if (!location.hash && activeTab !== "home") setTab("home");
});

const proxyReady = detectProxy();
checkAnimeSources();
loadAnilistCatalog("");
syncNetPill();
// Le cache de santé et le proxy doivent être connus avant toute qualification ou synchro de profil.
Promise.all([proxyReady, loadHealthCache()])
  .then(() => hydrateCustomChannelsFromIdb())
  .then(() => enrichMissingLogos());

const hashTab = location.hash.replace("#", "") as TabId;
let savedTab: TabId = "home";
try {
  savedTab = (sessionStorage.getItem("prisme_active_tab") as TabId) || "home";
} catch {}
const initialTab: TabId = VALID_TABS.includes(hashTab) ? hashTab : VALID_TABS.includes(savedTab) ? savedTab : "home";
setTab(initialTab);

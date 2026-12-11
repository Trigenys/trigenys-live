// BASELINE pipeline: pure logic copied verbatim (TS types stripped) from
//   frozen copy of web/src/scripts/prisme.ts before the audit fixes (sha256 7d9ede3e…98799d); line refs below are the original read (+4/+5 in the frozen copy)
// Every deviation from the source is marked "BENCH:". DOM/storage side effects are stubbed but their CPU cost is kept
// (JSON.stringify for localStorage, structuredClone for IndexedDB put, real POST /api/profile to the mock).
//
// Swappable implementation contract (used by one.mjs):
//   export const info; export function configure({ api, timeScale, batchSize, hooks }); export function reset();
//   export async function loadPack(presets)  // presets: [{ id, url, meta, limit }]
// hooks: mark(name) · onRender(count) · onCheck(url, alive, ms) · onParsed(channels) · onCandidates(collected, candidates) · onPersist(bytes)

export const info = { name: "baseline", source: "web/src/scripts/prisme.ts", batchSizeInSource: { filterAliveCandidates: 16, pruneDeadChannels: 8 } };

let API = "";
let TIME_SCALE = 1;
let BATCH_OVERRIDE = null;
let hooks = {};
export function configure(o) { API = o.api; TIME_SCALE = o.timeScale ?? 1; BATCH_OVERRIDE = o.batchSize ?? null; hooks = o.hooks ?? {}; }
export function reset() { customChannels = []; }
export async function loadPack(presets) { await loadPackById("bench", presets); }

// BENCH: browser resolves "/api/..." against the page origin; here against the mock server.
const fetch = (u, o) => globalThis.fetch(u.startsWith("/") ? API + u : u, o);

// ---- prisme.ts L128-133 (proxy off: the bench measures direct upstream access; the proxy adds one hop per request)
let proxyAvailable = false;
function proxify(url) {
  if (!proxyAvailable || url.startsWith("/api/proxy")) return url;
  return `/api/proxy?url=${encodeURIComponent(url)}`;
}

// ---- BENCH: DOM / global state stubs (prisme.ts L58-59, L702-704, L706-734, L769+, L487-492)
let customChannels = [];
const favorites = new Set();
const settings = {};
const m3uMsg = null;
const loadingPacks = new Set();
const activeTasks = new Map();
const BOUQUETS = [];
function renderTasksDock() {}
function renderBouquetsList() {}
function renderAll() { hooks.onRender?.(customChannels.length); }

// ---- prisme.ts L72-89 saveCustomChannels
function saveCustomChannels() {
  try {
    const s = JSON.stringify(customChannels); // BENCH: localStorage.setItem(STORAGE_CUSTOM, JSON.stringify(customChannels))
    hooks.onPersist?.(s.length);
  } catch {
    // Ignore localStorage 5MB quota overflow; IndexedDB & /api/profile hold the full catalog
  }
  try { structuredClone(customChannels); } catch {} // BENCH: IndexedDB tx.objectStore("kv").put(customChannels, …) clones the array
  fetch("/api/profile", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ customChannels, favorites: [...favorites], settings }),
  }).catch(() => {});
}

// ---- prisme.ts L504-533 mapCategory
function mapCategory(rawGroup, name, meta) {
  const g = rawGroup.toLowerCase();
  const n = name.toLowerCase();
  if (meta?.forceGenre) {
    const posterMap = {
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

// ---- prisme.ts L535-609 parseM3u (renamed parseM3uSrc; BENCH wrapper below reports the parsed list)
function parseM3uSrc(text, meta) {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const out = [];
  let pendingName = "";
  let pendingGroup = "";
  let pendingLogo;
  let pendingTvgId;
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
        id: `m3u-${Date.now()}-${out.length}-${Math.random().toString(36).slice(2, 6)}`,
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
function parseM3u(text, meta) { const r = parseM3uSrc(text, meta); hooks.onParsed?.(r); return r; } // BENCH

// ---- prisme.ts L611-641 enrichMissingLogos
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
    const found = await res.json();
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

// ---- prisme.ts L643-661 isStreamAlive (renamed isStreamAliveSrc)
async function isStreamAliveSrc(url) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 4500 * TIME_SCALE); // BENCH: 4500 scaled by --scale (mock delays use the same factor)
  try {
    const res = await fetch(proxify(url), { signal: ac.signal });
    if (!res.ok) return false;
    const ct = (res.headers.get("content-type") || "").toLowerCase();
    if (ct.includes("text/html")) return false;
    if (ct.includes("mpegurl") || url.includes(".m3u8")) {
      const text = await res.text();
      return text.includes("#EXTM3U");
    }
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(t);
  }
}
async function isStreamAlive(url) { // BENCH: latency probe around the verbatim check
  const t0 = performance.now();
  const r = await isStreamAliveSrc(url);
  hooks.onCheck?.(url, r, performance.now() - t0);
  return r;
}

// ---- prisme.ts L1738-1758 filterUniqueCandidates / mergeUniqueChannels
function filterUniqueCandidates(incoming, dedupeName = true) {
  const seenUrl = new Set(customChannels.map((c) => c.streamUrl));
  const seenName = new Set(customChannels.map((c) => c.name.trim().toLowerCase()));
  const fresh = [];
  for (const c of incoming) {
    const normName = c.name.trim().toLowerCase();
    if (seenUrl.has(c.streamUrl) || (dedupeName && seenName.has(normName))) continue;
    seenUrl.add(c.streamUrl);
    if (dedupeName) seenName.add(normName);
    fresh.push(c);
  }
  return fresh;
}

function mergeUniqueChannels(incoming) {
  const fresh = filterUniqueCandidates(incoming);
  customChannels = [...fresh, ...customChannels];
  saveCustomChannels();
  if (fresh.some((c) => !c.logo)) void enrichMissingLogos();
  return fresh.length;
}

// ---- prisme.ts L1760-1779 filterAliveCandidates
async function filterAliveCandidates(candidates, taskId) {
  if (candidates.length === 0) return [];
  const alive = [];
  const batchSize = BATCH_OVERRIDE ?? 16; // BENCH: source value is 16
  for (let i = 0; i < candidates.length; i += batchSize) {
    const batch = candidates.slice(i, i + batchSize);
    const results = await Promise.all(batch.map((ch) => isStreamAlive(ch.streamUrl)));
    batch.forEach((ch, idx) => {
      if (results[idx]) alive.push(ch);
    });
    const done = Math.min(i + batchSize, candidates.length);
    const task = activeTasks.get(taskId);
    if (task) {
      task.pct = Math.max(15, Math.round((done / candidates.length) * 100));
      task.detail = `${done}/${candidates.length} vérifiés · ${alive.length} valides`;
      renderTasksDock();
    }
  }
  return alive;
}

// ---- prisme.ts L1781-1793 fetchTextWithTimeout (playlist timeout NOT scaled: downloads are real loopback transfers)
async function fetchTextWithTimeout(url, timeoutMs = 9000) {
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

// ---- prisme.ts L1833-1909 loadPackById (BENCH: presets injected instead of PRESET_SOURCES/music/fast lookup L1837-1860)
async function loadPackById(packId, presets) {
  const bMeta = BOUQUETS.find((b) => b.id === packId);
  const label = bMeta?.name ?? packId;
  if (loadingPacks.has(packId)) return;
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
    const collected = [];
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
    hooks.mark?.("ingested"); // BENCH
    const candidates = filterUniqueCandidates(collected, false);
    hooks.onCandidates?.(collected, candidates); // BENCH
    const task = activeTasks.get(packId);
    if (task) {
      task.pct = 18;
      task.detail = candidates.length > 0 ? `Vérification de ${candidates.length} flux…` : "Déjà à jour";
      renderTasksDock();
    }
    const alive = await filterAliveCandidates(candidates, packId);
    hooks.mark?.("checked"); // BENCH
    const added = mergeUniqueChannels(alive);
    hooks.mark?.("merged"); // BENCH
    renderAll();
  } finally {
    loadingPacks.delete(packId);
    activeTasks.delete(packId);
    renderTasksDock();
    renderBouquetsList();
  }
}

// Reused by conc.mjs (scheduler comparison) so every strategy runs the same verbatim check.
export { isStreamAliveSrc as checkStream, parseM3uSrc as parseM3uRaw };

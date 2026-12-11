// Deterministic IPTV fixtures: seeded M3U playlists + per-stream behaviour derived from the URL path.
export const ORIGINS = 20;
export const DOWN_ORIGIN = "o13"; // whole provider outage
export const DEFAULT_DIST = { ok: 60, slow: 10, timeout: 10, e404: 5, e403: 4, e401: 2, e5xx: 4, html: 3, nonhls: 2 };

export function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash01(str, seed = 0) {
  let h = 0x811c9dc5 ^ seed;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return mulberry32(h >>> 0)();
}

export function parseDist(s) {
  if (!s) return DEFAULT_DIST;
  return Object.fromEntries(s.split(",").map((kv) => { const [k, v] = kv.split("="); return [k, Number(v)]; }));
}

// Behaviour is a pure function of (path, seed, dist) so server and analysis agree without shared state.
export function behaviourFor(path, seed = 42, dist = DEFAULT_DIST) {
  if (path.startsWith(`/${DOWN_ORIGIN}/`)) return "down";
  const total = Object.values(dist).reduce((a, b) => a + b, 0);
  let r = hash01(path, seed) * total;
  for (const [k, w] of Object.entries(dist)) { if ((r -= w) < 0) return k; }
  return "ok";
}

const BRANDS = ["France", "TV5", "Africa", "Canal", "Euro", "Sky", "Star", "Nova", "Trace", "Arte", "Gulli", "BFM", "Planete", "Rakuten", "Pluto", "Samsung", "Ciné", "Kids", "Music", "Sport"];
const WORDS = ["24", "Info", "Sport", "Cinéma", "Kids", "Music", "Docs", "Monde", "Live", "Max", "One", "Prime", "Action", "Comedy", "Nature"];
const GROUPS = ["News", "Sports", "Movies", "Kids", "Music", "Documentary", "Entertainment", "General", "Religious", "Series", "Animation", "Science"];
const COUNTRIES = [["FR", "French"], ["CM", "French"], ["GB", "English"], ["US", "English"], ["BE", "French"], ["CA", "English"]];
const REGIONS = ["Alsace", "Bretagne", "Provence", "Aquitaine", "Normandie", "Corse"];

/**
 * size channels over `sources` playlists. ~25 % entries are cross-source duplicates of an existing entity
 * (same tvg-id, name variant; 40 % share the exact stream URL, 60 % a mirror on another origin).
 * ~5 % are regional variants (distinct tvg-id, similar name: NOT duplicates).
 */
export function generate(size, { seed = 42, base = "", sources = 5, dupRate = 0.25 } = {}) {
  const rng = mulberry32(seed ^ size);
  const pick = (a) => a[Math.floor(rng() * a.length)];
  const origin = () => `o${String(Math.floor(rng() * ORIGINS)).padStart(2, "0")}`;
  const lists = Array.from({ length: sources }, (_, k) => ["#EXTM3U"]);
  const entities = [];
  const truth = { entries: 0, entities: 0, dupEntries: 0, dupSameUrl: 0, regional: 0, geoBlocked: 0 };
  for (let i = 0; i < size; i++) {
    const src = i % sources;
    let e, name, url;
    if (entities.length > sources && rng() < dupRate) {
      for (let t = 0; t < 4; t++) { e = pick(entities); if (e.src !== src) break; }
      const v = Math.floor(rng() * 6);
      name = [e.name, `${e.name} HD`, e.name.replace(/\s+/g, ""), e.name.toUpperCase(), `${e.name} (720p)`, `${e.name} FR`][v];
      if (rng() < 0.4) { url = e.url; truth.dupSameUrl++; }
      else url = `${base}/${origin()}/live/${e.id}-m${i}/index.m3u8`;
      truth.dupEntries++;
    } else {
      const n = entities.length;
      const parent = n > 10 && rng() < 0.05 ? pick(entities) : null;
      const id = `ch${n}`;
      const baseName = parent ? `${parent.name} ${pick(REGIONS)}` : `${pick(BRANDS)} ${pick(WORDS)} ${n}`;
      const [cc, lang] = pick(COUNTRIES);
      e = { id, src, name: baseName, tvg: `${id}.${cc.toLowerCase()}`, url: `${base}/${origin()}/live/${id}/index.m3u8`, cc, lang, group: pick(GROUPS), logo: rng() < 0.9 };
      if (parent) truth.regional++;
      entities.push(e);
      name = e.name; url = e.url;
    }
    if (rng() < 0.02) { name = `${name} [Geo-blocked]`; truth.geoBlocked++; }
    const logo = e.logo ? ` tvg-logo="https://logos.example/${e.id}.png"` : "";
    lists[src].push(
      `#EXTINF:-1 tvg-id="${e.tvg}" tvg-name="${name}"${logo} tvg-country="${e.cc}" tvg-language="${e.lang}" group-title="${e.group}",${name}`,
      url,
    );
    truth.entries++;
  }
  truth.entities = entities.length;
  return { playlists: lists.map((l) => l.join("\n") + "\n"), truth };
}

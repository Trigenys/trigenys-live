import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { guardedGet, readCapped } from "./safe-upstream.mjs";
import { allowedHosts, isAllowedHost, isApiCallerAllowed, resolveStatic, relayedContentType, RELAY_HEADERS } from "./local-guard.mjs";

const MAX_MANIFEST_BYTES = 2 * 1024 * 1024;
const MAX_JSON_BODY_BYTES = 20 * 1024 * 1024;
const API_TIMEOUT_MS = 10000; // third-party JSON APIs (AniList, scrapers): never hang a request

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// The internal build (npm run build:interne) has its own output folder, never the public dist/.
const DIST_DIR = path.resolve(process.env.PRISME_DIST_DIR || path.join(__dirname, "dist-interne"));
const PROFILE_FILE = process.env.PRISME_PROFILE_FILE || path.join(__dirname, ".prisme-profile.json");

function normLogoName(s) {
  return String(s || "")
    .toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/\(.*?\)|\[.*?\]/g, " ")
    .replace(/\b(hd|fhd|uhd|4k|sd|1080p|720p|480p)\b/g, " ")
    .replace(/[^a-z0-9]+/g, "");
}

let logoIndex = null;
let logoIndexPromise = null;
async function getLogoIndex() {
  if (logoIndex) return logoIndex;
  if (logoIndexPromise) return logoIndexPromise;
  logoIndexPromise = (async () => {
    const [logos, channels] = await Promise.all([
      fetch("https://iptv-org.github.io/api/logos.json", { signal: AbortSignal.timeout(30000) }).then((r) => r.json()),
      fetch("https://iptv-org.github.io/api/channels.json", { signal: AbortSignal.timeout(30000) }).then((r) => r.json()),
    ]);
    const byId = new Map();
    for (const l of logos) {
      if (!l?.channel || !l?.url) continue;
      const prev = byId.get(l.channel);
      // Prefer default feed logo, then the widest one
      if (!prev || (prev.feed && !l.feed) || ((!!prev.feed === !!l.feed) && (l.width || 0) > (prev.width || 0))) {
        byId.set(l.channel, l);
      }
    }
    const byName = new Map();
    for (const c of channels) {
      const logo = byId.get(c.id);
      if (!logo) continue;
      for (const n of [c.name, ...(c.alt_names || [])]) {
        const key = normLogoName(n);
        if (key && !byName.has(key)) byName.set(key, logo.url);
      }
    }
    logoIndex = { byId, byName };
    console.log(`[logos] index ready: ${byId.size} ids, ${byName.size} names`);
    return logoIndex;
  })().catch((e) => {
    logoIndexPromise = null;
    throw e;
  });
  return logoIndexPromise;
}

function resolveLogo(idx, item) {
  if (item.tvgId) {
    const base = String(item.tvgId).split("@")[0];
    const hit = idx.byId.get(base);
    if (hit) return hit.url;
  }
  const key = normLogoName(item.name);
  if (!key) return null;
  return (
    idx.byName.get(key) ||
    idx.byName.get(key.replace(/tv$/, "")) ||
    idx.byName.get(`${key}tv`) ||
    idx.byName.get(key.replace(/channel$/, "")) ||
    null
  );
}
const PORT = Number(process.env.PORT || 4321);
const HOST = process.env.HOST || "127.0.0.1";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webp": "image/webp",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".m3u8": "application/vnd.apple.mpegurl",
};

function toProxyUrl(targetUrl) {
  return `/api/proxy?url=${encodeURIComponent(targetUrl)}`;
}

function rewriteM3u8(body, baseUrl) {
  return body
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith("#")) {
        return line.replace(/URI="([^"]+)"/gi, (_m, uri) => {
          try {
            const abs = new URL(uri, baseUrl).toString();
            return `URI="${toProxyUrl(abs)}"`;
          } catch {
            return _m;
          }
        });
      }
      try {
        const abs = new URL(trimmed, baseUrl).toString();
        return toProxyUrl(abs);
      } catch {
        return line;
      }
    })
    .join("\n");
}

// Same-origin only (no CORS headers): the player page is served by this server.
async function handleProxy(req, res, targetRaw) {
  const headers = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36",
    Accept: "*/*",
  };
  if (req.headers.range) headers.Range = req.headers.range;

  const ac = new AbortController();
  res.on("close", () => ac.abort());

  try {
    const { res: upstream, url: finalUrl } = await guardedGet(targetRaw, { headers, signal: ac.signal });
    const ct = upstream.headers["content-type"] || "application/octet-stream";
    const isManifest = /mpegurl|m3u8/i.test(ct) || /\.m3u8(\?|$)/i.test(finalUrl);

    if (isManifest) {
      const text = await readCapped(upstream, MAX_MANIFEST_BYTES);
      // Always relabelled: a manifest URL serving HTML must not render as HTML here.
      res.writeHead(upstream.statusCode, { ...RELAY_HEADERS, "Content-Type": "application/vnd.apple.mpegurl" });
      res.end(rewriteM3u8(text, finalUrl));
      return;
    }

    const relayed = relayedContentType(ct);
    if (!relayed) {
      upstream.destroy();
      res.writeHead(415, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Unsupported content type");
      return;
    }
    const outHeaders = { ...RELAY_HEADERS, "Content-Type": relayed };

    for (const h of ["content-length", "content-range", "accept-ranges"]) {
      if (upstream.headers[h]) outHeaders[h] = upstream.headers[h];
    }
    res.writeHead(upstream.statusCode, outHeaders);
    upstream.pipe(res);
    upstream.on("error", () => res.destroy());
  } catch (err) {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    const code = err?.code === "EBLOCKED" ? 403 : err?.code === "ETOOBIG" ? 413 : 502;
    res.writeHead(code, { "Content-Type": "text/plain; charset=utf-8" });
    res.end(code === 403 ? "Forbidden target" : "Upstream failed");
  }
}

function serveStatic(res, rawPath) {
  const { file, status } = resolveStatic(DIST_DIR, rawPath);
  if (!file) {
    res.writeHead(status, { "Content-Type": "text/plain" });
    res.end(status === 404 ? "Not found" : "Bad path");
    return;
  }
  const ext = path.extname(file).toLowerCase();
  res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream", "X-Content-Type-Options": "nosniff" });
  fs.createReadStream(file).on("error", () => res.destroy()).pipe(res);
}

const MANGAYOMI_ANIME_INDEX =
  "https://raw.githubusercontent.com/Mallyd11/mangayomi-anime-extensions/main/anime_index.json";

async function checkUrlAlive(streamUrl) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 4000);
  try {
    const { res: r, url: finalUrl } = await guardedGet(streamUrl, {
      headers: { "User-Agent": "Mozilla/5.0 Chrome/124.0.0.0" },
      signal: ac.signal,
      timeoutMs: 4000,
    });
    if (r.statusCode < 200 || r.statusCode >= 300) return false;
    const ct = (r.headers["content-type"] || "").toLowerCase();
    if (ct.includes("text/html")) return false;
    if (ct.includes("mpegurl") || /\.m3u8(\?|$)/i.test(finalUrl)) {
      const txt = await readCapped(r, MAX_MANIFEST_BYTES);
      return txt.includes("#EXTM3U");
    }
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(t);
    ac.abort(); // never keep downloading a media body after the verdict
  }
}

async function handleAnimeCatalog(res, url) {
  const search = (url.searchParams.get("search") || "").trim();
  const sort = url.searchParams.get("sort") || "TRENDING_DESC";
  const query = `
    query ($search: String, $sort: [MediaSort]) {
      Page(page: 1, perPage: 24) {
        media(type: ANIME, search: $search, sort: $sort, isAdult: false) {
          id
          title { romaji english }
          coverImage { large extraLarge color }
          bannerImage
          episodes
          averageScore
          genres
          seasonYear
          status
        }
      }
    }
  `;
  const variables = search ? { search, sort: ["POPULARITY_DESC"] } : { sort: [sort] };
  try {
    const r = await fetch("https://graphql.anilist.co", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });
    const json = await r.json();
    const raw = json?.data?.Page?.media || [];
    const seen = new Set();
    const items = raw.filter((m) => {
      if (!m?.id || seen.has(m.id)) return false;
      seen.add(m.id);
      return true;
    });
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ items }));
  } catch (err) {
    res.writeHead(502, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ items: [], error: err?.message || "AniList error" }));
  }
}

async function handleAnimeSources(res, url) {
  const consumetUrl = (process.env.CONSUMET_URL || "").replace(/\/$/, "");
  const aniwatchUrl = (process.env.ANIWATCH_URL || "").replace(/\/$/, "");

  const probe = async (u) => {
    if (!u) return { configured: false, ok: false, count: 0 };
    try {
      const ac = new AbortController();
      const t = setTimeout(() => ac.abort(), 3000);
      const r = await fetch(u, { signal: ac.signal });
      clearTimeout(t);
      return { configured: true, ok: r.ok, count: r.ok ? 1 : 0 };
    } catch {
      return { configured: true, ok: false, count: 0 };
    }
  };

  let mangayomi = { configured: true, ok: false, count: 0, sources: [] };
  try {
    const r = await fetch(MANGAYOMI_ANIME_INDEX, { signal: AbortSignal.timeout(API_TIMEOUT_MS) });
    if (r.ok) {
      const list = await r.json();
      const seen = new Set();
      const deduped = (Array.isArray(list) ? list : []).filter((s) => {
        const key = `${(s.name || "").toLowerCase()}-${s.lang || ""}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      mangayomi = {
        configured: true,
        ok: true,
        count: deduped.length,
        sources: deduped.map((s) => ({ name: s.name, lang: s.lang, version: s.version })),
      };
    }
  } catch {
    // offline
  }

  const [consumet, aniwatch] = await Promise.all([probe(consumetUrl), probe(aniwatchUrl)]);
  res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify({ consumet, aniwatch, mangayomi }));
}

async function handleAnimeStreams(res, url) {
  const title = (url.searchParams.get("title") || "").trim();
  const ep = Number(url.searchParams.get("ep") || 1);
  const consumetUrl = (process.env.CONSUMET_URL || "").replace(/\/$/, "");
  const aniwatchUrl = (process.env.ANIWATCH_URL || "").replace(/\/$/, "");
  const candidates = [];

  if (consumetUrl && title) {
    try {
      const s = await fetch(`${consumetUrl}/anime/gogoanime/${encodeURIComponent(title)}`, { signal: AbortSignal.timeout(API_TIMEOUT_MS) }).then((r) => r.json());
      const firstId = s?.results?.[0]?.id;
      if (firstId) {
        const info = await fetch(`${consumetUrl}/anime/gogoanime/info/${encodeURIComponent(firstId)}`, { signal: AbortSignal.timeout(API_TIMEOUT_MS) }).then((r) => r.json());
        const epObj = info?.episodes?.find((e) => Number(e.number) === ep) || info?.episodes?.[ep - 1];
        if (epObj?.id) {
          const watch = await fetch(`${consumetUrl}/anime/gogoanime/watch/${encodeURIComponent(epObj.id)}`, { signal: AbortSignal.timeout(API_TIMEOUT_MS) }).then((r) => r.json());
          for (const src of watch?.sources || []) {
            if (src?.url) {
              candidates.push({ provider: "Consumet", quality: src.quality || "Auto", url: src.url, subtitles: watch?.subtitles || [] });
            }
          }
        }
      }
    } catch {
      // provider unavailable
    }
  }

  if (aniwatchUrl && title) {
    try {
      const s = await fetch(`${aniwatchUrl}/api/v2/hianime/search?q=${encodeURIComponent(title)}`, { signal: AbortSignal.timeout(API_TIMEOUT_MS) }).then((r) => r.json());
      const animeId = s?.data?.animes?.[0]?.id;
      if (animeId) {
        const eps = await fetch(`${aniwatchUrl}/api/v2/hianime/anime/${encodeURIComponent(animeId)}/episodes`, { signal: AbortSignal.timeout(API_TIMEOUT_MS) }).then((r) => r.json());
        const epObj = eps?.data?.episodes?.find((e) => Number(e.number) === ep) || eps?.data?.episodes?.[ep - 1];
        if (epObj?.episodeId) {
          const watch = await fetch(`${aniwatchUrl}/api/v2/hianime/episode/sources?animeEpisodeId=${encodeURIComponent(epObj.episodeId)}`, { signal: AbortSignal.timeout(API_TIMEOUT_MS) }).then((r) => r.json());
          for (const src of watch?.data?.sources || []) {
            if (src?.url) {
              candidates.push({ provider: "Aniwatch", quality: src.quality || "Auto", url: src.url, subtitles: watch?.data?.tracks || [] });
            }
          }
        }
      }
    } catch {
      // provider unavailable
    }
  }

  // Deduplicate by URL and verify which streams actually respond
  const seen = new Set();
  const unique = candidates.filter((c) => {
    if (seen.has(c.url)) return false;
    seen.add(c.url);
    return true;
  });
  const checks = await Promise.all(unique.map((c) => checkUrlAlive(c.url)));
  const working = unique.filter((_, idx) => checks[idx]);

  res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify({ streams: working, checked: unique.length }));
}

function readBody(req, res, onBody) {
  const chunks = [];
  let size = 0;
  req.on("data", (c) => {
    size += c.length;
    if (size > MAX_JSON_BODY_BYTES) {
      res.writeHead(413, { "Content-Type": "text/plain" });
      res.end("Body too large");
      req.destroy();
      return;
    }
    chunks.push(c);
  });
  req.on("end", () => onBody(Buffer.concat(chunks).toString("utf8")));
}

const HOSTS = allowedHosts(HOST, PORT);

const server = http.createServer((req, res) => {
  // DNS rebinding: a hostile name resolving to 127.0.0.1 still sends its own Host header.
  if (!isAllowedHost(req, HOSTS)) {
    res.writeHead(421, { "Content-Type": "text/plain" });
    res.end("Unknown host");
    return;
  }
  const rawPath = (req.url || "/").split("?")[0];
  let url;
  try { url = new URL(req.url || "/", "http://local"); } catch {
    res.writeHead(400);
    res.end();
    return;
  }
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }
  // The API (proxy, profile writes, scrapers) is for the local player only: never
  // for remote clients, requests relayed by a reverse proxy, or other websites.
  const apiAllowed = isApiCallerAllowed(req, HOSTS);
  if (url.pathname === "/api/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, proxy: apiAllowed }));
    return;
  }
  if (url.pathname.startsWith("/api/") && !apiAllowed) {
    res.writeHead(403, { "Content-Type": "text/plain" });
    res.end("Local use only");
    return;
  }
  if (url.pathname === "/api/logos/resolve" && req.method === "POST") {
    readBody(req, res, async (body) => {
      try {
        const items = JSON.parse(body);
        const idx = await getLogoIndex();
        const out = {};
        for (const it of Array.isArray(items) ? items : []) {
          const u = resolveLogo(idx, it);
          if (u) out[it.id] = u;
        }
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify(out));
      } catch {
        res.writeHead(502, { "Content-Type": "application/json" });
        res.end("{}");
      }
    });
    return;
  }
  if (url.pathname === "/api/profile") {
    if (req.method === "GET") {
      try {
        const raw = fs.existsSync(PROFILE_FILE) ? fs.readFileSync(PROFILE_FILE, "utf8") : "{}";
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(raw);
      } catch {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end("{}");
      }
      return;
    }
    if (req.method === "POST") {
      readBody(req, res, (body) => {
        try {
          const incoming = JSON.parse(body);
          // Newer snapshot wins even if it is smaller; an older one never overwrites.
          const stored = fs.existsSync(PROFILE_FILE) ? JSON.parse(fs.readFileSync(PROFILE_FILE, "utf8")) : {};
          if (Number(stored.updatedAt || 0) > Number(incoming.updatedAt || 0)) {
            res.writeHead(409, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ ok: false, reason: "stale", updatedAt: stored.updatedAt }));
            return;
          }
          const tmp = `${PROFILE_FILE}.tmp`;
          fs.writeFileSync(tmp, body, "utf8");
          fs.renameSync(tmp, PROFILE_FILE); // atomic replace: a crash never leaves half a profile
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: true }));
        } catch {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: false }));
        }
      });
      return;
    }
  }
  if (url.pathname === "/api/anime/catalog") {
    handleAnimeCatalog(res, url);
    return;
  }
  if (url.pathname === "/api/anime/sources") {
    handleAnimeSources(res, url);
    return;
  }
  if (url.pathname === "/api/anime/streams") {
    handleAnimeStreams(res, url);
    return;
  }
  if (url.pathname === "/api/proxy") {
    const target = url.searchParams.get("url") || "";
    handleProxy(req, res, target);
    return;
  }
  serveStatic(res, rawPath);
});

if (!fs.existsSync(path.join(DIST_DIR, "prisme"))) {
  console.warn(`${DIST_DIR}${path.sep}prisme absent : lancez d'abord \`npm run build:interne\`.`);
}
server.listen(PORT, HOST, () => {
  console.log(`Prisme (interne) ready on http://${HOST}:${server.address().port}/prisme/`);
});

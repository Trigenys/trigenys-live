// Banc navigateur avant/après : node browser.mjs <dist> <label> [sizes=500,5000,20000] [packSize=500]
// Tout le réseau externe est simulé (page.route) ; aucun fournisseur réel n'est contacté.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { generate, behaviourFor } from "./fixtures.mjs";

// Playwright n'est pas une dépendance du dépôt : PLAYWRIGHT_FROM pointe vers un package.json qui l'installe
// (par défaut, ce dossier). PW_CHROMIUM force un exécutable Chromium si la version attendue manque.
const require = createRequire(process.env.PLAYWRIGHT_FROM || import.meta.url);
const { chromium } = require("playwright");

const [dist, label, sizesArg = "500,5000,20000", packArg = "500"] = process.argv.slice(2);
const sizes = sizesArg.split(",").map(Number);
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png", ".woff2": "font/woff2", ".json": "application/json", ".mp4": "video/mp4" };

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (p.startsWith("/api/")) { res.writeHead(404); return res.end(); } // comme Cloudflare Pages : pas de proxy
  let f = path.join(dist, p);
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, "index.html");
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": MIME[path.extname(f)] ?? "application/octet-stream" });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

const fakeChannel = (i) => ({
  id: `bench-${i}`, name: `Bench ${i}`, mono: "BE", color: "#1B1B22", accent: "#FF6A2B", country: "FR", languages: ["fr"],
  genres: ["Généraliste"], kind: "tv", poster: "/genres/generaliste.webp", streamUrl: `https://mock.test/o${String(i % 20).padStart(2, "0")}/live/ch${i}/index.m3u8`,
  streamSource: "bench", nowPlaying: "Généraliste · FR", next: "Direct", quality: "HLS", epgProgress: 50,
});

function makeNet() {
  const net = { requests: 0, bytes: 0, inflight: 0, peak: 0, perOrigin: new Map(), peakOrigin: 0, last: Date.now(), byKind: {} };
  return net;
}

async function routeAll(context, net, playlist) {
  await context.route("**/*", async (route) => {
    const u = new URL(route.request().url());
    if (u.hostname === "127.0.0.1") return route.continue();
    if (u.href.includes("raw.githubusercontent.com/Free-TV") && playlist) {
      net.bytes += playlist.length;
      return route.fulfill({ status: 200, contentType: "audio/mpegurl", body: playlist });
    }
    if (u.hostname !== "mock.test") return route.abort("blockedbyclient");
    const origin = u.pathname.split("/")[1];
    const kind = behaviourFor(u.pathname);
    net.requests++; net.byKind[kind] = (net.byKind[kind] ?? 0) + 1;
    net.inflight++; net.peak = Math.max(net.peak, net.inflight);
    const o = (net.perOrigin.get(origin) ?? 0) + 1; net.perOrigin.set(origin, o); net.peakOrigin = Math.max(net.peakOrigin, o);
    const done = () => { net.inflight--; net.perOrigin.set(origin, net.perOrigin.get(origin) - 1); net.last = Date.now(); };
    const cors = { "access-control-allow-origin": "*" };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      if (kind === "down") { await wait(50); return await route.abort("connectionreset"); }
      if (kind === "timeout") { await wait(15000); return await route.abort("timedout"); }
      if (kind === "slow") await wait(2000 + (u.pathname.length % 4) * 1000);
      const status = { e404: 404, e403: 403, e401: 401, e5xx: 503 }[kind];
      if (status) return await route.fulfill({ status, headers: cors, body: "err" });
      if (kind === "html") return await route.fulfill({ status: 200, headers: cors, contentType: "text/html", body: "<html>nope</html>" });
      if (kind === "nonhls") { const body = Buffer.alloc(188 * 1000); net.bytes += body.length; return await route.fulfill({ status: 200, headers: cors, contentType: "video/mp2t", body }); }
      const body = "#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\nseg0.ts\n";
      net.bytes += body.length;
      return await route.fulfill({ status: 200, headers: cors, contentType: "application/vnd.apple.mpegurl", body });
    } catch {} finally { done(); }
  });
}

async function metrics(page, cdp) {
  await cdp.send("HeapProfiler.collectGarbage");
  const m = Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((x) => [x.name, x.value]));
  const dom = await page.evaluate(() => ({
    cards: document.querySelectorAll(".ch-card").length,
    videos: document.querySelectorAll("video").length,
    nodes: document.getElementsByTagName("*").length,
  }));
  return { heapMB: +(m.JSHeapUsedSize / 1048576).toFixed(1), listeners: m.JSEventListeners, ...dom };
}

const browser = await chromium.launch({ headless: true, executablePath: process.env.PW_CHROMIUM || undefined });
const out = { label, cached: [], pack: null };

for (const n of sizes) {
  const context = await browser.newContext();
  const net = makeNet();
  await routeAll(context, net, null);
  const page = await context.newPage();
  await page.goto(`${base}/prisme/`);
  await page.evaluate(async (chs) => {
    const db = await new Promise((res, rej) => { const r = indexedDB.open("prisme_db", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => res(r.result); r.onerror = rej; });
    await new Promise((res) => { const tx = db.transaction("kv", "readwrite"); tx.objectStore("kv").put(chs, "prisme.custom.v2"); tx.oncomplete = res; });
    db.close();
  }, Array.from({ length: n }, (_, i) => fakeChannel(i)));
  const cdp = await context.newCDPSession(page);
  await cdp.send("Performance.enable");
  net.requests = 0; net.bytes = 0;
  const t0 = Date.now();
  await page.reload();
  page.on("console", (m) => { if (m.type() === "error") console.error("console:", m.text()); });
  page.on("pageerror", (e) => console.error("pageerror:", e.message));
  await page.waitForFunction(() => document.querySelector('.ch-card[data-id^="bench-"]'), null, { timeout: 120000 }).catch(async (e) => {
    console.error("diag", await page.evaluate(() => ({ cards: document.querySelectorAll(".ch-card").length, first: document.querySelector(".ch-card")?.getAttribute("data-id") })));
    throw e;
  });
  const ttfc = Date.now() - t0;
  await page.waitForTimeout(1500);
  const idle = await metrics(page, cdp);
  // Survol de 6 cartes successives : combien de lecteurs restent dans le DOM ?
  const previews = page.locator('.ch-card[data-id^="bench-"] .ch-preview');
  for (let i = 0; i < 6; i++) { await previews.nth(i).hover(); await page.waitForTimeout(700); }
  await page.mouse.move(1, 1);
  await page.waitForTimeout(500);
  const afterHover = await metrics(page, cdp);
  const t1 = Date.now();
  await page.fill("#search-input", "Bench 1");
  await page.waitForFunction(() => document.querySelectorAll(".ch-card").length < 5000, null, { timeout: 60000 });
  const searchMs = Date.now() - t1;
  out.cached.push({ n, ttfcMs: ttfc, idle, afterHover, searchMs, mockRequests: net.requests });
  console.error(label, "cached", n, JSON.stringify(out.cached.at(-1)));
  await context.close();
}

if (Number(packArg) > 0) {
  const { playlists } = generate(Number(packArg), { base: "https://mock.test", sources: 1 });
  const playlist = playlists[0].replace(/group-title="[^"]*"/g, 'group-title="France"');
  const context = await browser.newContext();
  const net = makeNet();
  await routeAll(context, net, playlist);
  const page = await context.newPage();
  await page.goto(`${base}/prisme/`);
  await page.waitForSelector("[data-preset-m3u]");
  const cdp = await context.newCDPSession(page);
  await cdp.send("Performance.enable");
  net.requests = 0;
  const t0 = Date.now();
  await page.click("[data-preset-m3u]");
  await page.waitForFunction(() => document.querySelector(".ch-card"), null, { timeout: 400000 });
  const ttfc = Date.now() - t0;
  // Fin : plus aucune requête simulée en cours depuis 6 s (plafond 400 s).
  while (Date.now() - t0 < 400000 && !(net.requests > 0 && net.inflight === 0 && Date.now() - net.last > 6000)) await page.waitForTimeout(500);
  const totalMs = net.last - t0;
  const m = await metrics(page, cdp);
  out.pack = { entries: Number(packArg), ttfcMs: ttfc, qualifiedMs: totalMs, mockRequests: net.requests, peakInflight: net.peak, peakPerOrigin: net.peakOrigin, kinds: net.byKind, kept: m.cards, ...m, mbRecv: +(net.bytes / 1048576).toFixed(2) };
  console.error(label, "pack", JSON.stringify(out.pack));
  await context.close();
}

await browser.close();
server.close();
fs.writeFileSync(`browser-${label}.json`, JSON.stringify(out, null, 2));

// One measured run in a fresh process (so maxRSS / CPU belong to this pipeline only).
// node one.mjs '<json cfg>'  cfg: { impl, api, size, batch, scale, limit, sources, reload }
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { performance } from "node:perf_hooks";

const cfg = JSON.parse(process.argv[2]);
const rssStart = process.memoryUsage().rss;
const impl = await import(pathToFileURL(resolve(cfg.impl)).href);
const ctl = (p) => fetch(cfg.api + p).then((r) => r.json());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pct = (a, q) => (a.length ? +a[Math.min(a.length - 1, Math.floor(q * a.length))].toFixed(1) : null);
const uniq = (arr, f) => new Set(arr.map(f)).size;

let rssPeak = rssStart;
const sampler = setInterval(() => { rssPeak = Math.max(rssPeak, process.memoryUsage().rss); }, 20);

const presets = Array.from({ length: cfg.sources }, (_, k) => ({
  id: `src${k}`, url: `${cfg.api}/pl/${cfg.size}/s${k}.m3u`,
  meta: { packId: "bench", languages: ["fr"], country: `SRC${k}` },
  limit: cfg.limit > 0 ? cfg.limit : Infinity,
}));

async function pass(label) {
  await ctl(`/__reset?scale=${cfg.scale}&downSource=${cfg.downSource ?? -1}`);
  const r = { pass: label, marks: {}, ttfcMs: null, firstAliveMs: null, lastHealthMs: null, checks: 0, alive: 0, persistCalls: 0, persistBytes: 0 };
  const lat = [];
  const parsedUrls = new Set();
  let parsedAll = 0;
  const t0 = performance.now();
  const cpu0 = process.cpuUsage();
  const now = () => +(performance.now() - t0).toFixed(1);
  impl.configure({
    api: cfg.api, timeScale: cfg.scale, batchSize: cfg.batch,
    hooks: {
      mark: (n) => { r.marks[n] = now(); },
      onRender: (n) => { if (n > 0 && r.ttfcMs == null) r.ttfcMs = now(); },
      onCheck: (url, ok, ms) => { lat.push(ms); r.checks++; if (ok) { r.alive++; r.firstAliveMs ??= now(); } r.lastHealthMs = now(); },
      onParsed: (chs) => { parsedAll += chs.length; for (const c of chs) parsedUrls.add(c.streamUrl); },
      onCandidates: (collected, cand) => {
        r.dedup = {
          parsedAll, keptAfterLimit: collected.length,
          trueDistinctEntities: uniq(collected, (c) => c.tvgId), trueDupRate: +(1 - uniq(collected, (c) => c.tvgId) / collected.length || 0).toFixed(3),
          candidatesAfterUrlDedup: cand.length, urlDedupRate: +(1 - cand.length / collected.length || 0).toFixed(3),
          checksOnTrueDuplicates: cand.length - uniq(cand, (c) => c.tvgId),
          distinctUrlsUncapped: parsedUrls.size,
        };
      },
      onPersist: (b) => { r.persistCalls++; r.persistBytes += b; },
    },
  });
  await impl.loadPack(presets);
  r.totalMs = now();
  const cpu = process.cpuUsage(cpu0);
  r.cpuMs = { user: Math.round(cpu.user / 1000), system: Math.round(cpu.system / 1000) };
  await sleep(300); // let fire-and-forget POSTs (profile, logos) land before reading stats
  r.server = await ctl("/__stats");
  lat.sort((a, b) => a - b);
  r.checkLatencyMs = { p50: pct(lat, 0.5), p95: pct(lat, 0.95), p99: pct(lat, 0.99), max: pct(lat, 1) };
  r.ingestMs = r.marks.ingested;
  r.checkPhaseMs = r.marks.checked != null ? +(r.marks.checked - r.marks.ingested).toFixed(1) : null;
  const batches = Math.ceil((r.dedup?.candidatesAfterUrlDedup ?? 0) / cfg.batch);
  r.meanBatchMs = batches ? +(r.checkPhaseMs / batches).toFixed(1) : null;
  const k = r.server.kinds;
  r.upstream = { playlists: k.playlist ?? 0, checks: k.check ?? 0, api: (k["/api/profile"] ?? 0) + (k["/api/logos/resolve"] ?? 0), total: Object.values(k).reduce((a, b) => a + b, 0) };
  r.cacheHitRate = r.server.conditional ? +(r.server.notModified / r.upstream.playlists).toFixed(3) : 0;
  const per = Object.entries(r.server.origins).filter(([o]) => /^o\d\d$/.test(o));
  r.peakConcurrencyPerOrigin = Math.max(0, ...per.map(([, v]) => v.maxInflight));
  r.peakConcurrencyAllOrigins = per.reduce((a, [, v]) => a + v.maxInflight, 0); // upper bound (per-origin maxima need not coincide)
  return r;
}

const out = { cfg, impl: impl.info, rssStartMB: +(rssStart / 2 ** 20).toFixed(1), passes: [] };
out.passes.push(await pass("cold"));
if (cfg.reload) out.passes.push(await pass("reload")); // same in-memory catalogue, user reopens the pack
clearInterval(sampler);
out.rssPeakMB = +(Math.max(rssPeak, process.resourceUsage().maxRSS * 1024) / 2 ** 20).toFixed(1);
process.stdout.write(JSON.stringify(out));

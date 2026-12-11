// Scheduler comparison for the liveness checks: baseline batch barrier vs a pool (global cap G, per-origin cap P).
// Same verbatim check (impl-baseline checkStream), same candidates as the pipeline (N, limit/source, URL dedup).
// node conc.mjs [--size 5000] [--scale 0.05] [--throttle 4] [--limit 500] [--out results-concurrency.json]
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { performance } from "node:perf_hooks";
import { configure, checkStream, parseM3uRaw } from "./impl-baseline.mjs";

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const size = Number(arg("size", 5000)), scale = Number(arg("scale", 0.05)), throttle = Number(arg("throttle", 4)), limit = Number(arg("limit", 500));
const out = arg("out", "results-concurrency.json");
const here = new URL(".", import.meta.url);

const srv = spawn(process.execPath, ["server.mjs"], { cwd: here, stdio: ["ignore", "pipe", "inherit"] });
process.on("exit", () => srv.kill());
const { base } = JSON.parse(await new Promise((r) => createInterface({ input: srv.stdout }).once("line", r)));
const ctl = (p) => fetch(base + p).then((r) => r.json());
configure({ api: base, timeScale: scale });
await ctl(`/__prepare/${size}`);

const seen = new Set();
for (let k = 0; k < 5; k++) {
  const txt = await fetch(`${base}/pl/${size}/s${k}.m3u`).then((r) => r.text());
  for (const c of parseM3uRaw(txt, { languages: ["fr"] }).slice(0, limit)) seen.add(c.streamUrl);
}
const urls = [...seen];
const originOf = (u) => new URL(u).pathname.split("/")[1]; // shortcut: mock maps origins by path prefix; real code would use URL.host

async function barrier(batchSize, check) {
  for (let i = 0; i < urls.length; i += batchSize) await Promise.all(urls.slice(i, i + batchSize).map(check));
}
function pool(G, P, check) {
  // Dispatch in playlist order, skipping URLs whose origin is saturated (no origin-grouped bursts).
  const pending = [...urls];
  const active = new Map();
  let running = 0, left = urls.length;
  return new Promise((resolve) => {
    const pump = () => {
      for (let i = 0; i < pending.length && running < G; ) {
        const u = pending[i], o = originOf(u);
        if ((active.get(o) ?? 0) >= P) { i++; continue; }
        pending.splice(i, 1); running++; active.set(o, (active.get(o) ?? 0) + 1);
        check(u).then(() => { running--; active.set(o, active.get(o) - 1); if (--left === 0) resolve(); else pump(); });
      }
    };
    pump();
  });
}

async function measure(label, run) {
  await ctl(`/__reset?scale=${scale}&throttle=${throttle}`);
  const lat = []; let alive = 0;
  const check = async (u) => { const t = performance.now(); const ok = await checkStream(u); lat.push(performance.now() - t); if (ok) alive++; };
  const t0 = performance.now();
  await run(check);
  const totalMs = performance.now() - t0;
  const s = await ctl("/__stats");
  lat.sort((a, b) => a - b);
  const per = Object.entries(s.origins).filter(([o]) => /^o\d\d$/.test(o)).map(([, v]) => v.maxInflight);
  const e5xx = Object.entries(s.status).filter(([k]) => k >= 500).reduce((a, [, v]) => a + v, 0);
  const row = { label, checks: urls.length, alive, totalMs: Math.round(totalMs), realEquivS: +(totalMs / scale / 1000).toFixed(1),
    p95Ms: +lat[Math.floor(0.95 * lat.length)].toFixed(1), maxInflightPerOrigin: Math.max(...per), status429: s.status[429] ?? 0, status5xx: e5xx };
  console.log(JSON.stringify(row));
  return row;
}

const rows = [];
rows.push(await measure("barrier batch=16 (baseline filterAliveCandidates)", (c) => barrier(16, c)));
rows.push(await measure("barrier batch=8 (baseline pruneDeadChannels)", (c) => barrier(8, c)));
for (const G of [8, 16, 32]) for (const P of [1, 2, 4, Infinity]) rows.push(await measure(`pool G=${G} P=${P === Infinity ? "∞" : P}`, (c) => pool(G, P, c)));
srv.kill();

const md = [
  `# Ordonnancement des checks — N=${size} (limit ${limit}/source → ${urls.length} URL), scale ${scale}, mock throttle 429 si > ${throttle} en vol/origine`,
  "", "| stratégie | total (s éq. réel) | P95 ms (mesuré) | alive | max en vol/origine | 429 | 5xx |", "|---|---|---|---|---|---|---|",
  ...rows.map((r) => `| ${r.label} | ${r.realEquivS} | ${r.p95Ms} | ${r.alive} | ${r.maxInflightPerOrigin} | ${r.status429} | ${r.status5xx} |`),
].join("\n");
writeFileSync(new URL(out, here), JSON.stringify({ size, scale, throttle, limit, urls: urls.length, rows }, null, 2));
writeFileSync(new URL(out.replace(/\.json$/, ".md"), here), md + "\n");
console.log(md);

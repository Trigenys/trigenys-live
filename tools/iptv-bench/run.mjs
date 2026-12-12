// node run.mjs [--sizes 500,5000,20000,50000] [--batches 16,8] [--scale 0.05] [--real 500] [--limit 500]
//              [--impl ./impl-baseline.mjs] [--out results-baseline.json] [--no-reload] [--down reset|hang] [--down-source k]
import { spawn, execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createInterface } from "node:readline";

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const list = (s) => String(s).split(",").filter(Boolean).map(Number);
const sizes = list(arg("sizes", "500,5000,20000,50000"));
const batches = list(arg("batches", "16,8"));
const scale = Number(arg("scale", 0.05));
const realSizes = list(arg("real", "500")); // sizes also run at scale 1 (real 4.5 s timeouts), batch = first of --batches
const limit = Number(arg("limit", 500));
const impl = arg("impl", "./impl-baseline.mjs");
const out = arg("out", "results-baseline.json");
const reload = !process.argv.includes("--no-reload");
const here = new URL(".", import.meta.url);

const srv = spawn(process.execPath, ["server.mjs", "--down", arg("down", "reset")], { cwd: here, stdio: ["ignore", "pipe", "inherit"] });
const stop = () => { if (!srv.killed) srv.kill(); };
process.on("exit", stop);
process.on("SIGINT", () => process.exit(130));
const { base } = JSON.parse(await new Promise((r) => createInterface({ input: srv.stdout }).once("line", r)));

const runs = [];
const plan = [];
for (const size of sizes) for (const batch of batches) plan.push({ size, batch, scale });
for (const size of realSizes) plan.push({ size, batch: batches[0], scale: 1 });
try {
  for (const p of plan) {
    const prep = await fetch(`${base}/__prepare/${p.size}`).then((r) => r.json());
    const cfg = { impl, api: base, size: p.size, batch: p.batch, scale: p.scale, limit, sources: 5, reload, downSource: Number(arg("down-source", -1)) };
    const t = Date.now();
    const res = JSON.parse(execFileSync(process.execPath, ["one.mjs", JSON.stringify(cfg)], { cwd: here, maxBuffer: 64 << 20 }).toString());
    res.fixture = prep;
    if (cfg.downSource < 0) {
    // self-check: every non-geo-blocked fixture entry must reach the parser (catches broken fixtures/routes)
    const parsed = res.passes[0].dedup?.parsedAll;
    if (parsed !== prep.truth.entries - prep.truth.geoBlocked) throw new Error(`parsed ${parsed} != expected ${prep.truth.entries - prep.truth.geoBlocked}`);
    }
    runs.push(res);
    const c = res.passes[0];
    console.log(`size=${p.size} batch=${p.batch} scale=${p.scale} total=${c.totalMs}ms checks=${c.checks} alive=${c.alive} wall=${Date.now() - t}ms`);
  }
} finally { stop(); }

const r1 = (x) => (x == null ? "–" : Math.round(x));
const real = (ms, s) => (ms == null ? "–" : (ms / s / 1000).toFixed(1));
const rows = runs.map((r) => {
  const c = r.passes[0], d = c.dedup ?? {}, rl = r.passes[1];
  const s = r.cfg.scale;
  const extrap = c.meanBatchMs ? (Math.ceil(d.distinctUrlsUncapped / r.cfg.batch) * c.meanBatchMs) / s / 1000 : null;
  return `| ${r.cfg.size} | ${r.cfg.batch} | ${s} | ${r1(c.ingestMs)} | ${real(c.ttfcMs, s)} | ${real(c.totalMs, s)} | ${real(c.lastHealthMs, s)} | ${c.checks}/${d.parsedAll} | ${c.alive} | ${c.checkLatencyMs.p50}/${c.checkLatencyMs.p95}/${c.checkLatencyMs.p99} | ${c.upstream.playlists}+${c.upstream.checks}+${c.upstream.api} | ${c.cacheHitRate} | ${d.trueDupRate}/${d.urlDedupRate} | ${d.checksOnTrueDuplicates} | ${r.rssPeakMB} | ${c.cpuMs.user + c.cpuMs.system} | ${(c.server.bytesSent / 1e6).toFixed(2)}/${(c.server.bytesRecv / 1e6).toFixed(2)} | ${c.peakConcurrencyPerOrigin} | ${rl ? `${rl.checks} chk, ${real(rl.totalMs, s)} s` : "–"} | ${extrap == null ? "–" : (extrap / 60).toFixed(1)} |`;
});
const md = [
  `# Baseline ${new Date().toISOString()} — impl ${impl}, limit ${limit}/source, 5 sources, Node ${process.version}`,
  "",
  "Times marked (s) are real-equivalent seconds = measured / scale. ingest = download+parse, measured ms (not scaled).",
  "",
  "| N | batch | scale | ingest ms | TTFC (s) | total (s) | health converged (s) | checks/parsed | alive | check P50/P95/P99 ms (measured) | req playlists+checks+api | cache hit | dup true/caught | checks on true dups | peak RSS MB | CPU ms | MB sent/recv | peak in-flight/origin | reload | uncapped check phase (min, EXTRAPOLATED) |",
  "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|",
  ...rows,
].join("\n");
writeFileSync(new URL(out, here), JSON.stringify({ generatedAt: new Date().toISOString(), node: process.version, scale, limit, runs }, null, 2));
writeFileSync(new URL(out.replace(/\.json$/, ".md"), here), md + "\n");
console.log(md);

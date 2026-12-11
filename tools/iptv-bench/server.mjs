// Mock IPTV upstream: playlists (ETag/Last-Modified), HLS master/media/segments, per-stream failure modes,
// one origin down, per-origin request/byte/in-flight accounting.
// Usage: node server.mjs [--port 0] [--seed 42] [--scale 1] [--down reset|hang] [--dist ok=60,slow=10,...]
// Control: POST /__reset?scale=0.05  GET /__stats  GET /__prepare/<size>  (not counted)
import http from "node:http";
import { createHash } from "node:crypto";
import { generate, behaviourFor, parseDist } from "./fixtures.mjs";

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const SEED = Number(arg("seed", 42));
const DOWN = arg("down", "reset");
const DIST = parseDist(arg("dist"));
let scale = Number(arg("scale", 1));
let base = "";
let throttle = 0; // >0: origin answers 429 when its in-flight count exceeds this (provider rate limit)
let downSource = -1; // playlist index that never answers (one source down)

const fresh = () => ({ origins: {}, kinds: {}, status: {}, behaviours: {}, bytesSent: 0, bytesRecv: 0, notModified: 0, conditional: 0 });
let stats = fresh();
const hits = new Map(); // path -> count, for flaky 5xx
const playlists = new Map(); // size -> { files: [{ body, etag }], truth, lastModified }

function getFixture(size) {
  if (!playlists.has(size)) {
    const { playlists: pl, truth } = generate(size, { seed: SEED, base });
    playlists.set(size, {
      files: pl.map((body) => ({ body, etag: `"${createHash("sha1").update(body).digest("hex").slice(0, 16)}"` })),
      truth, lastModified: new Date(Date.UTC(2026, 0, 1)).toUTCString(),
    });
  }
  return playlists.get(size);
}

const later = (res, ms, fn) => { const t = setTimeout(fn, ms); res.on("close", () => clearTimeout(t)); };
function h(s) { let x = 0; for (const c of s) x = (x * 31 + c.charCodeAt(0)) >>> 0; return (x % 1000) / 1000; }

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  const p = url.pathname;
  const json = (o) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
  if (p === "/__stats") return json(stats);
  if (p === "/__reset") { stats = fresh(); hits.clear(); if (url.searchParams.has("scale")) scale = Number(url.searchParams.get("scale")); throttle = Number(url.searchParams.get("throttle") ?? 0); downSource = Number(url.searchParams.get("downSource") ?? -1); return json({ ok: true, scale, throttle, downSource }); }
  if (p.startsWith("/__prepare/")) { const f = getFixture(Number(p.split("/")[2])); return json({ truth: f.truth, bytes: f.files.reduce((a, x) => a + x.body.length, 0) }); }

  const origin = p.match(/^\/(o\d\d)\//)?.[1] ?? (p.startsWith("/pl/") ? "playlists" : "api");
  const kind = p.startsWith("/pl/") ? "playlist" : p.startsWith("/api/") ? p : p.endsWith("index.m3u8") ? "check" : p.endsWith(".ts") ? "segment" : "media";
  const o = (stats.origins[origin] ??= { requests: 0, bytes: 0, inflight: 0, maxInflight: 0 });
  o.requests++; o.inflight++; o.maxInflight = Math.max(o.maxInflight, o.inflight);
  stats.kinds[kind] = (stats.kinds[kind] ?? 0) + 1;
  let open = true;
  res.on("close", () => { if (open) { open = false; o.inflight--; } });
  req.on("data", (c) => { stats.bytesRecv += c.length; });

  const send = (status, headers, body = "") => {
    if (res.destroyed) return;
    stats.status[status] = (stats.status[status] ?? 0) + 1;
    const len = Buffer.byteLength(body);
    stats.bytesSent += len; o.bytes += len;
    res.writeHead(status, { "content-length": len, ...headers });
    res.end(body);
  };

  if (p.startsWith("/pl/")) {
    const [, , size, file] = p.split("/");
    if (Number(file.match(/^s(\d+)/)?.[1]) === downSource) return; // source down: hold until client timeout
    const f = getFixture(Number(size)).files[Number(file.match(/^s(\d+)\.m3u$/)?.[1] ?? -1)];
    if (!f) return send(404, {});
    const pf = getFixture(Number(size));
    if (req.headers["if-none-match"] || req.headers["if-modified-since"]) stats.conditional++;
    if (req.headers["if-none-match"] === f.etag) { stats.notModified++; return send(304, { etag: f.etag }); }
    return send(200, { "content-type": "audio/x-mpegurl", etag: f.etag, "last-modified": pf.lastModified, "cache-control": "max-age=300" }, f.body);
  }
  if (p.startsWith("/api/")) {
    req.resume();
    return req.on("end", () => (p === "/api/logos/resolve" ? send(200, { "content-type": "application/json" }, "{}") : send(204, {})));
  }
  const m = p.match(/^\/(o\d\d\/live\/[^/]+)\/(index\.m3u8|media\.m3u8|seg(\d+)\.ts)$/);
  if (!m) return send(404, {});
  const streamPath = `/${m[1]}/index.m3u8`;
  const beh = behaviourFor(streamPath, SEED, DIST);
  if (throttle && beh !== "down" && o.inflight > throttle) return send(429, { "retry-after": "1" }, "slow down");
  if (kind === "check") stats.behaviours[beh] = (stats.behaviours[beh] ?? 0) + 1;
  const hls = { "content-type": "application/vnd.apple.mpegurl" };
  const okBody = () => {
    if (m[2] === "index.m3u8") return send(200, hls, "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1280000,RESOLUTION=1280x720\nmedia.m3u8\n");
    if (m[2] === "media.m3u8") return send(200, hls, "#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:6\n#EXT-X-MEDIA-SEQUENCE:1\n#EXTINF:6.0,\nseg1.ts\n#EXTINF:6.0,\nseg2.ts\n");
    return send(200, { "content-type": "video/mp2t" }, "G".repeat(188 * 8));
  };
  const rtt = (20 + h(streamPath) * 130) * scale;
  switch (beh) {
    case "down": if (DOWN === "reset") return req.socket.destroy(); return; // hang: never answer
    case "timeout": return; // held open until the client aborts
    case "slow": return later(res, (2000 + h(streamPath + "s") * 4000) * scale, okBody);
    case "e404": return later(res, rtt, () => send(404, { "content-type": "text/html" }, "<h1>404</h1>"));
    case "e403": return later(res, rtt, () => send(403, { "content-type": "text/html" }, "<h1>Geo blocked</h1>"));
    case "e401": return later(res, rtt, () => send(401, { "www-authenticate": "Bearer" }, ""));
    case "e5xx": { const n = (hits.get(p) ?? 0) + 1; hits.set(p, n); return later(res, rtt, () => (n % 2 ? send(503, {}, "busy") : okBody())); }
    case "html": return later(res, rtt, () => send(200, { "content-type": "text/html" }, "<html><body>Portal</body></html>"));
    case "nonhls": return later(res, rtt, () => send(200, { "content-type": "text/plain" }, "not a playlist"));
    default: return later(res, rtt, okBody);
  }
});
server.keepAliveTimeout = 5000;
server.listen(Number(arg("port", 0)), "127.0.0.1", () => {
  base = `http://127.0.0.1:${server.address().port}`;
  console.log(JSON.stringify({ port: server.address().port, base }));
});
process.on("SIGTERM", () => server.close(() => process.exit(0)));
process.on("disconnect", () => process.exit(0));

// Run: node --test safe-upstream.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";
import { isPublicAddress, checkTarget, guardedGet, readCapped } from "./safe-upstream.mjs";
import { isLocalRequest, allowedHosts, isAllowedHost, isApiCallerAllowed, resolveStatic, relayedContentType } from "./local-guard.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));

test("private, reserved and mapped addresses are refused", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1",
    "0.0.0.0", "::1", "::", "fc00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:169.254.169.254", "224.0.0.1"]) {
    assert.equal(isPublicAddress(ip), false, ip);
  }
  for (const ip of ["1.1.1.1", "8.8.8.8", "2606:4700:4700::1111"]) assert.equal(isPublicAddress(ip), true, ip);
});

test("targets: scheme, credentials, literals, localhost", () => {
  for (const u of ["file:///etc/passwd", "ftp://example.com/", "http://user:pw@example.com/", "http://127.0.0.1/",
    "http://[::1]/", "http://[::ffff:7f00:1]/", "http://localhost:80/", "http://a.localhost/", "not a url"]) {
    assert.equal(checkTarget(u), null, u);
  }
  assert.ok(checkTarget("https://example.com/live.m3u8"));
});

test("hostname resolving to loopback is refused at connect time", async () => {
  const srv = http.createServer((_q, r) => r.end("secret")).listen(0, "127.0.0.1");
  await new Promise((r) => srv.once("listening", r));
  const { port } = srv.address();
  // "localhost." (trailing dot) bypasses the name check and must be caught by the lookup hook.
  await assert.rejects(guardedGet(`http://localhost.:${port}/`), (e) => e.code === "EBLOCKED");
  srv.close();
});

test("IPv6 translation and IPv4-compatible forms of private addresses are refused", () => {
  for (const ip of ["::7f00:1", "::127.0.0.1", "64:ff9b::7f00:1", "2002:7f00:1::", "2001:db8::1", "ff02::1", "fd00::1",
    "::ffff:10.0.0.1", "198.18.0.1", "240.0.0.1", "255.255.255.255"]) {
    assert.equal(isPublicAddress(ip), false, ip);
  }
  for (const ip of ["not-an-ip", "", "1.2.3"]) assert.equal(isPublicAddress(ip), false, ip);
});

test("alternate IPv4 spellings normalise to loopback and are refused", () => {
  for (const u of ["http://2130706433/", "http://0x7f000001/", "http://0177.0.0.1/", "http://127.1/", "http://0/",
    "http://[0:0:0:0:0:ffff:127.0.0.1]/", "http://169.254.169.254.:80/", "javascript:alert(1)", "data:text/plain,x",
    "http://LOCALHOST/"]) {
    assert.equal(checkTarget(u), null, u);
  }
});

test("body cap: over the limit rejects with ETOOBIG, under it returns the text", async () => {
  const big = Readable.from([Buffer.alloc(600), Buffer.alloc(600)]);
  await assert.rejects(readCapped(big, 1000), (e) => e.code === "ETOOBIG");
  assert.equal(await readCapped(Readable.from([Buffer.from("#EXTM3U")]), 1000), "#EXTM3U");
});

test("local request: loopback only, and never when forwarded", () => {
  const req = (ra, headers = {}) => ({ headers, socket: { remoteAddress: ra } });
  assert.equal(isLocalRequest(req("127.0.0.1")), true);
  assert.equal(isLocalRequest(req("::ffff:127.0.0.1")), true);
  for (const r of [req("192.168.1.5"), req("127.0.0.1", { "x-forwarded-for": "1.2.3.4" }),
    req("127.0.0.1", { forwarded: "for=1.2.3.4" }), req("127.0.0.1", { "x-real-ip": "1.2.3.4" }), req(undefined)]) {
    assert.equal(isLocalRequest(r), false);
  }
});

const listen = (handler, host = "127.0.0.1") => new Promise((resolve) => {
  const srv = http.createServer(handler).listen(0, host, () => resolve(srv));
});

test("redirects to forbidden destinations are stopped before any byte reaches them", async () => {
  // Fixture policy: 127.0.0.1 plays the public internet, [::1] the private network.
  const allow = (ip) => ip === "127.0.0.1" || ip === "::ffff:127.0.0.1";
  let hits = 0;
  const secret = await listen((_q, r) => { hits++; r.end("secret"); }, "::1");
  const sp = secret.address().port;
  const targets = [`http://[::1]:${sp}/`, `http://localhost:${sp}/`, `http://localhost.:${sp}/`,
    "http://169.254.169.254/latest/meta-data/", "file:///etc/passwd", `http://user:pw@127.0.0.1:${sp}/`];
  const pub = await listen((q, r) => {
    const n = Number(new URL(q.url, "http://x").searchParams.get("to"));
    if (q.url.startsWith("/loop")) return r.writeHead(302, { Location: "/loop" }).end();
    if (q.url.startsWith("/ok")) return r.end("public");
    r.writeHead(302, { Location: targets[n] }).end();
  });
  const base = `http://127.0.0.1:${pub.address().port}`;
  try {
    for (let i = 0; i < targets.length; i++) {
      await assert.rejects(guardedGet(`${base}/r?to=${i}`, { allow }), (e) => e.code === "EBLOCKED", targets[i]);
    }
    await assert.rejects(guardedGet(`${base}/loop`, { allow }), (e) => e.code === "EREDIRECT");
    const { res } = await guardedGet(`${base}/ok`, { allow }); // positive control
    assert.equal(await readCapped(res, 100), "public");
    assert.equal(hits, 0);
  } finally {
    secret.close();
    pub.close();
  }
});

test("upstream budgets: idle timeout and caller abort both end the request", async () => {
  const allow = (ip) => ip === "127.0.0.1";
  const hang = await listen(() => {}); // accepts, never answers
  const url = `http://127.0.0.1:${hang.address().port}/`;
  try {
    await assert.rejects(guardedGet(url, { allow, timeoutMs: 150 }), (e) => e.code === "ETIMEDOUT");
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 50);
    await assert.rejects(guardedGet(url, { allow, signal: ac.signal, timeoutMs: 5000 }), (e) => e.name === "AbortError");
  } finally {
    hang.closeAllConnections();
    hang.close();
  }
});

test("static files: no escape by encoding, traversal, sibling prefix or symlink", (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "prisme-static-"));
  const root = path.join(tmp, "dist");
  fs.mkdirSync(path.join(root, "sub"), { recursive: true });
  fs.mkdirSync(path.join(tmp, "dist-evil"));
  fs.writeFileSync(path.join(root, "index.html"), "ok");
  fs.writeFileSync(path.join(root, "sub", "index.html"), "sub");
  fs.writeFileSync(path.join(tmp, "dist-evil", "x.txt"), "secret");
  fs.writeFileSync(path.join(tmp, "outside.txt"), "secret");
  assert.equal(resolveStatic(root, "/").file, fs.realpathSync(path.join(root, "index.html")));
  assert.equal(resolveStatic(root, "/sub").file, fs.realpathSync(path.join(root, "sub", "index.html")));
  for (const [p, status] of [["/%E0%A4%A", 400], ["/a%00b", 400], ["/missing.js", 404]]) {
    assert.equal(resolveStatic(root, p).status, status, p);
  }
  for (const p of ["/../outside.txt", "/%2e%2e/outside.txt", "/%2e%2e%2foutside.txt", "/..%5coutside.txt",
    "/../dist-evil/x.txt", "/%2e%2e/dist-evil/x.txt"]) {
    const r = resolveStatic(root, p);
    assert.ok(!r.file, p);
  }
  try {
    fs.symlinkSync(path.join(tmp, "outside.txt"), path.join(root, "link.txt"));
  } catch {
    t.diagnostic("symlink not permitted here: symlink case skipped");
    return;
  }
  assert.equal(resolveStatic(root, "/link.txt").status, 403);
});

test("Host and Origin: only this server's own names, from loopback, same origin", () => {
  const hosts = allowedHosts("127.0.0.1", 8080);
  const req = (headers, ra = "127.0.0.1") => ({ headers, socket: { remoteAddress: ra } });
  for (const h of ["127.0.0.1:8080", "localhost:8080", "LOCALHOST:8080", "[::1]:8080"]) assert.ok(isAllowedHost(req({ host: h }), hosts), h);
  for (const h of ["evil.example:8080", "127.0.0.1:8081", "127.0.0.1", "", undefined]) assert.ok(!isAllowedHost(req({ host: h }), hosts), String(h));
  assert.ok(isApiCallerAllowed(req({}), hosts)); // curl, tests
  assert.ok(isApiCallerAllowed(req({ origin: "http://localhost:8080", "sec-fetch-site": "same-origin" }), hosts));
  for (const h of [{ origin: "http://evil.example" }, { origin: "http://localhost:3000" }, { origin: "null" },
    { origin: "https://localhost:8080" }, { "sec-fetch-site": "cross-site" }, { "sec-fetch-site": "same-site" }]) {
    assert.ok(!isApiCallerAllowed(req(h), hosts), JSON.stringify(h));
  }
  assert.ok(!isApiCallerAllowed(req({}, "192.168.1.5"), hosts));
  assert.ok(allowedHosts("0.0.0.0", 1).size === 3);
});

test("relayed content types: media and data only, never active content", () => {
  for (const ct of ["video/mp2t", "video/MP2T", "audio/aac", "image/png", "application/octet-stream", "application/json; charset=utf-8",
    "application/vnd.apple.mpegurl", "text/vtt", "binary/octet-stream"]) assert.ok(relayedContentType(ct), ct);
  for (const ct of ["text/html", "text/html; charset=utf-8", "image/svg+xml", "application/xhtml+xml", "text/xml", "application/xml",
    "application/javascript", "text/javascript", "application/pdf", "multipart/x-mixed-replace"]) {
    assert.equal(relayedContentType(ct), null, ct);
  }
});

async function startServer(env) {
  const port = 20000 + Math.floor(Math.random() * 20000);
  const child = spawn(process.execPath, ["server.mjs"], { cwd: here, env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", ...env }, stdio: "pipe" });
  await new Promise((resolve, reject) => {
    child.stdout.on("data", (d) => String(d).includes("ready") && resolve());
    child.on("exit", (c) => reject(new Error(`server exited ${c}`)));
  });
  return { base: `http://127.0.0.1:${port}`, stop: () => child.kill() };
}

test("server: proxy guards, remote refusal, profile freshness", async () => {
  const profile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "prisme-")), "profile.json");
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), "prisme-dist-")); // never depends on a prior build
  const s = await startServer({ PRISME_PROFILE_FILE: profile, PRISME_DIST_DIR: dist });
  try {
    let r = await fetch(`${s.base}/api/proxy?url=${encodeURIComponent("http://169.254.169.254/latest/meta-data/")}`);
    assert.equal(r.status, 403);
    assert.equal(r.headers.get("access-control-allow-origin"), null);
    r = await fetch(`${s.base}/api/proxy?url=x`, { headers: { "X-Forwarded-For": "203.0.113.9" } });
    assert.equal(r.status, 403);
    assert.equal((await (await fetch(`${s.base}/api/health`, { headers: { "X-Forwarded-For": "203.0.113.9" } })).json()).proxy, false);
    r = await fetch(`${s.base}/api/profile`, { method: "POST", headers: { "Sec-Fetch-Site": "cross-site" }, body: "{}" });
    assert.equal(r.status, 403);
    r = await fetch(`${s.base}/api/profile`, { method: "POST", headers: { Origin: "http://evil.example" }, body: "{}" });
    assert.equal(r.status, 403);
    // DNS rebinding: fetch() cannot forge Host, so use a raw request.
    const rebound = await new Promise((resolve, reject) => {
      http.get(`${s.base}/api/health`, { headers: { Host: "evil.example" } }, (res) => { res.resume(); resolve(res.statusCode); }).on("error", reject);
    });
    assert.equal(rebound, 421);
    assert.equal((await fetch(`${s.base}/%2e%2e%2fpackage.json`)).status, 403);

    const post = (o) => fetch(`${s.base}/api/profile`, { method: "POST", body: JSON.stringify(o) });
    assert.equal((await post({ updatedAt: 200, customChannels: [1, 2, 3] })).status, 200);
    assert.equal((await post({ updatedAt: 100, customChannels: [1, 2, 3, 4, 5] })).status, 409); // older, bigger: refused
    assert.equal((await post({ updatedAt: 300, customChannels: [1] })).status, 200); // newer, smaller: accepted
    assert.deepEqual(JSON.parse(fs.readFileSync(profile, "utf8")).customChannels, [1]);
  } finally {
    s.stop();
  }
});

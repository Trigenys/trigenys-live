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
import { isPublicAddress, checkTarget, guardedGet, readCapped, isLocalRequest } from "./safe-upstream.mjs";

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
  const s = await startServer({ PRISME_PROFILE_FILE: profile });
  try {
    let r = await fetch(`${s.base}/api/proxy?url=${encodeURIComponent("http://169.254.169.254/latest/meta-data/")}`);
    assert.equal(r.status, 403);
    assert.equal(r.headers.get("access-control-allow-origin"), null);
    r = await fetch(`${s.base}/api/proxy?url=x`, { headers: { "X-Forwarded-For": "203.0.113.9" } });
    assert.equal(r.status, 403);
    assert.equal((await (await fetch(`${s.base}/api/health`, { headers: { "X-Forwarded-For": "203.0.113.9" } })).json()).proxy, false);
    r = await fetch(`${s.base}/api/profile`, { method: "POST", headers: { "Sec-Fetch-Site": "cross-site" }, body: "{}" });
    assert.equal(r.status, 403);

    const post = (o) => fetch(`${s.base}/api/profile`, { method: "POST", body: JSON.stringify(o) });
    assert.equal((await post({ updatedAt: 200, customChannels: [1, 2, 3] })).status, 200);
    assert.equal((await post({ updatedAt: 100, customChannels: [1, 2, 3, 4, 5] })).status, 409); // older, bigger: refused
    assert.equal((await post({ updatedAt: 300, customChannels: [1] })).status, 200); // newer, smaller: accepted
    assert.deepEqual(JSON.parse(fs.readFileSync(profile, "utf8")).customChannels, [1]);
  } finally {
    s.stop();
  }
});

// Outbound HTTP guard for server.mjs: only public unicast addresses, checked at
// connect time (no DNS-rebinding gap) and again on every redirect hop.
import http from "node:http";
import https from "node:https";
import dns from "node:dns";
import net from "node:net";

const blocked = new net.BlockList();
for (const [a, p] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16],
  ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
]) blocked.addSubnet(a, p, "ipv4");
for (const [a, p] of [
  ["::", 96], ["64:ff9b::", 96], ["100::", 64], ["2001::", 23], ["2001:db8::", 32],
  ["2002::", 16], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8],
]) blocked.addSubnet(a, p, "ipv6");

export function isPublicAddress(ip) {
  const family = net.isIP(ip);
  if (family === 4) return !blocked.check(ip, "ipv4");
  if (family !== 6) return false;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return isPublicAddress(mapped[1]);
  return !blocked.check(ip, "ipv6");
}

function guardedLookup(hostname, options, callback) {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err);
    const bad = addresses.find((a) => !isPublicAddress(a.address));
    if (bad || addresses.length === 0) {
      return callback(Object.assign(new Error(`Blocked address for ${hostname}`), { code: "EBLOCKED" }));
    }
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
}

export function checkTarget(raw) {
  let u;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  if (u.username || u.password) return null;
  const host = u.hostname.replace(/^\[|\]$/g, "");
  // IP literals skip the lookup hook, so check them here.
  if (net.isIP(host) && !isPublicAddress(host)) return null;
  if (host === "localhost" || host.endsWith(".localhost")) return null;
  return u;
}

function requestOnce(u, { headers, signal, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const mod = u.protocol === "https:" ? https : http;
    const req = mod.request(u, { method: "GET", headers, lookup: guardedLookup, signal, timeout: timeoutMs });
    req.on("response", resolve);
    req.on("timeout", () => req.destroy(Object.assign(new Error("Upstream timeout"), { code: "ETIMEDOUT" })));
    req.on("error", reject);
    req.end();
  });
}

/** GET with manual, re-validated redirects. Resolves { res, url } where res is an IncomingMessage. */
export async function guardedGet(raw, { headers = {}, signal, timeoutMs = 8000, maxRedirects = 5 } = {}) {
  let u = checkTarget(raw);
  for (let hop = 0; u; hop++) {
    const res = await requestOnce(u, { headers, signal, timeoutMs });
    const loc = res.headers.location;
    if (res.statusCode >= 300 && res.statusCode < 400 && loc) {
      res.resume();
      if (hop >= maxRedirects) throw Object.assign(new Error("Too many redirects"), { code: "EREDIRECT" });
      u = checkTarget(new URL(loc, u).toString());
      continue;
    }
    return { res, url: u.toString() };
  }
  throw Object.assign(new Error("Forbidden target"), { code: "EBLOCKED" });
}

/** Reads at most maxBytes of a response body as text, then drops the connection. */
export function readCapped(res, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    res.on("data", (c) => {
      size += c.length;
      if (size > maxBytes) {
        res.destroy();
        reject(Object.assign(new Error("Body too large"), { code: "ETOOBIG" }));
        return;
      }
      chunks.push(c);
    });
    res.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    res.on("error", reject);
  });
}

/** A request is local only if it reached us on loopback and was not forwarded by a reverse proxy. */
export function isLocalRequest(req) {
  const fwd = req.headers["x-forwarded-for"] || req.headers.forwarded || req.headers["x-real-ip"];
  const ra = req.socket.remoteAddress || "";
  return !fwd && (ra === "127.0.0.1" || ra === "::1" || ra === "::ffff:127.0.0.1");
}

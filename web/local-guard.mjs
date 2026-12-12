// Inbound guard for server.mjs: who may call the local API, which Host it answers to,
// which files it serves, and which upstream content types the proxy relays.
import fs from "node:fs";
import path from "node:path";

/** A request is local only if it reached us on loopback and was not forwarded by a reverse proxy. */
export function isLocalRequest(req) {
  const fwd = req.headers["x-forwarded-for"] || req.headers.forwarded || req.headers["x-real-ip"];
  const ra = req.socket.remoteAddress || "";
  return !fwd && (ra === "127.0.0.1" || ra === "::1" || ra === "::ffff:127.0.0.1");
}

/** Host headers this server answers to. Anything else is DNS rebinding or a misrouted request. */
export function allowedHosts(host, port) {
  const names = new Set(["127.0.0.1", "localhost", "[::1]"]);
  if (host && host !== "0.0.0.0" && host !== "::") names.add(host.includes(":") ? `[${host}]` : host);
  return new Set([...names].map((n) => `${n}:${port}`));
}

export function isAllowedHost(req, hosts) {
  return hosts.has(String(req.headers.host || "").toLowerCase());
}

/**
 * The API is for the page this server serves. Browsers always send Origin on POST and on
 * cross-origin requests; a request from another site, another port or a rebound name fails here.
 * Requests without Origin nor Sec-Fetch-Site come from local non-browser tools (curl, tests).
 */
export function isApiCallerAllowed(req, hosts) {
  if (!isLocalRequest(req)) return false;
  const site = req.headers["sec-fetch-site"];
  if (site && site !== "same-origin" && site !== "none") return false;
  const origin = req.headers.origin;
  if (origin === undefined) return true;
  try {
    const o = new URL(origin);
    return o.protocol === "http:" && hosts.has(o.host);
  } catch {
    return false; // includes Origin: null (sandboxed frames, file://)
  }
}

/**
 * Maps a URL path to a file inside root, or an HTTP status. Rejects malformed encodings,
 * NUL bytes, traversal (encoded or not), sibling directories sharing root's prefix and
 * symlinks that point outside root.
 */
export function resolveStatic(root, urlPath) {
  let p;
  try { p = decodeURIComponent(urlPath); } catch { return { status: 400 }; }
  if (p.includes("\0")) return { status: 400 };
  let base;
  try { base = fs.realpathSync(root); } catch { return { status: 404 }; }
  const inside = (f) => {
    const r = path.relative(base, f);
    return r === "" || (r.split(path.sep)[0] !== ".." && !path.isAbsolute(r));
  };
  if (p.endsWith("/")) p += "index.html";
  const wanted = path.resolve(base, `.${path.sep}${p}`);
  if (!inside(wanted)) return { status: 403 };
  let real;
  try {
    real = fs.realpathSync(wanted);
    if (fs.statSync(real).isDirectory()) real = fs.realpathSync(path.join(real, "index.html"));
  } catch {
    return { status: 404 };
  }
  if (!inside(real)) return { status: 403 }; // symlink escaping root
  return { file: real };
}

// Inert types only: an upstream must never get HTML, SVG, XML or script executed on our origin.
const RELAYABLE = /^(video\/[\w.+-]+|audio\/[\w.+-]+|image\/(?!svg)[\w.+-]+|application\/(octet-stream|mp4|json|(x-|vnd\.apple\.)mpegurl)|binary\/octet-stream|text\/(plain|vtt))$/;

/** Content-Type to send for a relayed body, or null when the type is refused. */
export function relayedContentType(upstreamType) {
  const base = String(upstreamType || "application/octet-stream").split(";")[0].trim().toLowerCase();
  if (!RELAYABLE.test(base)) return null;
  return base.startsWith("text/") ? `${base}; charset=utf-8` : base;
}

/** Headers on every proxied response: no sniffing, no scripts, not embeddable by other sites. */
export const RELAY_HEADERS = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; sandbox",
  "Cross-Origin-Resource-Policy": "same-origin",
};

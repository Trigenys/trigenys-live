// Publication perimeter (ADR-007): the public artifact must hold nothing from the internal
// Prisme tool. Forbidden items are derived from the internal sources themselves, so a new
// source, route or server file is covered without editing this script.
// Run: node scripts/verify-perimetre.mjs <public dist> [internal dist (positive control)]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const INTERNAL_SOURCES = ["src/internal", "src/scripts/prisme.ts", "src/data/prisme.ts"];
const SERVER_FILES = ["server.mjs", "safe-upstream.mjs", "local-guard.mjs", ".prisme-profile.json"];
const MARKER = 'name="prisme-perimetre"';
const TEXT = /\.(html|js|mjs|css|json|xml|txt|webmanifest|map|svg)$/i;

const walk = (p) => (fs.statSync(p).isDirectory() ? fs.readdirSync(p).flatMap((n) => walk(path.join(p, n))) : [p]);
const urlsIn = (files) => files.flatMap((f) => fs.readFileSync(f, "utf8").match(/https?:\/\/[a-z0-9.-]+(\/[^\s"'`)$<>]*)?/gi) ?? []);
const prefix = (u) => { const x = new URL(u); return [x.host, ...x.pathname.split("/").filter(Boolean).slice(0, 2)].join("/"); };

export function forbiddenTokens() {
  const internalFiles = INTERNAL_SOURCES.flatMap((p) => walk(path.join(web, p)));
  const publicFiles = walk(path.join(web, "src")).filter((f) => !internalFiles.includes(f) && /\.(astro|ts|js|mjs)$/.test(f));
  const pub = urlsIn(publicFiles);
  const pubHosts = new Set(pub.map((u) => new URL(u).host));
  const pubPrefixes = new Set(pub.map(prefix));
  const tokens = new Set();
  for (const u of urlsIn(internalFiles)) {
    const { host, hostname } = new URL(u);
    if (hostname === "127.0.0.1" || hostname === "localhost") continue;
    // A host the landing also uses (github.com) is narrowed to owner/repo.
    if (!pubHosts.has(host)) tokens.add(host);
    else if (!pubPrefixes.has(prefix(u))) tokens.add(prefix(u));
  }
  const server = fs.readFileSync(path.join(web, "server.mjs"), "utf8");
  for (const r of new Set(server.match(/"\/api\/[a-z-]+/g) ?? [])) tokens.add(r.slice(1));
  tokens.add(MARKER);
  return [...tokens];
}

export function scan(dist, tokens) {
  const found = [];
  for (const f of walk(dist)) {
    const rel = path.relative(dist, f).split(path.sep).join("/");
    if (/^prisme(\/|\.html$)/.test(rel)) found.push(`route: ${rel}`);
    if (SERVER_FILES.includes(path.basename(f))) found.push(`server file: ${rel}`);
    if (!TEXT.test(f)) continue;
    const text = fs.readFileSync(f, "utf8");
    for (const t of tokens) if (text.includes(t)) found.push(`${t} in ${rel}`);
  }
  return found;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [pub, internal] = process.argv.slice(2).map((p) => path.resolve(p));
  if (!pub || !fs.existsSync(pub)) { console.error("usage: verify-perimetre.mjs <public dist> [internal dist]"); process.exit(2); }
  const tokens = forbiddenTokens();
  const leaks = scan(pub, tokens);
  if (internal) {
    // Positive control: the same detectors must fire on the internal artifact, or they prove nothing.
    const hits = scan(internal, tokens);
    for (const need of ["route: prisme/index.html", MARKER]) {
      if (!hits.some((h) => h.startsWith(need))) leaks.push(`control: "${need}" not detected in ${path.basename(internal)}`);
    }
  }
  if (leaks.length) { console.error(`Perimetre public KO (${leaks.length}):\n  ${leaks.join("\n  ")}`); process.exit(1); }
  console.log(`Perimetre public OK: ${tokens.length} elements internes absents de ${path.basename(pub)}${internal ? ", controle positif OK" : ""}.`);
}

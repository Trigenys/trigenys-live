#!/usr/bin/env node
// Génère les images de genre via l'API Higgsfield (modèle SOUL) à partir de PROMPTS.md.
//
// Identifiants : variables HF_API_KEY_ID et HF_API_KEY_SECRET, ou à défaut un fichier
// hors dépôt (HF_ENV_FILE, sinon ~/.higgsfield.env) contenant ces deux lignes KEY=VALEUR.
// Ils ne sont jamais écrits ni affichés.
//
// Usage : node design/genre-images/generate.mjs [--only sport,info] [--plan]
// Idempotent : un genre dont les variantes existent déjà dans raw/ est sauté ;
// la même requête renvoie la même clé d'idempotence, donc un nouvel essai ne paie pas deux fois.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const RAW = join(HERE, "raw");
const LOG = join(RAW, "requests.json");
const ENDPOINT = "https://api.higgsfield.ai/higgsfield-ai/soul/standard";
const PARAMS = { aspect_ratio: "4:3", resolution: "1080p", batch_size: 4, enhance_prompt: false };

const args = process.argv.slice(2);
const plan = args.includes("--plan");
const onlyArg = args[args.indexOf("--only") + 1];
const only = args.includes("--only") && onlyArg ? new Set(onlyArg.split(",")) : null;

function parsePrompts() {
  const md = readFileSync(join(HERE, "PROMPTS.md"), "utf8");
  const re = /### .+? · `genre_(\w+)`\s+```text\s+([\s\S]+?)\s+```/g;
  return [...md.matchAll(re)].map((m) => ({ slug: m[1], prompt: m[2].trim() }));
}

function credentials() {
  let id = process.env.HF_API_KEY_ID, secret = process.env.HF_API_KEY_SECRET;
  if (id && secret) return `${id}:${secret}`;
  const file = process.env.HF_ENV_FILE || join(homedir(), ".higgsfield.env");
  if (existsSync(file)) {
    for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*(HF_API_KEY_ID|HF_API_KEY_SECRET)\s*=\s*"?([^"\s]+)"?\s*$/);
      if (m && m[1] === "HF_API_KEY_ID") id = m[2];
      if (m && m[1] === "HF_API_KEY_SECRET") secret = m[2];
    }
  }
  if (!id || !secret) {
    throw new Error(`Identifiants Higgsfield introuvables : définir HF_API_KEY_ID et HF_API_KEY_SECRET, ou les écrire dans ${file}.`);
  }
  return `${id}:${secret}`;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const done = (slug) => existsSync(join(RAW, `genre_${slug}-v1.jpg`));

async function api(url, auth, init = {}) {
  const res = await fetch(url, { ...init, headers: { Authorization: `Key ${auth}`, "Content-Type": "application/json", ...init.headers } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${res.status} ${url.replace(/\/requests\/.*/, "/requests/…")} : ${JSON.stringify(body).slice(0, 300)}`);
  return body;
}

async function generate(item, auth, log) {
  const payload = { prompt: item.prompt, ...PARAMS };
  const key = createHash("sha256").update(JSON.stringify(payload)).digest("hex").slice(0, 32);
  const sub = await api(ENDPOINT, auth, { method: "POST", body: JSON.stringify(payload), headers: { "Idempotency-Key": key } });
  log[item.slug] = { request_id: sub.request_id, idempotency_key: key };
  writeFileSync(LOG, JSON.stringify(log, null, 2));
  let st = sub, wait = 3000;
  for (let i = 0; i < 80 && !["completed", "failed", "nsfw", "canceled"].includes(st.status); i++) {
    await sleep(wait);
    wait = Math.min(15000, wait * 1.4);
    st = await api(sub.status_url, auth);
  }
  if (st.status !== "completed") throw new Error(`${item.slug} : statut ${st.status} ${st.error ? JSON.stringify(st.error) : ""}`);
  let n = 0;
  for (const img of st.images ?? []) {
    const buf = Buffer.from(await (await fetch(img.url)).arrayBuffer());
    writeFileSync(join(RAW, `genre_${item.slug}-v${++n}.jpg`), buf);
  }
  log[item.slug].variants = n;
  writeFileSync(LOG, JSON.stringify(log, null, 2));
  return n;
}

const items = parsePrompts().filter((p) => !only || only.has(p.slug));
const todo = items.filter((p) => !done(p.slug));
console.log(`${items.length} genre(s) demandé(s), ${todo.length} à générer, ${items.length - todo.length} déjà présent(s).`);
if (plan || todo.length === 0) process.exit(0);

mkdirSync(RAW, { recursive: true });
const auth = credentials();
const log = existsSync(LOG) ? JSON.parse(readFileSync(LOG, "utf8")) : {};
let failed = 0;
for (const item of todo) {
  try {
    console.log(`${item.slug} : ${await generate(item, auth, log)} variante(s)`);
  } catch (e) {
    failed++;
    console.error(String(e.message || e));
  }
}
process.exit(failed ? 1 : 0);

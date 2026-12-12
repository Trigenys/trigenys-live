// Mêmes cas que V6EngineTest.kt et V6MemoryTest.kt.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Memoire } from "./coeur.ts";
import { MoteurV6, type DebugV6 } from "./moteurv6.ts";
import { SessionMemoire, cleReseau, decodeMemoire, encodeMemoire, stockageMemoire } from "./memoire.ts";

let now = 0;
const moteur = (m: Memoire | null = null, reprise = false, debugs: DebugV6[] = []) => new MoteurV6(() => now, m, reprise, (d) => debugs.push(d));

test("sans piste, aucun choix", () => {
  assert.equal(moteur().choose(10), null);
});

test("le plafond devient le palier max ; sous le plus bas, on garde le plus bas", () => {
  const e = moteur();
  e.setTracks([500, 1000, 3000]);
  e.observe(10_000);
  e.setCap(1000);
  assert.ok(e.choose(30)! <= 1000);
  e.setCap(100);
  assert.equal(e.choose(30), 500);
});

test("le réseau n'est pas oublié au changement de chaîne", () => {
  const e = moteur();
  e.setTracks([400, 900, 3000]);
  e.observe(2000);
  e.onOutage(6);
  const cible = e.targetLatencyS();
  for (let i = 0; i < 6; i++) e.reset();
  e.setTracks([400, 900, 2500]);
  e.setCap(1000);
  assert.equal(e.targetLatencyS(), cible);
  assert.equal(e.choose(30), 900);
});

test("le panneau reçoit palier et cible", () => {
  const debugs: DebugV6[] = [];
  const e = moteur(null, false, debugs);
  e.setTracks([500, 1000]);
  e.observe(5000);
  e.choose(20);
  assert.equal(debugs.at(-1)!.tierKbps, e.choose(20));
  assert.equal(debugs.at(-1)!.targetS, e.targetLatencyS());
});

test("mémoire transmise au cœur avec ou sans reprise", () => {
  const m: Memoire = { target: 20, gaps: [[1, 8]] };
  assert.equal(moteur(m).memoryOut(), null); // aucun cœur : rien appris
  const nouvelle = moteur(m);
  const reprise = moteur(m, true);
  for (const e of [nouvelle, reprise]) {
    e.setTracks([500, 1000]);
    assert.equal(e.targetLatencyS(), 20);
  }
  assert.equal(nouvelle.memoryOut()!.gaps[0][0], 0.5);
  assert.equal(reprise.memoryOut()!.gaps[0][0], 1);
});

test("vitesse proche de 1 au nominal", () => {
  const e = moteur();
  e.setTracks([500, 1000]);
  const v = e.playbackSpeed(e.targetLatencyS(), e.targetLatencyS());
  assert.ok(Math.abs(v - 1) < 0.05);
});

const m: Memoire = { target: 4.5, gaps: [[1, 2.5], [0.5, 0.75]] };

test("mémoire : aller-retour du format", () => {
  assert.deepEqual(decodeMemoire(encodeMemoire(m)), m);
  assert.deepEqual(decodeMemoire(encodeMemoire({ target: 3, gaps: [] })), { target: 3, gaps: [] });
});

test("mémoire : entrée illisible ignorée", () => {
  for (const s of [null, "", "abc", "4.5", "4.5;1.0", "NaN;", "-1;", "4.5;1.0:x", "4.5;-1:2", ";"]) assert.equal(decodeMemoire(s), null, String(s));
});

test("session : nouvelle au démarrage et au changement de réseau, reprise sinon", () => {
  const s = new SessionMemoire();
  let reads = 0;
  const disk = () => { reads++; return m; };
  assert.deepEqual(s.open("wifi", disk), { memoire: m, reprise: false });
  assert.deepEqual(s.open("wifi", disk), { memoire: m, reprise: false });
  assert.equal(reads, 1);
  const out: Memoire = { target: 6, gaps: [] };
  assert.ok(s.close("wifi", "wifi", out));
  assert.deepEqual(s.open("wifi", disk), { memoire: out, reprise: true });
  assert.deepEqual(s.open("cellular", disk), { memoire: m, reprise: false });
  assert.deepEqual(s.open("wifi", disk), { memoire: m, reprise: false });
  assert.equal(reads, 3);
});

test("session : mémoire apprise pendant un changement de réseau non gardée", () => {
  const s = new SessionMemoire();
  s.open("wifi", () => null);
  assert.equal(s.close("wifi", "cellular", m), false);
  assert.deepEqual(s.open("wifi", () => null), { memoire: null, reprise: false });
});

test("clé réseau : type de connexion, sinon web", () => {
  assert.equal(cleReseau({ connection: { type: "wifi" } }), "wifi");
  assert.equal(cleReseau({}), "web");
  assert.equal(cleReseau(undefined), "web");
});

test("stockage : absent ou refusé, sans erreur", () => {
  const g = globalThis as { localStorage?: unknown };
  const avant = g.localStorage;
  try {
    g.localStorage = { getItem() { throw new Error("refusé"); }, setItem() { throw new Error("quota"); } };
    assert.equal(stockageMemoire.load("wifi"), null);
    stockageMemoire.save("wifi", "1;");
    const map = new Map<string, string>();
    g.localStorage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
    stockageMemoire.save("wifi", "20;1:8");
    assert.equal(stockageMemoire.load("wifi"), "20;1:8");
    assert.equal(stockageMemoire.load("cellular"), null);
  } finally {
    g.localStorage = avant;
  }
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { chaineIndisponible, entreeSuivante, estPerime, fluxIndisponible, ordonnerFlux, reseauProuve, reseauSuspect,
  ressourceSuivante, verdictErreur, verdictHttp, type EntreeSante } from "./sante.ts";
import { retardDirect } from "./direct.ts";
import { Reserve } from "./reserve.ts";
import { runPool } from "./pool.ts";

const T = 1_800_000_000_000;
const MIN = 60e3, H = 60 * MIN;

test("un échec passager isolé ne masque pas, deux de suite masquent, un succès efface", () => {
  const un = entreeSuivante(undefined, "transient", T, true);
  assert.equal(fluxIndisponible(un, T), false);
  assert.equal(estPerime(un, T + 30e3), false);
  assert.equal(estPerime(un, T + MIN), true);
  const deux = entreeSuivante(un, "transient", T + MIN, true);
  assert.equal(fluxIndisponible(deux, T + MIN), true);
  assert.equal(estPerime(deux, T + 2 * MIN), false);
  assert.equal(estPerime(deux, T + 2 * H), true);
  assert.equal(fluxIndisponible(entreeSuivante(deux, "ok", T + 2 * MIN, true), T + 2 * MIN), false);
});

test("un échec du lecteur masque tout de suite", () => {
  assert.equal(fluxIndisponible(entreeSuivante(undefined, "transient", T, true, 2), T), true);
});

test("réseau de l'utilisateur en panne : aucun échec passager compté", () => {
  assert.equal(entreeSuivante(undefined, "transient", T, false, 2), undefined);
  const ok: EntreeSante = { s: "ok", at: T };
  assert.equal(entreeSuivante(ok, "transient", T + MIN, false, 2), ok);
  assert.equal(reseauProuve(0, T), false);
  assert.equal(reseauProuve(T - MIN, T), true);
});

test("une panne passagère n'efface pas un verdict définitif valable, un inconnu ne change rien", () => {
  const mort: EntreeSante = { s: "dead", at: T };
  assert.equal(entreeSuivante(mort, "transient", T + H, true), mort);
  assert.equal(entreeSuivante(mort, "unknown", T + H, true), mort);
});

test("entrées déjà enregistrées sans compteur : lues sans masquer à tort", () => {
  assert.equal(fluxIndisponible({ s: "transient", at: T }, T), false);
  assert.equal(fluxIndisponible({ s: "dead", at: T }, T), true);
});

test("masquage tenu jusqu'à revérification, sept jours au plus", () => {
  const mort: EntreeSante = { s: "dead", at: T };
  assert.equal(estPerime(mort, T + 48 * H), true);
  assert.equal(fluxIndisponible(mort, T + 48 * H), true);
  assert.equal(fluxIndisponible(mort, T + 8 * 24 * H), false);
});

test("chaîne masquée seulement si tous ses flux sont injouables ; flux jouables essayés d'abord", () => {
  const sante = new Map<string, EntreeSante>([["a", { s: "dead", at: T }], ["b", { s: "ok", at: T }]]);
  assert.equal(chaineIndisponible(["a", "b"], sante, T), false);
  assert.equal(chaineIndisponible(["a"], sante, T), true);
  assert.equal(chaineIndisponible([], sante, T), false);
  assert.deepEqual(ordonnerFlux(["a", "b", "c"], sante, T), ["b", "c", "a"]);
});

test("verdicts HTTP et erreurs hls.js", () => {
  assert.deepEqual([200, 401, 403, 404, 429, 451, 502, 0].map(verdictHttp),
    ["ok", "auth", "geo", "dead", "transient", "geo", "transient", "transient"]);
  assert.equal(verdictErreur("manifestLoadError", 404), "dead");
  assert.equal(verdictErreur("fragLoadError", 404), "transient");
  assert.equal(verdictErreur("fragLoadError", 403), "geo");
  assert.equal(verdictErreur("manifestParsingError", 200), "incompatible");
  assert.equal(verdictErreur("manifestLoadTimeOut"), "transient");
});

test("suite du contrôle : variante d'un manifeste maître, dernier segment d'une playlist", () => {
  assert.deepEqual(ressourceSuivante("#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nbas.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=2\nhaut.m3u8"),
    { type: "playlist", uri: "bas.m3u8" });
  assert.deepEqual(ressourceSuivante("#EXTM3U\r\n#EXTINF:4,\r\n1.ts\r\n#EXTINF:4,\r\n2.ts\r\n"), { type: "segment", uri: "2.ts" });
  assert.equal(ressourceSuivante("#EXTM3U\n#EXT-X-TARGETDURATION:4"), null);
});

test("retard du direct : six segments, 30 s au plus, jamais au bord de la fenêtre", () => {
  assert.equal(retardDirect({ totalduration: 120, targetduration: 4 }), 24);
  assert.equal(retardDirect({ totalduration: 600, targetduration: 6 }), 30);
  assert.equal(retardDirect({ totalduration: 36, targetduration: 6 }), 24);
});

test("retard du direct : fenêtre courte, segments longs ou HOLD-BACK supérieur, hls.js décide", () => {
  assert.equal(retardDirect({ totalduration: 18, targetduration: 6 }), null);
  assert.equal(retardDirect({ totalduration: 600, targetduration: 10 }), null);
  assert.equal(retardDirect({ totalduration: 600, targetduration: 4, holdBack: 28 }), null);
  assert.equal(retardDirect({ totalduration: 0, targetduration: 0 }), null);
});

test("réserve : une seule lecture, rendue une fois, jetée si ancienne ou remplacée", () => {
  let detruites = 0;
  const lecture = () => ({ destroy: () => { detruites++; } });
  const r = new Reserve<{ destroy(): void }>();
  const a = lecture();
  r.poser("a", a, T);
  assert.equal(r.prendre("b", T), null);
  assert.equal(r.garde(a), true);
  assert.equal(r.prendre("a", T), a);
  assert.equal(r.garde(a), false);
  assert.equal(r.prendre("a", T), null);
  assert.equal(detruites, 0);
  r.poser("a", lecture(), T);
  r.poser("b", lecture(), T);
  assert.equal(detruites, 1);
  assert.equal(r.prendre("b", T + 6 * MIN), null);
  r.vider();
  assert.equal(detruites, 2);
});

test("groupe de tâches : se termine avec ou sans suivi, une erreur ne bloque pas les autres", async () => {
  const travail = async (n: number) => { if (n === 2) throw new Error("panne"); return n * 10; };
  assert.deepEqual([...await runPool([1, 2, 3], () => "a", travail)], [10, undefined, 30]);
  const suivi: number[] = [];
  await runPool([1, 2, 3], String, travail, (n) => suivi.push(n), 1);
  assert.deepEqual(suivi, [1, 2, 3]);
});

test("réseau lent : une majorité de pannes passagères ne compte pas contre les chaînes", () => {
  assert.equal(reseauSuspect(["ok", "transient", "transient"]), true);
  assert.equal(reseauSuspect(["ok", "ok", "transient", "transient"]), false);
  assert.equal(reseauSuspect(["ok", "dead", "dead"]), false);
  assert.equal(reseauSuspect(["transient"]), false);
});

// Mêmes cas que OutageDetectorTest.kt et ThroughputMeterTest.kt.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DetecteurCoupure, OUTAGE_GAP_MIN_S, OUTAGE_THRESHOLD_KBPS, OUTAGE_WINDOW_S } from "./coupure.ts";
import { MesureTransfert, debitRepli } from "./debit.ts";

function detecteur() {
  const events: Array<[number, number]> = [];
  return { d: new DetecteurCoupure((n, dead) => events.push([n, dead])), events };
}

/** Flux à 200 kbit/s (2 500 o / 0,1 s) pendant 1 s, trou net de g s, reprise du même flux pendant 1 s. */
function fluxAvecTrou(g: number) {
  const { d, events } = detecteur();
  d.onTransferStart(0);
  for (let i = 1; i <= 10; i++) d.onBytes(i * 0.1, 2500);
  const reprise = 1 + g;
  for (let i = 1; i <= 10; i++) d.onBytes(reprise + i * 0.1, 2500);
  d.onTransferEnd(reprise + 1);
  return events;
}

function tempsMort(events: Array<[number, number]>, attendu: number) {
  assert.equal(events.length, 1);
  assert.ok(Math.abs(events[0][1] - attendu) <= 0.1, `${events[0][1]} ≠ ${attendu}`);
}

test("constantes identiques à Android", () => {
  assert.deepEqual([OUTAGE_THRESHOLD_KBPS, OUTAGE_WINDOW_S, OUTAGE_GAP_MIN_S], [50, 1, 0.2]);
});

for (const g of [0.3, 0.9, 2, 5]) test(`trou net de ${g} s`, () => tempsMort(fluxAvecTrou(g), g));

test("trou sous le minimum non compté", () => assert.deepEqual(fluxAvecTrou(0.1), []));

test("rafale de rattrapage n'efface pas le trou", () => {
  const { d, events } = detecteur();
  d.onTransferStart(0);
  for (let i = 1; i <= 10; i++) d.onBytes(i * 0.1, 2500);
  d.onBytes(3.1, 50_000);
  for (let i = 1; i <= 10; i++) d.onBytes(3.1 + i * 0.1, 2500);
  d.onTransferEnd(4.1);
  tempsMort(events, 2);
});

test("trou avec arrivées rapprochées (10 ms à 800 kbit/s)", () => {
  const { d, events } = detecteur();
  d.onTransferStart(0);
  for (let i = 1; i <= 100; i++) d.onBytes(i * 0.01, 1000);
  for (let i = 1; i <= 100; i++) d.onBytes(2.5 + i * 0.01, 1000);
  d.onTransferEnd(3.5);
  tempsMort(events, 1.5);
});

test("filet continu à 30 kbit/s pendant 3 s", () => {
  const { d, events } = detecteur();
  d.onTransferStart(0);
  for (let i = 1; i <= 30; i++) d.onBytes(i * 0.1, 375);
  d.onTransferEnd(3);
  tempsMort(events, 3);
});

test("80 kbit/s continu n'est pas une panne", () => {
  const { d, events } = detecteur();
  d.onTransferStart(0);
  for (let i = 1; i <= 50; i++) d.onBytes(i * 0.1, 1000);
  d.onTransferEnd(5);
  assert.deepEqual(events, []);
});

test("transfert normal sans panne", () => {
  const { d, events } = detecteur();
  d.onTransferStart(0);
  for (let i = 1; i <= 20; i++) d.onBytes(i * 0.1, 25_000);
  d.onTransferEnd(2);
  assert.deepEqual(events, []);
});

test("panne en cours à la fin du transfert", () => {
  const { d, events } = detecteur();
  d.onTransferStart(0);
  d.onBytes(2, 0);
  d.onTransferEnd(2);
  tempsMort(events, 2);
});

test("fin normale sans silence ne signale rien", () => {
  const { d, events } = detecteur();
  d.onTransferStart(0);
  for (let i = 1; i <= 10; i++) d.onBytes(i * 0.1, 25_000);
  d.onTransferEnd(1.1);
  assert.deepEqual(events, []);
});

test("débit : démarrage lent exclu (seconde moitié)", () => {
  const m = new MesureTransfert(0);
  m.onBytes(2, 20_000);
  m.onBytes(3, 500_000);
  m.onBytes(4, 500_000);
  m.onEnd(4);
  assert.ok(Math.abs(m.kbps()! - 4000) < 1e-6);
});

test("débit : repli sur le total si la moitié est trop courte", () => {
  const m = new MesureTransfert(0);
  m.onBytes(1, 100_000);
  m.onBytes(1.04, 100_000);
  m.onEnd(1.04);
  assert.ok(Math.abs(m.kbps()! - (200_000 * 8) / 1000 / 1.04) < 1e-6);
});

test("débit : sans octet, rien ; repli hls.js loaded/(end−first)", () => {
  const m = new MesureTransfert(0);
  m.onEnd(1);
  assert.equal(m.kbps(), null);
  assert.equal(debitRepli(500_000, 1000, 2000), 4000);
  assert.equal(debitRepli(0, 1000, 2000), null);
});

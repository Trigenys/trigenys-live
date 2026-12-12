import { test } from "node:test";
import assert from "node:assert/strict";
import { ElastiqueV6 } from "./coeur.ts";

function vecu(): ElastiqueV6 {
  const c = new ElastiqueV6([400, 1200, 3000]);
  for (const x of [2500, 3000, 800, 2800]) c.observe(x);
  c.onOutage(50, 6);
  c.onStall(60);
  c.onSegmentAppended(70, 20, 20);
  c.chooseBitrate(80, 30, 20);
  return c;
}

test("setLadder ne touche pas l'état réseau", () => {
  const c = vecu();
  const [est, mem, cible, risque] = [c.estimate(), c.memoryOut(), c.target, c.factor(30)];
  c.setLadder([400, 900]);
  assert.equal(c.estimate(), est);
  assert.deepEqual(c.memoryOut(), mem);
  assert.equal(c.target, cible);
  assert.equal(c.factor(30), risque);
});

test("cur ramené au palier valide le plus proche", () => {
  const c = new ElastiqueV6([400, 1200, 3000]);
  c.setCur(3000);
  c.setLadder([400, 900]);
  assert.equal(c.cur, 900);
  c.setLadder([500, 1000, 5000]);
  assert.equal(c.cur, 1000);
});

test("choose après setLadder reste dans l'échelle", () => {
  const c = vecu();
  c.setLadder([400, 900]);
  assert.ok([400, 900].includes(c.chooseBitrate(100, 30, 20)));
});

test("reprise sans division contre nouvelle session", () => {
  const m = { target: 20, gaps: [[1, 8]] as [number, number][] };
  assert.equal(new ElastiqueV6(undefined, m, 1, true).memoryOut().gaps[0][0], 1);
  assert.equal(new ElastiqueV6(undefined, m).memoryOut().gaps[0][0], 0.5);
});

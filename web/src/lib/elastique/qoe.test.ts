// Rejoue 3 traces complètes de 600 s (qoe_v6.json) : la QoE doit retrouver celle du simulateur Python à 0,5 %.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ElastiqueV6 } from "./coeur.ts";
import { simuler, type Resultat } from "./simulation.ts";

const qoe = JSON.parse(readFileSync(new URL("../../../../rd/conformite/qoe_v6.json", import.meta.url), "utf8"));

for (const run of qoe.runs) {
  test(`QoE de bout en bout : ${run.name}`, () => {
    const got = simuler(qoe.engine, new ElastiqueV6(qoe.engine.LADDER, null, 1), run.trace);
    const exp: Resultat = run.expected;
    for (const k of Object.keys(exp) as (keyof Resultat)[]) {
      const tol = Math.max(qoe.tolerance_relative * Math.abs(exp[k]), 1e-9);
      assert.ok(Math.abs(got[k] - exp[k]) <= tol, `${run.name} ${k} : ${got[k]} != ${exp[k]}`);
    }
  });
}

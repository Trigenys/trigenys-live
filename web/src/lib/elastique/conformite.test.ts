// Rejoue rd/conformite/vecteurs_v6.json : décisions discrètes identiques, valeurs continues à 1e-9.
// Lancer : node --test src/lib/elastique/   (Node ≥ 22.18 ou 24 : TypeScript natif)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ElastiqueV6, type Memoire } from "./coeur.ts";

const TOL = 1e-9;
const vecteurs = JSON.parse(readFileSync(new URL("../../../../rd/conformite/vecteurs_v6.json", import.meta.url), "utf8"));

const proche = (a: number | null, b: number | null, msg: string) => {
  if (a === null || b === null) return assert.equal(a, b, msg);
  assert.ok(Math.abs(a - b) <= TOL, `${msg} : ${a} != ${b}`);
};

vecteurs.sessions.forEach((s: any, n: number) => {
  test(`session ${n} ${s.name}`, () => {
    const st = new ElastiqueV6(s.ladder, s.memory_in as Memoire | null, s.min_gain);
    assert.equal(st.startLatency(), s.start_latency, "start_latency");
    s.events.forEach((e: any[], i: number) => {
      const m = `#${i} ${e[0]}`;
      switch (e[0]) {
        case "observe": st.observe(e[1]); break;
        case "stall": st.onStall(e[1]); break;
        case "outage": st.onOutage(e[1], e[2]); break;
        case "set_cur": st.setCur(e[1]); break;
        case "segment":
          st.onSegmentAppended(e[1], e[2], e[3]);
          proche(st.target, e[4], m);
          break;
        case "choose": {
          const r = st.chooseBitrate(e[1], e[2], e[3]);
          const est = st.estimate();
          assert.equal(r, e[4], m);
          proche(est, e[5], m + " estimation");
          proche(est === null ? null : st.factor(e[2]), e[6], m + " facteur");
          break;
        }
        case "abandon": assert.equal(st.shouldAbandon(e[1], e[2]), e[3], m); break;
        case "pick": {
          const out = st.pickReplacement(e[1], e[2], e[3].map(([start, r]: number[]) => ({ start, r })), e[4]);
          assert.deepEqual(out === null ? null : [out.seg.start, out.rate], e[5], m);
          break;
        }
        case "rate_run": {
          const [, count, dt, buf0, lat0, every, outs] = e;
          let buf = buf0, lat = lat0, j = 0;
          for (let q = 0; q < count; q++) {
            const v = st.playbackRate(buf, lat, dt);
            if (q % every === 0 || q === count - 1) proche(v, outs[j++], `${m} pas ${q}`);
            buf -= v * dt;
            lat += dt - v * dt;
          }
          break;
        }
        default: assert.fail(`évènement inconnu ${e[0]}`);
      }
    });
    const out = st.memoryOut();
    proche(out.target, s.memory_out.target, "mémoire cible");
    assert.equal(out.gaps.length, s.memory_out.gaps.length, "mémoire taille");
    out.gaps.forEach(([a, g], k) => {
      proche(a, s.memory_out.gaps[k][0], `mémoire poids ${k}`);
      proche(g, s.memory_out.gaps[k][1], `mémoire durée ${k}`);
    });
  });
});

"""
Trigenys Live - v8.1 : la v8 (planificateur 60 s + prévision Sprout) avec trois protections.

  1. Repli selon le TAMPON : si tampon < K x segment + besoin de coupure appris (moyenne + 3 écarts-types
     des trous réseau vus, comme la v4), on applique la règle de la v6.
  2. Planification « pire raisonnable » (CVaR) : la prévision Sprout donne 3 scénarios
     (quantiles 10 %, 50 %, 90 % d'une marche au hasard du log-débit) ; un plan est noté sur la moyenne
     de ses ALPHA pires scénarios (ALPHA = 1/3 : le pire seul ; 1 : la moyenne, comme la v8).
  3. Réseaux faibles fabriqués pour l'apprentissage : traces norvégiennes d'apprentissage au débit
     divisé par 4, avec des coupures de 3 à 15 s ajoutées (environ une par minute).
     Un terrain de test du même type est fabriqué à partir des traces norvégiennes de TEST (autre graine).
"""
import math
import random

import simulateur_v4 as V4
import simulateur_v6 as V6
import simulateur_v8_predicteurs as P8
from simulateur_v2 import SEG, LADDER

Z3 = [(-1.2816, 1 / 3), (0.0, 1 / 3), (1.2816, 1 / 3)]      # quantiles 10 %, 50 %, 90 %


def degrade(trace, seed, factor=4.0, per_min=1.0):
    rng = random.Random(seed)
    out = [v / factor for v in trace]
    s = 0
    while s < len(out):
        s += int(rng.expovariate(per_min / 60.0)) + 1
        d = rng.randint(3, 15)
        for k in range(s, min(len(out), s + d)):
            out[k] = 0.0
        s += d
    return out


def nets81(split):
    base = dict(V6.nets(split))
    if split == "train":
        nor = V4.norway_split()[0][:30]
        base["Norvège dégradée (apprentissage)"] = [degrade(t, 9000 + i) for i, t in enumerate(nor)]
    else:
        nor = V4.norway_split()[1][:30]
        base["Norvège dégradée (test)"] = [degrade(t, 5000 + i) for i, t in enumerate(nor)]
    return base


class V81(P8.Predictive):
    def __init__(self, ladder, memory=None, k=2.0, alpha=1 / 3):
        super().__init__(ladder, memory, kind="Sprout")
        self.k, self.alpha = k, alpha

    def scenarios(self):
        r = self.hist_r
        if not r:
            return [(1.0, [LADDER[0]] * P8.H)]
        lr = [math.log(max(x, 1.0)) for x in r[-10:]]
        ts = self.hist_t[-10:]
        est = math.exp(sum(lr[-3:]) / len(lr[-3:]))
        d = [((lr[i] - lr[i - 1]) ** 2) / max(ts[i] - ts[i - 1], 1.0) for i in range(1, len(lr))]
        sig = math.sqrt(sum(d) / len(d)) if d else 0.3
        return [(w, [est * math.exp(z * sig * math.sqrt(h + 1)) for h in range(P8.H)]) for z, w in Z3]

    def choose_bitrate(self, t, buffer_s, latency):
        self.now = t
        floor = self.k * SEG + self.gap_need()
        if not self.hist_r or buffer_s < floor:
            return V6.ElastiqueV6.choose_bitrate(self, t, buffer_s, latency)
        scen = [P8.Prevision(s, t) for _, s in self.scenarios()]
        nworst = max(1, round(self.alpha * len(scen)))
        n = int(math.ceil(P8.H / SEG)); m = 1 + (n - 1) // 2
        best, best_r = -1e18, self.ladder[0]
        for a in self.ladder:
            for b in self.ladder:
                for c in self.ladder:
                    seq = [a] + [b] * (m - 1) + [c] * (n - m)
                    scores = sorted(self.plan(t, buffer_s, seq, f) for f in scen)
                    sc = sum(scores[:nworst]) / nworst
                    if sc > best:
                        best, best_r = sc, a
        self.cur = self.last_r = best_r
        return best_r


def eval81(args):
    """(nom, 'train'|'test', k, alpha) -> (nom, {réseau: [lignes]}) ; nom 'v6' = référence."""
    name, split, k, alpha = args
    V6.SLOW_START = True
    out = {}
    for net, trs in nets81(split).items():
        rows, mem = [], None
        for tr in trs:
            st = V6.ElastiqueV6(LADDER, mem, steady=True, replace=True) if name == "v6" else V81(LADDER, mem, k, alpha)
            rows.append(V6.simulate(st, tr))
            mem = st.memory_out()
        out[net] = rows
    return name, out

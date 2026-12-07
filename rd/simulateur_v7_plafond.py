"""
Trigenys Live - plafonds théoriques (« oracles ») pour situer la v6.

Un oracle connaît le futur de la trace réseau. Aucun algorithme réel ne peut faire mieux que lui
(au modèle près), donc l'écart v6 -> oracle mesure ce qu'une meilleure prédiction peut encore apporter.

  A. Oracle de QUALITÉ, horizon H secondes : à chaque segment, il essaie toutes les suites
     « qualité a pour ce segment, puis b, puis c » sur l'horizon (216 plans), calcule les temps de
     téléchargement exacts avec le vrai débit futur, et garde la meilleure (QoE : qualité - variations
     - 4,3 x coupure). Le reste (retard, remplacement, vitesse) est celui de la v6.
  B. Oracle de RETARD, horizon W secondes : retard cible = juste de quoi couvrir la plus longue
     coupure des W prochaines secondes (+ 2 segments + 1 s), au lieu de la règle apprise de la v4.
     Le choix de qualité est celui de la v6.
  C. Plafond = A (60 s) + B (300 s).
Ces oracles sont des heuristiques clairvoyantes : le vrai optimum est au moins aussi bon qu'eux.
Limite : les oracles planifient sans le démarrage lent de TCP, que le moteur applique quand même.
"""
import bisect
import math

import simulateur_v6 as V6
from simulateur_v2 import SEG, RTT, LADDER


class Futur:
    """Accès au débit futur : kbit cumulés par seconde, temps pour télécharger une taille donnée."""

    def __init__(self, trace):
        self.tr = trace
        self.cum = [0.0]
        for v in trace:
            self.cum.append(self.cum[-1] + v)

    def C(self, t):
        s = int(t)
        if s >= len(self.tr):
            return self.cum[-1] + (t - len(self.tr)) * self.tr[-1]
        return self.cum[s] + (t - s) * self.tr[s]

    def finish(self, t0, size):
        """Instant où size kbit sont reçus en démarrant à t0 (après un aller-retour)."""
        t = t0 + RTT
        target = self.C(t) + size
        if target > self.cum[-1]:
            return len(self.tr) + (target - self.cum[-1]) / max(self.tr[-1], 1.0)
        i = bisect.bisect_left(self.cum, target)       # cum[i] >= target
        s = i - 1
        rate = max(self.tr[s], 1e-6)
        return max(t, s + (target - self.cum[s]) / rate)

    def longest_gap(self, t0, w):
        a, b = int(t0), min(len(self.tr), int(t0 + w))
        best = run = 0
        for s in range(a, b):
            run = run + 1 if self.tr[s] < 50 else 0
            best = max(best, run)
        return best


class OracleV6(V6.ElastiqueV6):
    def __init__(self, ladder, memory=None, trace=None, h_quality=None, w_latency=None):
        super().__init__(ladder, memory, steady=True, replace=True)
        self.f = Futur(trace)
        self.hq, self.wl = h_quality, w_latency

    # --- A : qualité clairvoyante
    def plan_score(self, t0, b0, seq):
        t, b, last, score = t0, b0, self.cur, 0.0
        for i, r in enumerate(seq):
            start = max(t, t0 + i * SEG)
            if i > 0:                                   # attente de publication : le tampon se vide
                b -= start - t
                if b < 0:
                    score -= 4.3 * (-b)
                    b = 0.0
            fin = self.f.finish(start, r * SEG)
            b -= fin - start
            if b < 0:
                score -= 4.3 * (-b)
                b = 0.0
            b += SEG
            score += r / 1000
            if last is not None:
                score -= abs(r - last) / 1000
            last, t = r, fin
        return score

    def choose_bitrate(self, t, buffer_s, latency):
        if self.hq is None:
            return super().choose_bitrate(t, buffer_s, latency)
        self.now = t
        n = max(1, int(math.ceil(self.hq / SEG)))
        m = 1 + (n - 1) // 2                      # plan en 3 morceaux : a, puis b, puis c
        best, best_r = -1e18, self.ladder[0]
        for a in self.ladder:
            for b in self.ladder:
                for c in (self.ladder if n > 2 else [b]):
                    seq = ([a] + [b] * (m - 1) + [c] * (n - m))[:n]
                    sc = self.plan_score(t, buffer_s, seq)
                    if sc > best:
                        best, best_r = sc, a
        self.cur = self.last_r = best_r
        return best_r

    # --- B : retard clairvoyant
    def on_segment(self, t, buffer_s, latency):
        if self.wl is None:
            return super().on_segment(t, buffer_s, latency)
        self.now = t
        need = self.f.longest_gap(t, self.wl) + 2 * SEG + 1.0
        self.target = max(self.FLOOR, min(self.max_lat, math.ceil(need)))


VARIANTES = {
    "v6 (réelle)": dict(),
    "A. qualité clairvoyante 10 s": dict(h_quality=10),
    "A. qualité clairvoyante 30 s": dict(h_quality=30),
    "A. qualité clairvoyante 60 s": dict(h_quality=60),
    "B. retard clairvoyant 60 s": dict(w_latency=60),
    "B. retard clairvoyant 300 s": dict(w_latency=300),
    "C. plafond (A 60 s + B 300 s)": dict(h_quality=60, w_latency=300),
}


def eval_variante(name):
    V6.SLOW_START = True
    opts = VARIANTES[name]
    out = {}
    for net, trs in V6.nets("test").items():
        rows, mem = [], None
        for tr in trs:
            st = OracleV6(LADDER, mem, trace=tr, **opts)
            rows.append(V6.simulate(st, tr))
            mem = st.memory_out()
        out[net] = rows
    return name, out

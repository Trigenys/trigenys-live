"""
Trigenys Live - simulateur R&D, version 3 : « direct élastique v3 ».

S'appuie sur simulateur_v2.py (même moteur de simulation) et ajoute :
  - des traces cellulaires réelles AVEC coupures (Winstein et al., NSDI 2013, publiées avec mahimahi) :
    3G UMTS, 3G EVDO très faible, 4G LTE AT&T et Verizon, en voiture ;
  - la stratégie v3 = la v2, plus :
      1. mesure des « trous » réseau (secondes sans aucun octet reçu pendant un téléchargement)
         et retard cible qui couvre 99 % d'entre eux : moyenne + 3 écarts-types, l'idée du
         « safe offset » d'ExoPlayer (DefaultLivePlaybackSpeedControl) ;
      2. mémoire d'une session à l'autre : retard atteint et trous vus sur ce réseau ;
      3. vitesse proportionnelle à l'écart (ExoPlayer), zone morte de 2 % (LoL+ / dash.js),
         jamais plus de 4 % d'écart hors urgence ; 0,92 seulement si le buffer est presque vide ;
      4. mode sport « souple » : plafond 20 s, relevé à 30 s si le réseau est trop troué.
  Pistes testées puis écartées : démarrage à une qualité tirée de la mémoire (démarrage 2 à 3 fois
  plus lent), choix de qualité indexé sur le buffer visé (un peu moins bon que celui de la v2).

Usage : python3 simulateur_v3.py [resultats_v3.json]
"""
import json
import os
import statistics
import sys

import simulateur_v2 as V2
from simulateur_v2 import SEG, DURATION, LADDER, simulate, synth_trace, real_trace, real_traces

HERE = os.path.dirname(os.path.abspath(__file__))


# ------------------------------------------------------------------ traces cellulaires (mahimahi)
def mahimahi_trace(path, offset_s):
    """Fichier mahimahi : une ligne = une occasion d'envoyer 1 paquet de 1500 octets à cet instant (ms).
    -> débit kbit/s par seconde, à partir de offset_s, rejoué en boucle."""
    with open(path) as f:
        ts = [int(l) for l in f if l.strip()]
    total = ts[-1] // 1000 + 1
    per_s = [0] * total
    for t in ts:
        per_s[t // 1000] += 1
    kbps = [c * 1500 * 8 / 1000 for c in per_s]
    return [kbps[(offset_s + s) % total] for s in range(DURATION + 120)]


CELL = {
    "3G UMTS (T-Mobile)": "TMobile-UMTS-driving.down",
    "3G EVDO très faible (Verizon)": "Verizon-EVDO-driving.down",
    "4G LTE (AT&T)": "ATT-LTE-driving.down",
    "4G LTE (Verizon)": "Verizon-LTE-driving.down",
}


def cellular_sets(n=15):
    d = os.path.join(HERE, "traces_cellulaires")
    return {k: [mahimahi_trace(os.path.join(d, f), 60 * i) for i in range(n)] for k, f in CELL.items()}


# ------------------------------------------------------------------ v3
class ElastiqueV3(V2.ElastiqueV2):
    """Direct élastique v3 = v2 + mesure statistique des trous réseau + mémoire + vitesse plus douce."""
    name = "G. Élastique v3"
    K_SPEED = 0.01           # vitesse = 1 + 0,01 x écart (s) : contrôle proportionnel, comme ExoPlayer
    DEAD = 0.02              # zone morte : 2 % du retard cible (comme LoL+ dans dash.js), 1 s au moins
    GENTLE_SLOW, GENTLE_FAST = 0.96, 1.04   # hors urgence, la vitesse ne s'écarte jamais de plus de 4 %
    EMERGENCY = 0.92         # buffer sous 1,5 segment : priorité au buffer (LoL+)

    def __init__(self, ladder, memory=None, max_latency=60.0, soft_cap=None):
        memory = memory or {}
        levels = [lv for lv in [12.0, 20.0, 30.0, 45.0, 60.0] if lv <= max_latency] or [12.0]
        super().__init__(ladder, start_target=memory.get("target"), levels=levels)
        self.max_lat = max_latency
        self.soft_cap = soft_cap
        self.gaps = list(memory.get("gaps", []))     # durées des trous réseau déjà vus (s sans aucun octet)

    def on_dead(self, seconds):
        self.gaps.append(seconds)

    def gap_need(self):
        """Buffer qui couvre 99 % des trous vus : moyenne + 3 écarts-types (idée du « safe offset » d'ExoPlayer)."""
        g = self.gaps[-20:]
        if not g:
            return 0.0
        if len(g) < 3:
            return 1.5 * max(g)
        return statistics.mean(g) + 3 * statistics.pstdev(g)

    def on_segment(self, t, buffer_s, latency):
        need = self.gap_need() + 2 * SEG + 1.0          # + 1 segment pas encore publié + 1 segment de marge + 1 s
        if self.soft_cap and need > self.max_lat < self.soft_cap:
            # réseau trop troué pour le plafond du mode sport : on l'assouplit (et on l'affiche)
            self.max_lat = self.soft_cap
            self.LEVELS = [lv for lv in [12.0, 16.0, 20.0, 30.0, 45.0] if lv <= self.soft_cap]
        super().on_segment(t, buffer_s, latency)
        if need > self.target:
            self.target = min(self.LEVELS[-1], self.snap(need))
            self.calm_since = t

    def playback_rate(self, buffer_s, latency, dt):
        if buffer_s < 1.5 * SEG:
            want = self.EMERGENCY
        else:
            err = latency - self.target
            if abs(err) <= max(1.0, self.DEAD * self.target):
                want = 1.0
            elif err < 0:
                want = max(self.GENTLE_SLOW, 1 + self.K_SPEED * err)
            else:
                want = min(self.GENTLE_FAST, 1 + self.K_SPEED * err)
        step = self.RAMP * dt
        self.rate += max(-step, min(step, want - self.rate))
        return self.rate

    def memory_out(self):
        return {"target": self.target, "gaps": self.gaps[-20:]}


class ElastiqueV3Sport(ElastiqueV3):
    name = "H. Élastique v3, mode sport"

    def __init__(self, ladder, memory=None):
        super().__init__(ladder, memory, max_latency=20.0, soft_cap=30.0)


# ------------------------------------------------------------------ banc d'essai
def run(make, traces, kind):
    rows, mem = [], None
    for tr in traces:
        if kind == "v3":
            st = make(mem)
            rows.append(simulate(st, tr))
            mem = st.memory_out()
        elif kind == "mem":
            st = make(mem)
            rows.append(simulate(st, tr))
            lv = st.LEVELS
            i = lv.index(st.target) if st.target in lv else 1
            mem = lv[max(0, i - 1)]
        else:
            rows.append(simulate(make(None), tr))
    agg = {k: statistics.mean(r[k] for r in rows) for k in rows[0]}
    agg["sans_coupure_pct"] = 100 * sum(1 for r in rows if r["stalls"] == 0) / len(rows)
    agg["n"] = len(rows)
    return agg


STRATS = [
    ("A. Direct collé (12 s)", lambda m: V2.DirectColle(LADDER), "plain"),
    ("B. Différé fixe (40 s)", lambda m: V2.DiffereFixe(LADDER), "plain"),
    ("E. Élastique v2 + mémoire", lambda m: V2.ElastiqueV2(LADDER, start_target=m), "mem"),
    ("F. Élastique v2, mode sport", lambda m: V2.ElastiqueV2Sport(LADDER), "plain"),
    ("G. Élastique v3", lambda m: ElastiqueV3(LADDER, m), "v3"),
    ("H. Élastique v3, mode sport", lambda m: ElastiqueV3Sport(LADDER, m), "v3"),
]


def all_nets():
    nets = {}
    for k in ["3G urbain", "4G instable", "Coupures", "Faible"]:
        nets["Synthétique · " + k] = [synth_trace(k, 1000 + s) for s in range(30)]
    g = real_traces()
    nets["Réel 3G Norvège (142 trajets)"] = [real_trace(f) for v in g.values() for f in v]
    for k, v in cellular_sets().items():
        nets["Réel voiture · " + k] = v
    return nets


def main(out=None, strats=STRATS):
    res = {}
    for net, traces in all_nets().items():
        for name, make, kind in strats:
            a = run(make, traces, kind)
            res.setdefault(net, {})[name] = {k: round(v, 3) for k, v in a.items()}
            print(f"{net[:34]:34s} {name:27s} coup {a['stall_pct']:5.2f}% nb {a['stalls']:5.2f} sans {a['sans_coupure_pct']:5.1f}% "
                  f"débit {a['bitrate']:6.0f} chg {a['switches']:5.1f} lat {a['latency']:5.1f} v≠1 {a['speed_off_pct']:3.0f}% "
                  f"v>5% {a['speed_big_pct']:3.0f}% brusq {a['abrupt']:4.1f} démar {a['startup']:4.2f}s QoE {a['qoe']:6.3f}")
    if out:
        json.dump(res, open(out, "w"), ensure_ascii=False, indent=1)
    return res


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else None)

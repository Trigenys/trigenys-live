"""
Trigenys Live - simulateur R&D, version 4 : « direct élastique v4 ».

Corrige d'abord la MESURE (limites relevées par la relecture critique de la v3) :
  1. QoE avec pénalité de retard : chaque seconde de retard coûte LAMBDA point par segment
     (QoE_lat). La QoE classique est toujours calculée à côté.
  2. Réglage sur des traces d'apprentissage, résultats sur des traces de test jamais vues
     (Norvège : trajets pairs / impairs ; synthétiques : graines 1000-1014 / 2000-2029 ;
     voiture mahimahi : test uniquement).
  3. Témoin équitable : différé fixe 40 s avec le MÊME choix de qualité que la v2 (B2).
  4. Le mode audio seul est compté : chaque seconde sans image coûte AUDIO_PEN.

Puis améliore l'ALGO (v4 = v3 +) :
  a. retard cible continu (pas de 1 s) au lieu des paliers 12/20/30/45/60 s, qui ajoutaient
     jusqu'à 8 s de retard pour rien ;
  b. mémoire des trous réseau qui s'efface : poids exp(-âge/TAU) dans la session,
     divisé par 2 à chaque nouvelle session ;
  c. descente du retard cible de 1 s par segment après CALM s sans coupure ;
  d. poids réglable du terme « variabilité du débit » (A_RISK) ;
  e. option palier audio seul à 64 kbit/s quand le réseau ne tient même plus 145 kbit/s.

Usage : python3 simulateur_v4.py
"""
import math
import os
import statistics

import simulateur_v2 as V2
import simulateur_v3 as V3
from simulateur_v2 import SEG, DT, DURATION, LIVE0, RTT, LADDER

LAMBDA = 0.01      # point de QoE par seconde de retard, par segment (milieu de la plage de bascule mesurée : 0,0007-0,021)
AUDIO = 64         # kbit/s, palier audio seul
AUDIO_PEN = 1.5    # point par seconde sans image (une coupure coûte 4,3)


# ------------------------------------------------------------------ moteur (copie du moteur v2 + QoE_lat + audio)
def simulate(strategy, trace):
    t, live = 0.0, LIVE0
    seg_idx = int((live - strategy.start_latency()) // SEG)
    play = seg_idx * SEG
    downloaded_end = play
    playing = stalled = False
    startup = None
    dl = None
    stall_time = 0.0
    stalls = switches = 0
    bitrates, lat, rates = [], [], []
    qoe = lat_pen = 0.0
    audio_segs = 0
    while t < DURATION:
        bw = trace[int(t)]
        latency = live - play
        buffer_s = downloaded_end - play
        if dl is None:
            if live >= (seg_idx + 1) * SEG:
                r = strategy.choose_bitrate(t, buffer_s, latency)
                dl = {"r": r, "left": r * SEG, "size": r * SEG, "wait": RTT, "t0": t}
        else:
            if dl["wait"] > 0:
                dl["wait"] -= DT
            else:
                dl["left"] -= bw * DT
                if bw < 50:
                    dl["dead"] = dl.get("dead", 0.0) + DT
                elif dl.get("dead", 0.0) > 0 and hasattr(strategy, "on_dead"):
                    strategy.now = t
                    strategy.on_dead(dl["dead"])
                    dl["dead"] = 0.0
            el = t - dl["t0"]
            low = strategy.ladder[0]
            if strategy.abandon and dl["r"] > low and dl["left"] > 0 and playing and el > 1.0:
                speed = (dl["size"] - dl["left"]) / max(el, 1e-6)
                if strategy.should_abandon(buffer_s, dl["left"] / max(speed, 1e-6)):
                    strategy.observe(max(speed, 1.0))
                    strategy.cur = low
                    dl = {"r": low, "left": low * SEG, "size": low * SEG, "wait": RTT, "t0": t}
            if dl is not None and dl["left"] <= 0:
                strategy.observe(dl["size"] / max(t - dl["t0"], 1e-3))
                r = dl["r"]
                if bitrates and r != bitrates[-1]:
                    switches += 1
                    qoe -= abs(r - bitrates[-1]) / 1000
                qoe += r / 1000
                if r == AUDIO:
                    audio_segs += 1
                lat_pen += LAMBDA * latency
                bitrates.append(r)
                downloaded_end += SEG
                seg_idx += 1
                dl = None
                strategy.on_segment(t, downloaded_end - play, latency)
        buffer_s = downloaded_end - play
        if not playing and buffer_s >= SEG:
            playing = True
            startup = t
        if playing:
            if stalled:
                stall_time += DT
                if buffer_s >= min(SEG, 2.0):
                    stalled = False
            else:
                rate = strategy.playback_rate(buffer_s, latency, DT)
                if rate * DT >= buffer_s:
                    play = downloaded_end
                    stalled = True
                    stalls += 1
                    strategy.on_stall(t)
                else:
                    play += rate * DT
                rates.append(rate)
            lat.append(live - play)
        t += DT
        live += DT
    qoe -= 4.3 * stall_time + AUDIO_PEN * SEG * audio_segs
    n = max(1, len(bitrates))
    nr = max(1, len(rates))
    return {
        "qoe": qoe / n,
        "qoe_lat": (qoe - lat_pen) / n,
        "stall_pct": 100 * stall_time / DURATION,
        "stalls": stalls,
        "bitrate": statistics.mean(bitrates) if bitrates else 0,
        "switches": switches,
        "latency": statistics.mean(lat) if lat else 0,
        "audio_pct": 100 * audio_segs / n,
        "speed_big_pct": 100 * sum(1 for r in rates if abs(r - 1) > 0.05) / nr,
        "startup": startup or DURATION,
    }


# ------------------------------------------------------------------ témoin équitable
class DiffereFixeV2(V2.ElastiqueV2):
    """B2 : retard fixe 40 s, mais même choix de qualité, même abandon et même vitesse que la v2."""
    name = "B2. Différé fixe 40 s (ABR v2)"

    def __init__(self, ladder, memory=None):
        super().__init__(ladder, start_target=40.0, levels=[40.0])

    def on_segment(self, t, buffer_s, latency):
        pass


# ------------------------------------------------------------------ v4
class ElastiqueV4(V3.ElastiqueV3):
    name = "I. Élastique v4"
    FLOOR = 12.0

    def __init__(self, ladder, memory=None, tau=300.0, calm=60.0, a_risk=15.0, audio=False, max_latency=60.0):
        memory = memory or {}
        lad = ([AUDIO] + list(ladder)) if audio else list(ladder)
        super().__init__(lad, None, max_latency=max_latency)
        self.LEVELS = [self.FLOOR, max_latency]       # seuls le plancher et le plafond servent encore
        self.tau, self.calm, self.a_risk, self.audio = tau, calm, a_risk, audio
        # trous hérités : (poids, durée), poids divisé par 2 à chaque session
        self.old_gaps = [(w / 2, g) for w, g in memory.get("gaps", []) if w / 2 > 0.05]
        self.new_gaps = []                            # (instant, durée)
        self.target = max(self.FLOOR, min(max_latency, memory.get("target", self.FLOOR)))
        self.now = 0.0

    def snap(self, x):
        return max(self.FLOOR, min(self.max_lat, math.ceil(x)))

    def on_dead(self, seconds, t=None):
        self.new_gaps.append((t if t is not None else self.now, seconds))

    def weighted_gaps(self):
        w = list(self.old_gaps)
        w += [(math.exp(-(self.now - tg) / self.tau), g) for tg, g in self.new_gaps]
        return [(a, g) for a, g in w if a > 0.05]

    def gap_need(self):
        wg = self.weighted_gaps()
        if not wg:
            return 0.0
        W = sum(a for a, _ in wg)
        if W < 1.0:                                    # peu d'information : prudence
            return 1.5 * max(g for _, g in wg)
        m = sum(a * g for a, g in wg) / W
        var = sum(a * (g - m) ** 2 for a, g in wg) / W
        return m + 3 * math.sqrt(var)

    def on_segment(self, t, buffer_s, latency):
        self.now = t
        recent = sum(1 for x in self.stall_times if t - x < 180)
        need = self.gap_need() + 2 * SEG + 1.0
        wanted = self.snap(max(need, self.FLOOR + self.a_risk * self.risk() + 15 * recent))
        if wanted > self.target:
            self.target, self.calm_since = wanted, t
        elif wanted < self.target and t - self.last_stall > self.calm and t - self.calm_since > self.calm:
            self.target = max(wanted, self.target - 1.0)

    def choose_bitrate(self, t, buffer_s, latency):
        self.now = t
        if not self.audio:
            return super().choose_bitrate(t, buffer_s, latency)
        r = super().choose_bitrate(t, buffer_s, latency)
        est = min(self.fast, self.slow) if self.fast is not None else None
        # audio seul : seulement si même 145 kbit/s n'est pas tenable et que le buffer est bas
        if est is not None and est < 0.7 * LADDER[0] and buffer_s < 2 * SEG:
            r = AUDIO
        elif r == AUDIO:
            r = LADDER[0]
        self.cur = self.last_r = r
        return r

    def memory_out(self):
        return {"target": self.target,
                "gaps": [(a, g) for a, g in self.weighted_gaps()][-30:]}


# ------------------------------------------------------------------ jeux de traces
def norway_split():
    files = [f for v in V2.real_traces().values() for f in v]
    return [V2.real_trace(f) for f in files[0::2]], [V2.real_trace(f) for f in files[1::2]]


SYNTH = ["3G urbain", "4G instable", "Coupures", "Faible"]


def train_nets():
    nets = {"Synth · " + k: [V2.synth_trace(k, 1000 + s) for s in range(15)] for k in SYNTH}
    nets["Norvège (apprentissage)"] = norway_split()[0]
    return nets


def test_nets():
    nets = {"Synth · " + k: [V2.synth_trace(k, 2000 + s) for s in range(30)] for k in SYNTH}
    nets["Norvège (test)"] = norway_split()[1]
    for k, v in V3.cellular_sets().items():
        nets["Voiture · " + k] = v
    return nets


_TRAIN = None


def eval_cfg(cfg):
    """Score d'un réglage (tau, calm, a_risk, audio) : moyenne des QoE_lat des réseaux d'apprentissage."""
    global _TRAIN
    if _TRAIN is None:
        _TRAIN = train_nets()
    tau, calm, a, audio = cfg
    out = {}
    for net, trs in _TRAIN.items():
        rows = run_rows(lambda m: ElastiqueV4(LADDER, m, tau, calm, a, audio), trs)
        out[net] = {k: statistics.mean(r[k] for r in rows) for k in ("qoe_lat", "qoe", "latency", "stall_pct")}
    return cfg, statistics.mean(v["qoe_lat"] for v in out.values()), out


_TEST = None
BEST = (300.0, 90.0, 30.0, False)      # réglage retenu sur les traces d apprentissage
BEST_V4 = BEST


def strategies_test(best=None):
    tau, calm, a, audio = best or BEST
    return {
        "A. Direct collé 12 s": lambda m: V2.DirectColle(LADDER),
        "B. Différé fixe 40 s": lambda m: V2.DiffereFixe(LADDER),
        "B2. Différé fixe 40 s (ABR v2)": lambda m: DiffereFixeV2(LADDER),
        "E. v2 + mémoire": lambda m: V2.ElastiqueV2(LADDER, start_target=(m or {}).get("t")),
        "G. v3": lambda m: V3.ElastiqueV3(LADDER, m),
        "I. v4": lambda m: ElastiqueV4(LADDER, m, tau, calm, a, audio),
    }


def eval_test(args):
    """(nom de stratégie, réglage) -> {réseau: [lignes par trace]} sur les traces de test."""
    global _TEST
    if _TEST is None:
        _TEST = test_nets()
    name, best = args
    make = strategies_test(best)[name]
    out = {}
    for net, trs in _TEST.items():
        if name == "E. v2 + mémoire":
            rows, mem = [], None
            for tr in trs:
                st = make(mem)
                rows.append(simulate(st, tr))
                i = st.LEVELS.index(st.target) if st.target in st.LEVELS else 1
                mem = {"t": st.LEVELS[max(0, i - 1)]}
            out[net] = rows
        else:
            out[net] = run_rows(make, trs)
    return name, out


def run_rows(make, traces, chained=True):
    """Une ligne par trace ; la mémoire passe d'une session à la suivante sur le même réseau."""
    rows, mem = [], None
    for tr in traces:
        st = make(mem)
        rows.append(simulate(st, tr))
        if chained and hasattr(st, "memory_out"):
            mem = st.memory_out()
    return rows

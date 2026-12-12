"""
Trigenys Live - simulateur R&D, version 2 : « direct élastique v2 ».

Nouveautés par rapport à la v1 (voir le rapport pour les sources) :
  - échelle de qualités de type Apple HLS, avec un palier à 145 kbit/s (toutes stratégies) ;
  - montée de qualité d'un cran, seulement avec assez de buffer par rapport au direct
    (règle d'ExoPlayer) et au moins 8 s après la dernière montée (réglage de Shaka Player) ;
  - hystérésis de descente : on ne baisse que si la qualité n'est vraiment plus tenable ;
  - abandon d'un segment seulement si une coupure est vraiment prévue ;
  - vitesse de lecture lissée (rampe de 0,02 par seconde) dans la plage 0,92-1,05,
    jugée largement imperceptible par les études de l'université de Lancaster ;
  - démarrage au retard appris sur ce réseau (variante « mémoire ») ;
  - plafond du retard selon la fenêtre du direct, et mode sport plafonné à 20 s.
  Variante testée puis écartée : débit par moyenne harmonique corrigée de l'erreur (RobustMPC),
  combinée à une montée exigeant 10 s de buffer : trop prudente ici (qualité en forte baisse).

Usage : python3 simulateur_v2.py [resultats_v2.json]
Réseaux : 4 réseaux synthétiques + 142 traces réelles 3G (dataset HSDPA de Riiser et al.,
version publiée avec Pensieve), dans ./traces_reelles
"""
import json
import math
import os
import random
import statistics
import sys

SEG = 4.0
RTT = 0.15
DT = 0.05
DURATION = 600
LIVE0 = 10_000.0
LADDER = [145, 365, 730, 1100, 2000, 3000]      # kbit/s, échelle Apple HLS (H.264, jusqu'à 720p)
LADDER_V1 = [300, 600, 1200, 2500]


# ------------------------------------------------------------------ réseaux
def synth_trace(kind, seed):
    rng = random.Random(seed)
    out = []
    n = DURATION + 120
    if kind == "3G urbain":
        level = 1500.0
        for _ in range(n):
            level = max(150, min(4000, level * math.exp(rng.gauss(0, 0.25)) * 0.97 + 45))
            out.append(level)
    elif kind == "4G instable":
        level, drop = 4000.0, 0
        for _ in range(n):
            level = max(800, min(10000, level * math.exp(rng.gauss(0, 0.2)) * 0.98 + 80))
            if drop == 0 and rng.random() < 1 / 45:
                drop = rng.randint(5, 15)
            out.append(250.0 if drop > 0 else level)
            drop = max(0, drop - 1)
    elif kind == "Coupures":
        level, cut = 2000.0, 0
        for _ in range(n):
            level = max(300, min(5000, level * math.exp(rng.gauss(0, 0.2)) * 0.98 + 40))
            if cut == 0 and rng.random() < 1 / 60:
                cut = rng.randint(3, 10)
            out.append(0.0 if cut > 0 else level)
            cut = max(0, cut - 1)
    elif kind == "Faible":
        level = 600.0
        for _ in range(n):
            level = max(80, min(1500, level * math.exp(rng.gauss(0, 0.3)) * 0.97 + 18))
            out.append(level)
    else:
        raise ValueError(kind)
    return out


def real_trace(path):
    """Trace réelle (temps s, Mbit/s) -> débit kbit/s par seconde, rejouée en boucle.

    Lit aussi les journaux netlogger (lignes `#` ignorées, colonnes au-delà de la 2e ignorées) : leurs fenêtres
    de 100 ms sont moyennées par seconde."""
    pts = []
    netlog = False
    with open(path) as f:
        for line in f:
            p = line.split()
            if p and p[0].startswith("#"):
                netlog = netlog or line.startswith("# netlogger")
            elif len(p) >= 2:
                pts.append((float(p[0]), float(p[1]) * 1000))
    if netlog:
        bins = {}
        for t, v in pts:
            bins.setdefault(int(t), []).append(v)
        pts = [(float(k), sum(v) / len(v)) for k, v in sorted(bins.items())]
    span = pts[-1][0]
    out = []
    j = 0
    for s in range(DURATION + 120):
        t = s % span
        if t < pts[0][0]:
            j = 0
        while j + 1 < len(pts) and pts[j + 1][0] <= t:
            j += 1
        out.append(pts[j][1])
    return out


def real_traces():
    d = os.path.join(os.path.dirname(os.path.abspath(__file__)), "traces_reelles")
    groups = {}
    for f in sorted(os.listdir(d)):
        groups.setdefault(f.rsplit("_", 1)[0], []).append(os.path.join(d, f))
    return groups


# ------------------------------------------------------------------ stratégies
class Strategy:
    name = "?"
    abandon = False

    def __init__(self, ladder):
        self.ladder = ladder
        self.samples = []
        self.fast = self.slow = None
        self.stall_times = []
        self.last_switch_t = -1e9
        self.cur = None

    def observe(self, kbps):
        self.samples.append(kbps)
        self.fast = kbps if self.fast is None else 0.5 * kbps + 0.5 * self.fast
        self.slow = kbps if self.slow is None else 0.1 * kbps + 0.9 * self.slow

    def on_stall(self, t):
        self.stall_times.append(t)

    def on_segment(self, t, buffer_s, latency):
        pass

    def playback_rate(self, buffer_s, latency, dt):
        return 1.0

    def should_abandon(self, buffer_s, remaining_s):
        return False


class DirectColle(Strategy):
    name = "A. Direct collé (12 s)"
    base_target = 12.0

    def __init__(self, ladder):
        super().__init__(ladder)
        self.target = self.base_target

    def start_latency(self):
        return self.target

    def on_stall(self, t):
        super().on_stall(t)
        self.target += 0.5

    def choose_bitrate(self, t, buffer_s, latency):
        if self.fast is None:
            return self.ladder[0]
        est = min(self.fast, self.slow)
        ok = [r for r in self.ladder if r <= 0.7 * est]
        return ok[-1] if ok else self.ladder[0]

    def playback_rate(self, buffer_s, latency, dt):
        if latency > self.target + 1:
            return 1.03
        if latency < self.target - 1:
            return 0.97
        return 1.0


class DiffereFixe(DirectColle):
    name = "B. Différé fixe (40 s)"
    base_target = 40.0


class ElastiqueV1(Strategy):
    """Algorithme v1 du premier rapport (inchangé)."""
    name = "C. Élastique v1"
    abandon = True
    LEVELS = [12.0, 20.0, 30.0, 45.0, 60.0]

    def __init__(self, ladder, start_target=None):
        super().__init__(ladder)
        self.target = start_target or 12.0
        self.last_stall = -1e9
        self.last_r = None
        self.calm_since = 0.0

    def start_latency(self):
        return self.target

    def risk(self):
        s = self.samples[-8:]
        if len(s) < 3:
            return 0.3
        m = statistics.mean(s)
        return 1.0 if m <= 0 else max(0.0, min(1.0, statistics.pstdev(s) / m))

    def on_stall(self, t):
        super().on_stall(t)
        self.last_stall = t

    def snap(self, x):
        for lv in self.LEVELS:
            if x <= lv:
                return lv
        return self.LEVELS[-1]

    def on_segment(self, t, buffer_s, latency):
        recent = sum(1 for x in self.stall_times if t - x < 180)
        wanted = self.snap(12 + 30 * self.risk() + 15 * recent)
        if wanted > self.target:
            self.target, self.calm_since = wanted, t
        elif wanted < self.target and t - self.last_stall > 90 and t - self.calm_since > 90:
            i = self.LEVELS.index(self.target)
            self.target, self.calm_since = self.LEVELS[max(0, i - 1)], t

    def choose_bitrate(self, t, buffer_s, latency):
        if self.fast is None:
            return self.ladder[0]
        est = min(self.fast, self.slow)
        f = (0.5 + 0.45 * max(0.0, min(1.0, (buffer_s - SEG) / (4 * SEG)))) * (1 - 0.25 * self.risk())
        ok = [r for r in self.ladder if r <= f * est]
        r = ok[-1] if ok else self.ladder[0]
        if self.last_r is not None and r > self.last_r:
            r = self.last_r if buffer_s < 3 * SEG else self.ladder[min(self.ladder.index(self.last_r) + 1, len(self.ladder) - 1)]
        self.last_r = r
        return r

    def should_abandon(self, buffer_s, remaining_s):
        return remaining_s > buffer_s - 0.5

    def playback_rate(self, buffer_s, latency, dt):
        if buffer_s < SEG:
            return 0.92
        gap = latency - self.target
        if gap > 6:
            return 1.05
        if gap < -6:
            return 0.92
        return 1.0


class ElastiqueV2(ElastiqueV1):
    """Direct élastique v2 : la v1 + les correctifs tirés de la littérature et des lecteurs industriels."""
    name = "D. Élastique v2"
    RAMP = 0.02            # la vitesse change d'au plus 0,02 par seconde (pas de saut brusque)
    UP_GAP = 8.0           # au moins 8 s entre deux montées de qualité (Shaka Player : switchInterval = 8 s)
    DOWN_MARGIN = 0.3      # hystérésis de descente

    def __init__(self, ladder, start_target=None, window=120.0, levels=None):
        if levels:
            self.LEVELS = list(levels)
        super().__init__(ladder, start_target)
        self.max_latency = min(self.LEVELS[-1], window - 2 * SEG)     # plafond : fenêtre du direct
        self.LEVELS = [lv for lv in self.LEVELS if lv <= self.max_latency] or [self.LEVELS[0]]
        self.target = min(self.target, self.LEVELS[-1])
        if self.target not in self.LEVELS:
            self.target = self.snap(self.target)
        self.rate = 1.0
        self.last_up = -1e9

    def snap(self, x):
        for lv in self.LEVELS:
            if x <= lv:
                return lv
        return self.LEVELS[-1]

    def factor(self, buffer_s):
        return (0.5 + 0.45 * max(0.0, min(1.0, (buffer_s - SEG) / (4 * SEG)))) * (1 - 0.25 * self.risk())

    def choose_bitrate(self, t, buffer_s, latency):
        if self.fast is None:
            return self.ladder[0]
        est = min(self.fast, self.slow)
        f = self.factor(buffer_s)
        ok = [r for r in self.ladder if r <= f * est]
        r = ok[-1] if ok else self.ladder[0]
        cur = self.cur
        if cur is not None:
            if r > cur:
                # montée : un cran, avec assez de buffer par rapport au direct (ExoPlayer : 75 % de la
                # distance au direct, 10 s au plus) et 8 s après la dernière montée
                need = min(10.0, 0.75 * max(0.0, latency - SEG))
                if buffer_s >= need and t - self.last_up >= self.UP_GAP:
                    r = self.ladder[self.ladder.index(cur) + 1]
                    self.last_up = t
                else:
                    r = cur
            elif r < cur and buffer_s >= 2 * SEG and cur <= (f + self.DOWN_MARGIN) * est:
                r = cur            # descente seulement si la qualité actuelle n'est vraiment plus tenable
        self.cur = self.last_r = r
        return r

    def should_abandon(self, buffer_s, remaining_s):
        return remaining_s > buffer_s       # abandon seulement si la coupure est réellement prévue

    def playback_rate(self, buffer_s, latency, dt):
        want = ElastiqueV1.playback_rate(self, buffer_s, latency, dt)
        step = self.RAMP * dt
        self.rate += max(-step, min(step, want - self.rate))
        return self.rate


class ElastiqueV2Sport(ElastiqueV2):
    name = "F. Élastique v2, mode sport (20 s max)"

    def __init__(self, ladder, start_target=None):
        super().__init__(ladder, start_target, levels=[12.0, 16.0, 20.0])


# ------------------------------------------------------------------ simulation
def simulate(strategy, trace, series=None):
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
    prev_rate = 1.0
    abrupt = 0
    qoe = 0.0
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
                if bw < 50:                       # aucun octet reçu : le lecteur voit un « trou » réseau
                    dl["dead"] = dl.get("dead", 0.0) + DT
                elif dl.get("dead", 0.0) > 0 and hasattr(strategy, "on_dead"):
                    strategy.on_dead(dl["dead"])
                    dl["dead"] = 0.0
            el = t - dl["t0"]
            if strategy.abandon and dl["r"] > strategy.ladder[0] and dl["left"] > 0 and playing and el > 1.0:
                speed = (dl["size"] - dl["left"]) / max(el, 1e-6)
                if strategy.should_abandon(buffer_s, dl["left"] / max(speed, 1e-6)):
                    strategy.observe(max(speed, 1.0))
                    low = strategy.ladder[0]
                    strategy.cur = low
                    strategy.last_switch_t = t
                    dl = {"r": low, "left": low * SEG, "size": low * SEG, "wait": RTT, "t0": t}
            if dl is not None and dl["left"] <= 0:
                strategy.observe(dl["size"] / max(t - dl["t0"], 1e-3))
                if bitrates and dl["r"] != bitrates[-1]:
                    switches += 1
                    qoe -= abs(dl["r"] - bitrates[-1]) / 1000
                qoe += dl["r"] / 1000
                bitrates.append(dl["r"])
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
                if abs(rate - prev_rate) > 0.02:
                    abrupt += 1
                prev_rate = rate
                if rate * DT >= buffer_s:
                    play = downloaded_end
                    stalled = True
                    stalls += 1
                    strategy.on_stall(t)
                else:
                    play += rate * DT
                rates.append(rate)
            lat.append(live - play)
        if series is not None and abs(t - round(t)) < DT / 2:
            series.append({"t": round(t), "latence": round(live - play, 1), "coupure": 1 if stalled else 0,
                           "qualite": bitrates[-1] if bitrates else 0})
        t += DT
        live += DT
    qoe -= 4.3 * stall_time   # pénalité de coupure : 4,3 par seconde (QoE linéaire de MPC / Pensieve)
    n = max(1, len(rates))
    return {
        "stall_pct": 100 * stall_time / DURATION,
        "stalls": stalls,
        "bitrate": statistics.mean(bitrates) if bitrates else 0,
        "switches": switches,
        "latency": statistics.mean(lat) if lat else 0,
        "speed_off_pct": 100 * sum(1 for r in rates if abs(r - 1) > 0.005) / n,
        "speed_big_pct": 100 * sum(1 for r in rates if abs(r - 1) > 0.05) / n,
        "abrupt": abrupt,
        "qoe": qoe / max(1, len(bitrates)),
        "startup": startup or DURATION,
    }


def run_group(make, traces, memory=False):
    rows, learned = [], None
    for tr in traces:
        st = make(learned) if memory else make(None)
        rows.append(simulate(st, tr))
        if memory:
            lv = st.LEVELS
            i = lv.index(st.target) if st.target in lv else 1
            learned = lv[max(0, i - 1)]
    agg = {k: statistics.mean(r[k] for r in rows) for k in rows[0]}
    agg["sans_coupure_pct"] = 100 * sum(1 for r in rows if r["stalls"] == 0) / len(rows)
    agg["n"] = len(rows)
    return agg


def strategies():
    return [
        ("A. Direct collé (12 s)", lambda m: DirectColle(LADDER), False),
        ("B. Différé fixe (40 s)", lambda m: DiffereFixe(LADDER), False),
        ("C. Élastique v1", lambda m: ElastiqueV1(LADDER), False),
        ("D. Élastique v2", lambda m: ElastiqueV2(LADDER), False),
        ("E. Élastique v2 + mémoire", lambda m: ElastiqueV2(LADDER, start_target=m), True),
        ("F. Élastique v2, mode sport", lambda m: ElastiqueV2Sport(LADDER), False),
    ]


def main(out_path=None):
    nets = {}
    for k in ["3G urbain", "4G instable", "Coupures", "Faible"]:
        nets["Synthétique · " + k] = [synth_trace(k, 1000 + s) for s in range(30)]
    groups = real_traces()
    for k, files in groups.items():
        nets["Réel 3G · " + k.replace("norway_", "")] = [real_trace(f) for f in files]
    nets["Réel 3G · toutes (142)"] = [tr for k, v in nets.items() if k.startswith("Réel") for tr in v]
    res = {}
    for net, traces in nets.items():
        for name, make, mem in strategies():
            a = run_group(make, traces, mem)
            res.setdefault(net, {})[name] = {k: round(v, 3) for k, v in a.items()}
            print(f"{net:30s} {name:27s} coup {a['stall_pct']:5.2f}% nb {a['stalls']:5.2f} sans {a['sans_coupure_pct']:5.1f}% "
                  f"débit {a['bitrate']:6.0f} chg {a['switches']:5.1f} lat {a['latency']:5.1f} "
                  f"v≠1 {a['speed_off_pct']:4.0f}% v>5% {a['speed_big_pct']:4.0f}% brusq {a['abrupt']:5.1f} QoE {a['qoe']:5.3f}")
    if out_path:
        json.dump(res, open(out_path, "w"), ensure_ascii=False, indent=1)
    return res


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else None)

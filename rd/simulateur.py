"""
Trigenys Live - simulateur R&D : direct élastique (latence adaptative + vitesse + ABR).

Compare 3 stratégies de lecture d'un flux HLS en direct sur des réseaux mobiles simulés :
  A. "Direct collé"   : vise ~12 s du direct, ABR par débit (type ExoPlayer par défaut)
  B. "Différé fixe"   : vise 40 s du direct, même ABR
  C. "Élastique"      : latence cible qui s'adapte au risque, vitesse 0,92-1,08,
                        ABR prudent selon le buffer, abandon des segments trop lents

Usage : python3 simulateur.py            (affiche le tableau des résultats)
"""
import math
import random
import statistics
import json
import sys

SEG = 4.0                     # durée d'un segment HLS (s)
LADDER = [300, 600, 1200, 2500]   # qualités disponibles (kbit/s) ~ 240p/360p/480p/720p
RTT = 0.15                    # délai fixe par requête (s)
DT = 0.05                     # pas de simulation (s)
DURATION = 600                # durée d'une session (s)
LIVE0 = 10_000.0              # le direct a commencé il y a longtemps


# ---------------------------------------------------------------- réseaux
def make_trace(kind, seed):
    """Débit disponible (kbit/s) à chaque seconde."""
    rng = random.Random(seed)
    out = []
    if kind == "3G urbain":          # moyenne ~1,5 Mbit/s, fortes variations
        level = 1500.0
        for _ in range(DURATION + 120):
            level = max(150, min(4000, level * math.exp(rng.gauss(0, 0.25)) * 0.97 + 45))
            out.append(level)
    elif kind == "4G instable":       # bon débit, chutes brutales régulières
        level = 4000.0
        drop = 0
        for _ in range(DURATION + 120):
            level = max(800, min(10000, level * math.exp(rng.gauss(0, 0.2)) * 0.98 + 80))
            if drop == 0 and rng.random() < 1 / 45:
                drop = rng.randint(5, 15)
            out.append(250.0 if drop > 0 else level)
            drop = max(0, drop - 1)
    elif kind == "Coupures":          # ~2 Mbit/s mais coupures totales de 3 à 10 s
        level = 2000.0
        cut = 0
        for _ in range(DURATION + 120):
            level = max(300, min(5000, level * math.exp(rng.gauss(0, 0.2)) * 0.98 + 40))
            if cut == 0 and rng.random() < 1 / 60:
                cut = rng.randint(3, 10)
            out.append(0.0 if cut > 0 else level)
            cut = max(0, cut - 1)
    elif kind == "Faible (EDGE/3G saturé)":   # ~0,6 Mbit/s
        level = 600.0
        for _ in range(DURATION + 120):
            level = max(80, min(1500, level * math.exp(rng.gauss(0, 0.3)) * 0.97 + 18))
            out.append(level)
    else:
        raise ValueError(kind)
    return out


# ---------------------------------------------------------------- stratégies
class Strategy:
    name = "?"
    abandon = False

    def __init__(self):
        self.samples = []          # débits mesurés par segment (kbit/s)
        self.fast = None
        self.slow = None
        self.stall_times = []

    def observe(self, kbps):
        self.samples.append(kbps)
        self.fast = kbps if self.fast is None else 0.5 * kbps + 0.5 * self.fast
        self.slow = kbps if self.slow is None else 0.1 * kbps + 0.9 * self.slow

    def estimate(self):
        if self.fast is None:
            return None
        return min(self.fast, self.slow)

    def on_stall(self, t):
        self.stall_times.append(t)

    def start_latency(self):
        raise NotImplementedError

    def choose_bitrate(self, buffer_s, latency):
        raise NotImplementedError

    def playback_rate(self, buffer_s, latency):
        return 1.0

    def on_segment(self, t, buffer_s, latency):
        pass


class DirectColle(Strategy):
    """A : comportement proche des réglages par défaut d'un lecteur HLS."""
    name = "A. Direct collé (12 s)"
    target = 12.0

    def __init__(self):
        super().__init__()
        self.target = type(self).target

    def on_stall(self, t):
        super().on_stall(t)
        self.target += 0.5        # ExoPlayer : +500 ms de cible après chaque coupure

    def start_latency(self):
        return self.target

    def choose_bitrate(self, buffer_s, latency):
        est = self.estimate()
        if est is None:
            return LADDER[0]
        ok = [r for r in LADDER if r <= 0.7 * est]
        return ok[-1] if ok else LADDER[0]

    def playback_rate(self, buffer_s, latency):
        # rattrapage doux du direct, comme ExoPlayer (vitesse 0,97-1,03)
        if latency > self.target + 1:
            return 1.03
        if latency < self.target - 1:
            return 0.97
        return 1.0


class DiffereFixe(DirectColle):
    name = "B. Différé fixe (40 s)"
    target = 40.0


class Elastique(Strategy):
    """C : direct élastique."""
    name = "C. Élastique (proposé)"
    abandon = True
    L_MIN, L_MAX = 12.0, 60.0
    LEVELS = [12.0, 20.0, 30.0, 45.0, 60.0]   # paliers de différé (évite de bouger sans arrêt)

    def __init__(self, start_target=None):
        super().__init__()
        self.target = start_target or self.L_MIN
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
        if m <= 0:
            return 1.0
        cv = statistics.pstdev(s) / m
        return max(0.0, min(1.0, cv))

    def on_stall(self, t):
        super().on_stall(t)
        self.last_stall = t

    def snap(self, x):
        for lv in self.LEVELS:
            if x <= lv:
                return lv
        return self.LEVELS[-1]

    def on_segment(self, t, buffer_s, latency):
        recent_stalls = sum(1 for x in self.stall_times if t - x < 180)
        wanted = self.snap(self.L_MIN + 30 * self.risk() + 15 * recent_stalls)
        if wanted > self.target:
            self.target = wanted                      # monte tout de suite d'un palier ou plus
            self.calm_since = t
        elif wanted < self.target and t - self.last_stall > 90 and t - self.calm_since > 90:
            i = self.LEVELS.index(self.target)        # redescend d'un seul palier, après 90 s de calme
            self.target = self.LEVELS[max(0, i - 1)]
            self.calm_since = t

    def choose_bitrate(self, buffer_s, latency):
        est = self.estimate()
        if est is None:
            return LADDER[0]
        # plus le buffer est rempli, plus on ose une qualité proche du débit mesuré
        f = 0.5 + 0.45 * max(0.0, min(1.0, (buffer_s - SEG) / (4 * SEG)))
        f *= (1 - 0.25 * self.risk())
        ok = [r for r in LADDER if r <= f * est]
        r = ok[-1] if ok else LADDER[0]
        if self.last_r is not None and r > self.last_r:
            # montée prudente : un cran à la fois, et seulement avec du buffer
            if buffer_s < 3 * SEG:
                r = self.last_r
            else:
                r = LADDER[min(LADDER.index(self.last_r) + 1, len(LADDER) - 1)]
        self.last_r = r
        return r

    SLOW, FAST = 0.92, 1.05

    def playback_rate(self, buffer_s, latency):
        if buffer_s < 1.0 * SEG:
            return self.SLOW                                # buffer bas : on ralentit pour le remplir
        gap = latency - self.target
        if gap > 6:
            return self.FAST                           # on rattrape le direct en douceur
        if gap < -6:
            return self.SLOW                               # on prend du retard en douceur
        return 1.0


# ---------------------------------------------------------------- simulation
def simulate(strategy, trace, series=None):
    t = 0.0
    live = LIVE0
    start_pos = live - strategy.start_latency()
    seg_idx = int(start_pos // SEG)
    play = seg_idx * SEG                 # tête de lecture (temps média)
    downloaded_end = play                # fin du média téléchargé
    playing = False
    stalled = False
    startup = None
    dl = None                            # téléchargement en cours
    stall_time = 0.0
    stalls = 0
    bitrates = []
    switches = 0
    lat_samples = []
    rate_samples = []
    wasted_kbit = 0.0

    while t < DURATION:
        bw = trace[int(t)]
        latency = live - play
        buffer_s = downloaded_end - play

        # --- téléchargement
        if dl is None:
            if live >= (seg_idx + 1) * SEG:               # segment publié ?
                r = strategy.choose_bitrate(buffer_s, latency)
                if bitrates and r != bitrates[-1]:
                    switches += 1
                dl = {"r": r, "left": r * SEG, "size": r * SEG, "wait": RTT, "t0": t}
        else:
            if dl["wait"] > 0:
                dl["wait"] -= DT
            else:
                dl["left"] -= bw * DT
            elapsed = t - dl["t0"]
            # abandon : le segment n'arrivera pas avant que le buffer se vide
            if (strategy.abandon and dl["r"] > LADDER[0] and dl["left"] > 0 and playing
                    and elapsed > 1.0):
                speed = (dl["size"] - dl["left"]) / max(elapsed, 1e-6)
                remaining = dl["left"] / max(speed, 1e-6)
                if remaining > buffer_s - 0.5:
                    wasted_kbit += dl["size"] - dl["left"]
                    strategy.observe(max(speed, 1.0))
                    dl = {"r": LADDER[0], "left": LADDER[0] * SEG, "size": LADDER[0] * SEG,
                          "wait": RTT, "t0": t}
                    switches += 1
            if dl is not None and dl["left"] <= 0:
                took = max(t - dl["t0"], 1e-3)
                strategy.observe(dl["size"] / took)
                bitrates.append(dl["r"])
                downloaded_end += SEG
                seg_idx += 1
                dl = None
                strategy.on_segment(t, downloaded_end - play, latency)

        # --- lecture
        buffer_s = downloaded_end - play
        if not playing:
            if buffer_s >= SEG:
                playing = True
                if startup is None:
                    startup = t
        if playing:
            if stalled:
                stall_time += DT
                if buffer_s >= min(SEG, 2.0):
                    stalled = False
            else:
                rate = strategy.playback_rate(buffer_s, latency)
                adv = rate * DT
                if adv >= buffer_s:
                    play = downloaded_end
                    stalled = True
                    stalls += 1
                    strategy.on_stall(t)
                else:
                    play += adv
                rate_samples.append(rate)
            lat_samples.append(live - play)
        if series is not None and abs(t - round(t)) < DT / 2:
            series.append({"t": round(t), "latence": round(live - play, 1), "buffer": round(downloaded_end - play, 1),
                           "coupure": 1 if (playing and stalled) else 0,
                           "qualite": bitrates[-1] if bitrates else 0})

        t += DT
        live += DT

    mean_br = statistics.mean(bitrates) if bitrates else 0
    return {
        "stall_pct": 100 * stall_time / DURATION,
        "stalls": stalls,
        "bitrate": mean_br,
        "switches": switches,
        "latency": statistics.mean(lat_samples) if lat_samples else 0,
        "latency_max": max(lat_samples) if lat_samples else 0,
        "startup": startup if startup is not None else DURATION,
        "speed_changed_pct": 100 * sum(1 for r in rate_samples if abs(r - 1) > 1e-9) / max(1, len(rate_samples)),
        "wasted_mb": wasted_kbit / 8 / 1000,
    }


NETWORKS = ["3G urbain", "4G instable", "Coupures", "Faible (EDGE/3G saturé)"]



class AbrSeul(Elastique):
    """Ablation : ABR prudent + abandon, mais sans différé élastique ni vitesse variable."""
    name = "E. ABR prudent seul (ablation)"

    def on_segment(self, t, buffer_s, latency):
        pass

    def playback_rate(self, buffer_s, latency):
        return 1.0


class ElastiqueMemoire(Elastique):
    """C + mémoire : démarre au différé appris lors de la session précédente sur ce réseau."""
    name = "D. Élastique + mémoire"


def run_strategy(S, net, seeds):
    rows = []
    learned = None
    for s in range(seeds):
        st = S(start_target=learned) if S is ElastiqueMemoire else S()
        rows.append(simulate(st, make_trace(net, 1000 + s)))
        if S is ElastiqueMemoire:
            # on mémorise le palier final, moins un (on reste optimiste au démarrage)
            i = Elastique.LEVELS.index(st.target)
            learned = Elastique.LEVELS[max(0, i - 1)]
    return rows


STRATS = [DirectColle, DiffereFixe, AbrSeul, Elastique, ElastiqueMemoire]


def run(seeds=30):
    results = {}
    for net in NETWORKS:
        for S in STRATS:
            rows = run_strategy(S, net, seeds)
            agg = {k: statistics.mean(r[k] for r in rows) for k in rows[0]}
            agg["sessions_sans_coupure_pct"] = 100 * sum(1 for r in rows if r["stalls"] == 0) / seeds
            results[(net, S.name)] = agg
    return results


if __name__ == "__main__":
    res = run()
    out = {}
    for (net, name), a in res.items():
        out.setdefault(net, {})[name] = {k: round(v, 2) for k, v in a.items()}
        print(f"{net:26s} {name:26s} coupure {a['stall_pct']:5.2f}%  nb {a['stalls']:5.2f}  "
              f"sans_coupure {a['sessions_sans_coupure_pct']:5.1f}%  débit {a['bitrate']:6.0f}k  "
              f"chgt {a['switches']:5.1f}  latence {a['latency']:5.1f}s (max {a['latency_max']:5.1f})  "
              f"démarrage {a['startup']:4.2f}s  vitesse≠1 {a['speed_changed_pct']:4.1f}%")
    if len(sys.argv) > 1:
        json.dump(out, open(sys.argv[1], "w"), ensure_ascii=False, indent=1)

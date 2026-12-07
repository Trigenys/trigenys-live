"""
Trigenys Live - simulateur R&D, version 5 : relais de proximité (téléphone à téléphone).

Modèle du voisin (Nearby Connections / Wi-Fi Direct) :
  - présence : il va et vient (épisodes de durée moyenne PRESENCE_EP s), présent une part `presence` du temps ;
  - lien local : LOCAL_KBPS (10 Mbit/s par défaut), DISCOVERY s pour se reconnecter à chaque arrivée ;
  - sa propre connexion : une autre trace du même réseau (décalée) ; quand ta connexion tombe,
    la sienne tombe aussi avec la probabilité `rho` (même antenne, même tunnel...) ;
  - mode « autre chaîne » : il prête au plus SHARE (50 %) de son débit, qui s'ajoute au tien ;
  - mode « même chaîne » : il a déjà le segment si son lien a reçu des octets pendant les SEG
    dernières secondes ; le segment passe alors par le lien local.
On compte aussi les octets que le voisin a téléchargés pour toi (coût sur SON forfait).
"""
import random
import statistics

import simulateur_v4 as V4
from simulateur_v2 import SEG, DT, DURATION, LIVE0, RTT, LADDER

LOCAL_KBPS = 10_000.0
DISCOVERY = 3.0
SHARE = 0.5
PRESENCE_EP = 120.0
LOCAL_QUALITY = True     # v5 : segment local pris dans la qualité du voisin (corrige le biais de mesure)


class Neighbour:
    def __init__(self, own, other, presence, rho, mode, seed):
        rng = random.Random(seed)
        n = len(own)
        # présence : alternance d'épisodes (exponentiels)
        self.present = [False] * n
        on = rng.random() < presence
        s = 0
        while s < n:
            mean = PRESENCE_EP if on else PRESENCE_EP * (1 - presence) / max(presence, 1e-6)
            d = max(1, int(rng.expovariate(1 / max(mean, 1))))
            for k in range(s, min(n, s + d)):
                self.present[k] = on and presence > 0
            s += d
            on = not on
        # arrivée : DISCOVERY s avant que le lien local serve
        self.ready = [False] * n
        since = 0
        for k in range(n):
            since = since + 1 if self.present[k] else 0
            self.ready[k] = self.present[k] and since > DISCOVERY
        # connexion du voisin, coupures liées aux tiennes
        self.link = list(other[:n])
        shared = False
        for k in range(n):
            if own[k] < 50 and (k == 0 or own[k - 1] >= 50):
                shared = rng.random() < rho
            if own[k] < 50 and shared:
                self.link[k] = 0.0
        self.mode = mode
        self.relayed_kbit = 0.0

    def extra_bw(self, s):
        """Débit prêté (mode autre chaîne)."""
        if self.mode != "autre" or not self.ready[s]:
            return 0.0
        return min(LOCAL_KBPS, SHARE * self.link[s])

    def quality(self, s):
        """Qualité que le voisin a téléchargée : celle que son propre débit récent permet (70 %)."""
        lo = max(0, s - 8)
        m = statistics.mean(self.link[lo:s + 1])
        ok = [r for r in LADDER if r <= 0.7 * m]
        return ok[-1] if ok else LADDER[0]

    def has_segment(self, s):
        """Mode même chaîne : le voisin a déjà le segment s'il a reçu des octets récemment."""
        if self.mode != "meme" or not self.ready[s]:
            return False
        lo = max(0, s - int(SEG))
        return any(self.link[k] >= 50 for k in range(lo, s + 1))


def simulate(strategy, trace, nb=None):
    """Moteur v4 + voisin. nb=None : seul."""
    t, live = 0.0, LIVE0
    seg_idx = int((live - strategy.start_latency()) // SEG)
    play = seg_idx * SEG
    downloaded_end = play
    playing = stalled = False
    dl = None
    stall_time = 0.0
    stalls = switches = 0
    bitrates, lat = [], []
    qoe = lat_pen = 0.0
    while t < DURATION:
        s = int(t)
        bw = trace[s]
        latency = live - play
        buffer_s = downloaded_end - play
        if dl is None:
            if live >= (seg_idx + 1) * SEG:
                r = strategy.choose_bitrate(t, buffer_s, latency)
                local = nb is not None and nb.has_segment(s)
                if local and LOCAL_QUALITY:
                    r = nb.quality(s)          # on prend le segment dans la qualité que le voisin possède
                dl = {"r": r, "left": r * SEG, "size": r * SEG, "wait": 0.02 if local else RTT, "t0": t, "local": local}
        else:
            if dl["wait"] > 0:
                dl["wait"] -= DT
            else:
                if dl["local"] and nb.ready[s]:
                    got = LOCAL_KBPS
                else:
                    extra = nb.extra_bw(s) if nb is not None else 0.0
                    got = bw + extra
                    if nb is not None:
                        nb.relayed_kbit += extra * DT
                dl["left"] -= got * DT
                if got < 50:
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
                    dl = {"r": low, "left": low * SEG, "size": low * SEG, "wait": RTT, "t0": t, "local": False}
            if dl is not None and dl["left"] <= 0:
                if not dl["local"]:                 # un segment local ne dit rien du réseau mobile
                    strategy.observe(dl["size"] / max(t - dl["t0"], 1e-3))
                r = dl["r"]
                if bitrates and r != bitrates[-1]:
                    switches += 1
                    qoe -= abs(r - bitrates[-1]) / 1000
                qoe += r / 1000
                lat_pen += V4.LAMBDA * latency
                bitrates.append(r)
                downloaded_end += SEG
                seg_idx += 1
                dl = None
                strategy.on_segment(t, downloaded_end - play, latency)
        buffer_s = downloaded_end - play
        if not playing and buffer_s >= SEG:
            playing = True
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
            lat.append(live - play)
        t += DT
        live += DT
    qoe -= 4.3 * stall_time
    n = max(1, len(bitrates))
    return {
        "qoe_lat": (qoe - lat_pen) / n,
        "stall_pct": 100 * stall_time / DURATION,
        "stalls": stalls,
        "bitrate": statistics.mean(bitrates) if bitrates else 0,
        "latency": statistics.mean(lat) if lat else 0,
        "relais_Mo_h": (nb.relayed_kbit / 8 / 1000) * 3600 / DURATION if nb else 0.0,
    }


BEST = (300.0, 90.0, 30.0, False)
SCENARIOS = {
    "Seul (v4)": None,
    "Voisin autre chaîne, 50 % du temps, coupures liées 50 %": ("autre", 0.5, 0.5),
    "Voisin même chaîne, 50 % du temps, coupures liées 50 %": ("meme", 0.5, 0.5),
    "Voisin même chaîne, 50 % du temps, même antenne (100 %)": ("meme", 0.5, 1.0),
    "Voisin même chaîne, 100 % du temps, coupures liées 50 %": ("meme", 1.0, 0.5),
    "Voisin même chaîne, 20 % du temps, coupures liées 50 %": ("meme", 0.2, 0.5),
    "Voisin autre chaîne, 50 % du temps, même antenne (100 %)": ("autre", 0.5, 1.0),
}

_TEST = None


def eval_scenario(name):
    global _TEST
    if _TEST is None:
        _TEST = V4.test_nets()
    sc = SCENARIOS[name]
    out = {}
    for net, trs in _TEST.items():
        rows, mem = [], None
        for i, tr in enumerate(trs):
            st = V4.ElastiqueV4(LADDER, mem, *BEST)
            nb = None
            if sc:
                other = trs[(i + len(trs) // 2) % len(trs)]          # une autre trace du même réseau
                nb = Neighbour(tr, other, sc[1], sc[2], sc[0], seed=7000 + i)
            rows.append(simulate(st, tr, nb))
            mem = st.memory_out()
        out[net] = rows
    return name, out

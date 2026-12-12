"""
Trigenys Live - simulateur R&D, version 6 : des ondes au lecteur.

HYPOTHÈSES ÉCRITES AVANT LES ESSAIS (critère : QoE avec retard, traces de test, Wilcoxon + Holm sur 9 terrains)
  H0 (réalisme) : avec le démarrage lent de TCP après chaque pause (Huang et al., IMC 2012), la v4 perd en
                  qualité, surtout sur les réseaux rapides.
  H1 (débit « en régime ») : mesurer le débit sur la seconde moitié de chaque téléchargement (hors démarrage
                  lent) rend une partie de cette perte.
  H2 (prévision prudente) : choisir la qualité sur un quantile bas des débits récents (idée du 5e centile de
                  Sprout, et de la prédiction en distribution de Fugu) au lieu de min(rapide, lent)
                  réduit les coupures sans coûter de qualité.
  H3 (« par rapprochement ») : profiter des pauses du direct (segment suivant pas encore publié) pour
                  remplacer des segments déjà en tampon par une meilleure qualité (FAST SWITCHING de Spiteri
                  et al.) augmente la qualité, pour un gaspillage de données limité.

Nouveautés du moteur :
  - démarrage lent de TCP : fenêtre remise à 10 paquets après plus de IDLE_RESET s sans trafic, puis doublée
    à chaque aller-retour jusqu'au débit du lien (option SLOW_START) ;
  - suivi segment par segment du tampon (qualité de chaque segment, remplaçable) ;
  - QoE calculée sur les segments réellement joués, avec leur qualité finale ;
  - comptage des données gaspillées (segments remplacés).
"""
import statistics

import simulateur_v2 as V2
import simulateur_v4 as V4
from simulateur_v2 import SEG, DT, DURATION, LIVE0, RTT, LADDER

SLOW_START = True
IDLE_RESET = 0.3                 # s sans trafic avant remise à zéro de la fenêtre (~ RTO, au moins 200 ms)
CWND0 = 10 * 1460 * 8 / 1000     # kbit : fenêtre initiale de 10 paquets (RFC 6928)
REPLACE_MARGIN = 1.5             # un segment n'est remplaçable qu'à 1,5 segment au moins de la tête de lecture
LOG = None                       # si liste : on y note chaque téléchargement terminé (t0, kbit, durée simulée, remplacement)


class Conn:
    """Connexion TCP simplifiée : débit = min(lien, fenêtre / RTT)."""

    def __init__(self):
        self.cwnd = CWND0
        self.last_active = -1e9

    def start(self, t):
        if SLOW_START and t - self.last_active > IDLE_RESET:
            self.cwnd = CWND0

    def rate(self, bw):
        if not SLOW_START:
            return bw
        r = min(bw, self.cwnd / RTT)
        if self.cwnd / RTT < bw:
            self.cwnd *= 2 ** (DT / RTT)
        else:
            self.cwnd = min(self.cwnd, 2 * bw * RTT + CWND0)
        return r


class ElastiqueV6(V4.ElastiqueV4):
    name = "v6"

    def __init__(self, ladder, memory=None, steady=False, q=None, replace=False, min_gain=1):
        tau, calm, a, audio = V4.BEST_V4
        super().__init__(ladder, memory, tau, calm, a, audio)
        self.steady, self.q, self.replace, self.min_gain = steady, q, replace, min_gain

    def estimate(self):
        if self.fast is None:
            return None
        if self.q is None:
            return min(self.fast, self.slow)
        s = sorted(self.samples[-10:])
        k = self.q * (len(s) - 1)
        lo = int(k)
        hi = min(lo + 1, len(s) - 1)
        return s[lo] + (s[hi] - s[lo]) * (k - lo)

    def target_rate(self, buffer_s):
        est = self.estimate()
        if est is None:
            return self.ladder[0]
        ok = [r for r in self.ladder if r <= self.factor(buffer_s) * est]
        return ok[-1] if ok else self.ladder[0]

    def choose_bitrate(self, t, buffer_s, latency):
        self.now = t
        if self.fast is None:
            return self.ladder[0]
        est = self.estimate()
        f = self.factor(buffer_s)
        ok = [r for r in self.ladder if r <= f * est]
        r = ok[-1] if ok else self.ladder[0]
        cur = self.cur
        if cur is not None:
            if r > cur:
                need = min(10.0, 0.75 * max(0.0, latency - SEG))
                if buffer_s >= need and t - self.last_up >= self.UP_GAP:
                    r = self.ladder[self.ladder.index(cur) + 1]
                    self.last_up = t
                else:
                    r = cur
            elif r < cur and buffer_s >= 2 * SEG and cur <= (f + self.DOWN_MARGIN) * est:
                r = cur
        self.cur = self.last_r = r
        return r

    def pick_replacement(self, t, play, segs, buffer_s):
        """Segment du tampon à remplacer pendant une pause du direct (règle FAST SWITCHING), ou None."""
        if not self.replace or self.fast is None:
            return None
        b = self.target_rate(buffer_s)
        est = self.estimate()
        for sg in segs:                                       # du plus proche au plus lointain
            ahead = sg["start"] - play
            if ahead < REPLACE_MARGIN * SEG or self.ladder.index(b) - self.ladder.index(sg["r"]) < self.min_gain:
                continue
            if b * SEG / max(0.7 * est, 1.0) < ahead - SEG:    # téléchargement prudent avant l'échéance
                return sg, b
        return None


def simulate(strategy, trace):
    t, live = 0.0, LIVE0
    seg_idx = int((live - strategy.start_latency()) // SEG)
    play = seg_idx * SEG
    downloaded_end = play
    playing = stalled = False
    dl = None
    conn = Conn()
    stall_time = 0.0
    stalls = 0
    segs = []                       # segments téléchargés : {start, r, lat}
    lat = []
    wasted = total = 0.0
    replaced = 0
    while t < DURATION:
        s = int(t)
        bw = trace[s]
        latency = live - play
        buffer_s = downloaded_end - play
        if dl is None:
            if live >= (seg_idx + 1) * SEG:
                r = strategy.choose_bitrate(t, buffer_s, latency)
                dl = {"r": r, "left": r * SEG, "size": r * SEG, "wait": RTT, "t0": t, "half": None, "rep": None}
                conn.start(t)
            elif getattr(strategy, "replace", False) and playing and not stalled and int(t / DT) % 5 == 0:
                pick = strategy.pick_replacement(t, play, [g for g in segs if g["start"] >= play], buffer_s)
                if pick and strategy.replace == "tail":
                    # fin de tampon (ce que permettent Media3 et hls.js) : jeter du segment visé à la fin,
                    # puis recharger par le chemin normal, le premier segment au palier visé
                    sg, b = pick
                    drop = [g for g in segs if g["start"] >= sg["start"]]
                    wasted += sum(g["r"] * SEG for g in drop)
                    segs = [g for g in segs if g["start"] < sg["start"]]
                    downloaded_end = sg["start"]
                    seg_idx = int(round(sg["start"] / SEG))
                    replaced += 1
                    dl = {"r": b, "left": b * SEG, "size": b * SEG, "wait": RTT, "t0": t, "half": None, "rep": None}
                    conn.start(t)
                elif pick:
                    sg, b = pick
                    dl = {"r": b, "left": b * SEG, "size": b * SEG, "wait": RTT, "t0": t, "half": None, "rep": sg}
                    conn.start(t)
        else:
            if dl["wait"] > 0:
                dl["wait"] -= DT
            else:
                got = conn.rate(bw)
                dl["left"] -= got * DT
                if getattr(conn, "reconnect", False):          # modèle corrigé : délai expiré -> reconnexion
                    conn.reconnect = False
                    wasted += dl["size"] - dl["left"]
                    dl["left"], dl["wait"] = dl["size"], conn.hs_wait + RTT
                total += got * DT
                if dl["half"] is None and dl["left"] <= dl["size"] / 2:
                    dl["half"] = t
                if bw < 50:
                    dl["dead"] = dl.get("dead", 0.0) + DT
                elif dl.get("dead", 0.0) > 0 and hasattr(strategy, "on_dead"):
                    strategy.now = t
                    strategy.on_dead(dl["dead"])
                    dl["dead"] = 0.0
            conn.last_active = t
            el = t - dl["t0"]
            low = strategy.ladder[0]
            if dl["rep"] is not None:
                # remplacement : on abandonne si le segment visé arrive trop près de la lecture
                if dl["rep"]["start"] - play < SEG:
                    wasted += dl["size"] - dl["left"]
                    dl = None
            elif strategy.abandon and dl["r"] > low and dl["left"] > 0 and playing and el > 1.0:
                speed = (dl["size"] - dl["left"]) / max(el, 1e-6)
                if strategy.should_abandon(buffer_s, dl["left"] / max(speed, 1e-6)):
                    strategy.observe(max(speed, 1.0))
                    strategy.cur = low
                    wasted += dl["size"] - dl["left"]
                    dl = {"r": low, "left": low * SEG, "size": low * SEG, "wait": RTT, "t0": t, "half": None, "rep": None}
                    conn.start(t)
            if dl is not None and dl["left"] <= 0:
                dur = max(t - dl["t0"], 1e-3)
                if LOG is not None:
                    LOG.append((dl["t0"], dl["size"], dur, dl["rep"] is not None))
                full = dl["size"] / dur
                if getattr(strategy, "steady", False) and dl["half"] is not None and t - dl["half"] > 0.05:
                    strategy.observe((dl["size"] / 2) / (t - dl["half"]))
                else:
                    strategy.observe(full)
                if dl["rep"] is not None:
                    sg = dl["rep"]
                    if sg["start"] >= play:
                        wasted += sg["r"] * SEG
                        sg["r"] = dl["r"]
                        replaced += 1
                    else:
                        wasted += dl["size"]
                else:
                    segs.append({"start": downloaded_end, "r": dl["r"], "lat": latency})
                    downloaded_end += SEG
                    seg_idx += 1
                    strategy.on_segment(t, downloaded_end - play, latency)
                dl = None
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
    played = [g for g in segs if g["start"] < play] or segs[:1]
    rs = [g["r"] for g in played]
    qoe = sum(r / 1000 for r in rs) - sum(abs(a - b) / 1000 for a, b in zip(rs[1:], rs[:-1]))
    qoe -= 4.3 * stall_time
    n = max(1, len(rs))
    lat_pen = sum(V4.LAMBDA * g["lat"] for g in played)
    return {
        "qoe_lat": (qoe - lat_pen) / n,
        "qoe": qoe / n,
        "stall_pct": 100 * stall_time / DURATION,
        "stalls": stalls,
        "bitrate": statistics.mean(rs) if rs else 0,
        "switches": sum(1 for a, b in zip(rs[1:], rs[:-1]) if a != b),
        "latency": statistics.mean(lat) if lat else 0,
        "waste_pct": 100 * wasted / max(total, 1.0),
        "replaced": replaced,
    }


# ------------------------------------------------------------------ banc d'essai
CONFIGS = {
    "v4": dict(),
    "v4 + débit en régime (H1)": dict(steady=True),
    "v4 + quantile prudent (H2)": dict(q=0.25),
    "v4 + remplacement (H3)": dict(replace=True),
    "v6 = H1 + H2 + H3": dict(steady=True, q=0.25, replace=True),
}

_NETS = {}


def nets(kind):
    if kind not in _NETS:
        _NETS[kind] = V4.train_nets() if kind == "train" else V4.test_nets()
    return _NETS[kind]


def eval_cfg(args):
    """(nom, options, 'train'|'test', slow_start) -> (nom, {réseau: [lignes]})"""
    global SLOW_START
    name, opts, kind, ss = args
    SLOW_START = ss
    out = {}
    for net, trs in nets(kind).items():
        rows, mem = [], None
        for tr in trs:
            st = ElastiqueV6(LADDER, mem, **opts)
            rows.append(simulate(st, tr))
            mem = st.memory_out()
        out[net] = rows
    return name, out

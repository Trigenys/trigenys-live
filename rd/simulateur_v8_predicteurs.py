"""
Trigenys Live - v8 : vrais prédicteurs de débit, branchés sur le même planificateur que l'oracle.

Chaque prédicteur ne voit que le passé (débits mesurés segment par segment, coupures déjà vues).
Il fournit une prévision du débit seconde par seconde sur 60 s (ou plusieurs scénarios pondérés),
et le planificateur (216 plans en 3 morceaux, comme l'oracle) choisit la qualité du segment.
Retard, vitesse de lecture et remplacement de segments : identiques à la v6.

Prédicteurs :
  HM       moyenne harmonique des 5 derniers débits (MPC-HM, Yin et al. 2015 ; règle des lecteurs)
  RobustHM HM divisée par (1 + plus grande erreur relative des 5 dernières prévisions) (RobustMPC)
  EWMA     min(moyenne rapide, moyenne lente) : l'estimateur de la v6
  Sprout   log-débit en marche au hasard : prévision prudente qui s'élargit avec l'horizon,
           débit(h) = estimation x exp(-z . sigma . racine(h))   (Winstein et al., NSDI 2013)
  HMM      chaîne de Markov cachée à 6 états gaussiens sur le log-débit par fenêtre de 4 s, apprise
           par groupe de réseaux sur les traces d'apprentissage ; prévision = moyenne de l'état le plus
           probable à chaque pas futur (CS2P, Sun et al., SIGCOMM 2016)
  GBM      gradient boosting (scikit-learn) qui prédit le log-débit moyen sur 0-10, 10-30 et 30-60 s
           à partir des débits récents et des coupures vues ; médiane (valeur unique)
  GBM-dist les quantiles 10 %, 50 %, 90 % comme 3 scénarios pondérés 1/4, 1/2, 1/4 ; le plan retenu
           maximise la QoE moyenne sur les scénarios (MPC stochastique, idée de Fugu, Yan et al. 2019)
  Oracle   le vrai futur (plafond, même planificateur)
"""
import bisect
import math

import numpy as np

import simulateur_v6 as V6
import simulateur_v7_plafond as P
from simulateur_v2 import SEG, RTT, LADDER

H = 60          # horizon de planification (s)
EPOCH = 4       # pas des modèles appris (s), = durée d'un segment


# ------------------------------------------------------------------ prévision -> temps de téléchargement
class Prevision:
    """Débit prévu seconde par seconde à partir de t0 (au-delà : dernière valeur)."""

    def __init__(self, series, t0):
        self.t0 = t0
        self.s = [max(1.0, float(v)) for v in series]
        self.cum = [0.0]
        for v in self.s:
            self.cum.append(self.cum[-1] + v)

    def C(self, t):
        x = t - self.t0
        if x <= 0:
            return 0.0
        i = int(x)
        if i >= len(self.s):
            return self.cum[-1] + (x - len(self.s)) * self.s[-1]
        return self.cum[i] + (x - i) * self.s[i]

    def finish(self, t0, size):
        t = t0 + RTT
        target = self.C(t) + size
        if target > self.cum[-1]:
            return self.t0 + len(self.s) + (target - self.cum[-1]) / self.s[-1]
        i = bisect.bisect_left(self.cum, target)
        k = i - 1
        return max(t, self.t0 + k + (target - self.cum[k]) / self.s[k])


# ------------------------------------------------------------------ caractéristiques pour les modèles appris
def features(hist_rates, hist_t, gaps_t, t):
    """hist_rates : débits mesurés (kbit/s) ; gaps_t : instants des coupures vues."""
    lr = [math.log(max(r, 1.0)) for r in hist_rates[-10:]] or [math.log(500.0)]
    last5 = (lr[:1] * 5 + lr)[-5:]
    arr = np.array(lr)
    since = min(600.0, t - gaps_t[-1]) if gaps_t else 600.0
    n120 = sum(1 for g in gaps_t if t - g < 120)
    slope = (last5[-1] - last5[0]) / 4.0
    return last5 + [arr.mean(), arr.std(), arr.min(), since, n120, slope]


def windows(trace, t_end):
    """Débits « observés » : moyenne du vrai débit par fenêtre de 4 s jusqu'à t_end."""
    out, ts = [], []
    for e in range(EPOCH, int(t_end) + 1, EPOCH):
        out.append(sum(trace[e - EPOCH:e]) / EPOCH)
        ts.append(e)
    return out, ts


def outages(trace, t_end):
    return [s for s in range(1, int(t_end)) if trace[s] < 50 <= trace[s - 1]]


HORIZONS = [(0, 10), (10, 30), (30, 60)]


def train_gbm(train_traces, seed=0):
    from sklearn.ensemble import HistGradientBoostingRegressor
    X, Y = [], []
    for tr in train_traces:
        for t in range(40, 600 - 60, EPOCH):
            r, ts = windows(tr, t)
            X.append(features(r, ts, outages(tr, t), t))
            Y.append([math.log(max(1.0, sum(tr[t + a:t + b]) / (b - a))) for a, b in HORIZONS])
    X, Y = np.array(X), np.array(Y)
    models = {}
    for q in (0.1, 0.5, 0.9):
        models[q] = [HistGradientBoostingRegressor(loss="quantile", quantile=q, max_iter=200,
                                                   learning_rate=0.05, random_state=seed).fit(X, Y[:, j])
                     for j in range(len(HORIZONS))]
    return models


# ------------------------------------------------------------------ chaîne de Markov cachée (CS2P)
class GaussHMM:
    def __init__(self, k=6, seed=0):
        self.k = k
        self.rng = np.random.default_rng(seed)

    def fit(self, seqs, iters=40):
        allx = np.concatenate(seqs)
        k = self.k
        self.mu = np.quantile(allx, (np.arange(k) + 0.5) / k)
        self.var = np.full(k, allx.var() / k + 1e-3)
        self.A = np.full((k, k), 0.05 / (k - 1))
        np.fill_diagonal(self.A, 0.95)
        self.pi = np.full(k, 1.0 / k)
        for _ in range(iters):
            A_num = np.zeros((k, k)); g_sum = np.zeros(k); g_x = np.zeros(k); g_x2 = np.zeros(k); pi_acc = np.zeros(k)
            for x in seqs:
                B = self._emis(x)
                al, c = self._forward(B)
                be = self._backward(B, c)
                g = al * be
                g /= g.sum(1, keepdims=True)
                pi_acc += g[0]
                g_sum += g.sum(0); g_x += (g * x[:, None]).sum(0); g_x2 += (g * (x[:, None] ** 2)).sum(0)
                if len(x) > 1:
                    A_num += (al[:-1].T @ (B[1:] * be[1:] / c[1:, None])) * self.A
            self.pi = pi_acc / pi_acc.sum()
            self.A = A_num / A_num.sum(1, keepdims=True)
            self.mu = g_x / g_sum
            self.var = np.maximum(g_x2 / g_sum - self.mu ** 2, 1e-3)
        return self

    def _emis(self, x):
        return np.exp(-(x[:, None] - self.mu) ** 2 / (2 * self.var)) / np.sqrt(2 * np.pi * self.var) + 1e-300

    def _forward(self, B):
        n = len(B); al = np.zeros((n, self.k)); c = np.zeros(n)
        a = self.pi * B[0]; c[0] = a.sum(); al[0] = a / c[0]
        for t in range(1, n):
            a = (al[t - 1] @ self.A) * B[t]; c[t] = a.sum(); al[t] = a / c[t]
        return al, c

    def _backward(self, B, c):
        n = len(B); be = np.ones((n, self.k))
        for t in range(n - 2, -1, -1):
            be[t] = (self.A @ (B[t + 1] * be[t + 1])) / c[t + 1]
        return be

    def filter_step(self, post, x):
        prior = self.pi if post is None else post @ self.A
        p = prior * self._emis(np.array([x]))[0]
        return p / p.sum()


def train_hmm(train_traces):
    seqs = [np.log(np.maximum(1.0, np.array(windows(tr, 600)[0]))) for tr in train_traces]
    return GaussHMM().fit(seqs)


# ------------------------------------------------------------------ stratégie : v6 + planificateur + prédicteur
class Predictive(V6.ElastiqueV6):
    def __init__(self, ladder, memory=None, kind="HM", trace=None, model=None, z=1.0, fallback=0.0):
        super().__init__(ladder, memory, steady=True, replace=True)
        self.kind, self.model, self.z = kind, model, z
        self.fallback = fallback   # v8 : sous ce débit estimé (kbit/s), on reprend la règle de la v6
        self.hist_r, self.hist_t = [], []
        self.gap_t = []
        self.preds = []            # pour RobustHM : (prévision, instant)
        self.post = None
        self.oracle = P.Futur(trace) if kind == "Oracle" else None

    def observe(self, kbps):
        super().observe(kbps)
        if self.kind == "RobustHM" and self.preds:
            self.preds[-1] = (self.preds[-1][0], kbps)
        self.hist_r.append(kbps)
        self.hist_t.append(getattr(self, "now", 0.0))
        if self.kind == "HMM" and self.model is not None:
            self.post = self.model.filter_step(self.post, math.log(max(kbps, 1.0)))

    def on_dead(self, seconds):
        super().on_dead(seconds)
        self.gap_t.append(getattr(self, "now", 0.0))

    # --- prévisions : liste de (poids, série par seconde sur H s)
    def forecast(self, t):
        r = self.hist_r
        if not r:
            return [(1.0, [LADDER[0]] * H)]
        if self.kind in ("HM", "RobustHM"):
            last = r[-5:]
            hm = len(last) / sum(1.0 / max(x, 1.0) for x in last)
            if self.kind == "RobustHM":
                errs = [abs(p - a) / max(a, 1.0) for p, a in self.preds[-5:] if a is not None]
                self.preds.append((hm, None))
                hm = hm / (1 + (max(errs) if errs else 0.0))
            return [(1.0, [hm] * H)]
        if self.kind == "EWMA":
            return [(1.0, [self.estimate()] * H)]
        if self.kind == "Sprout":
            lr = [math.log(max(x, 1.0)) for x in r[-10:]]
            ts = self.hist_t[-10:]
            est = math.exp(sum(lr[-3:]) / len(lr[-3:]))
            d = [((lr[i] - lr[i - 1]) ** 2) / max(ts[i] - ts[i - 1], 1.0) for i in range(1, len(lr))]
            sig = math.sqrt(sum(d) / len(d)) if d else 0.3
            return [(1.0, [est * math.exp(-self.z * sig * math.sqrt(h + 1)) for h in range(H)])]
        if self.kind == "HMM":
            if self.post is None:
                return [(1.0, [r[-1]] * H)]
            out, p = [], self.post
            for e in range(H // EPOCH + 1):
                p = p @ self.model.A
                out += [math.exp(self.model.mu[int(np.argmax(p))])] * EPOCH
            return [(1.0, out[:H])]
        if self.kind in ("GBM", "GBM-dist"):
            x = np.array([features(r, self.hist_t, self.gap_t, t)])
            def series(q):
                vals = [math.exp(m.predict(x)[0]) for m in self.model[q]]
                s = []
                for (a, b), v in zip(HORIZONS, vals):
                    s += [v] * (b - a)
                return s
            if self.kind == "GBM":
                return [(1.0, series(0.5))]
            return [(0.25, series(0.1)), (0.5, series(0.5)), (0.25, series(0.9))]
        raise ValueError(self.kind)

    def plan(self, t, b0, seq, fut):
        tt, b, last, score = t, b0, self.cur, 0.0
        for i, rr in enumerate(seq):
            start = max(tt, t + i * SEG)
            if i > 0:
                b -= start - tt
                if b < 0:
                    score -= 4.3 * (-b); b = 0.0
            fin = fut.finish(start, rr * SEG)
            b -= fin - start
            if b < 0:
                score -= 4.3 * (-b); b = 0.0
            b += SEG
            score += rr / 1000
            if last is not None:
                score -= abs(rr - last) / 1000
            last, tt = rr, fin
        return score

    def choose_bitrate(self, t, buffer_s, latency):
        self.now = t
        est = self.estimate()
        if self.fallback and (est is None or est < self.fallback):
            return V6.ElastiqueV6.choose_bitrate(self, t, buffer_s, latency)
        if self.kind == "Oracle":
            scen = [(1.0, self.oracle)]
        else:
            scen = [(w, Prevision(s, t)) for w, s in self.forecast(t)]
        n = int(math.ceil(H / SEG)); m = 1 + (n - 1) // 2
        best, best_r = -1e18, self.ladder[0]
        for a in self.ladder:
            for b in self.ladder:
                for c in self.ladder:
                    seq = [a] + [b] * (m - 1) + [c] * (n - m)
                    sc = sum(w * self.plan(t, buffer_s, seq, f) for w, f in scen)
                    if sc > best:
                        best, best_r = sc, a
        self.cur = self.last_r = best_r
        return best_r


# ------------------------------------------------------------------ banc d'essai
_MODELS = {}


def models():
    """Modèles appris sur les traces d'apprentissage uniquement : un par groupe + un global."""
    if not _MODELS:
        tr = V6.nets("train")
        allt = [x for v in tr.values() for x in v]
        _MODELS["gbm_global"] = train_gbm(allt)
        _MODELS["hmm_global"] = train_hmm(allt)
        for net, v in tr.items():
            _MODELS["hmm:" + net] = train_hmm(v)
    return _MODELS


def model_for(kind, net):
    if kind not in ("HMM", "GBM", "GBM-dist"):
        return None
    m = models()
    if kind == "HMM":
        key = "hmm:" + net.replace("Norvège (test)", "Norvège (apprentissage)")
        return m.get(key, m["hmm_global"])
    if kind in ("GBM", "GBM-dist"):
        return m["gbm_global"]
    return None


def eval_v8(args):
    """(nom, 'train'|'test', z, seuil de repli) -> (nom, {réseau: [lignes]})"""
    name, split, z, fb = args
    V6.SLOW_START = True
    out = {}
    for net, trs in V6.nets(split).items():
        rows, mem = [], None
        for tr in trs:
            if name == "v6":
                st = V6.ElastiqueV6(LADDER, mem, steady=True, replace=True)
            else:
                st = Predictive(LADDER, mem, kind="Sprout", trace=tr, z=z, fallback=fb)
            rows.append(V6.simulate(st, tr))
            mem = st.memory_out()
        out[net] = rows
    return name, out


def eval_pred(args):
    """(kind, 'train'|'test', z) -> (kind, {réseau: [lignes]})"""
    kind, split, z = args
    V6.SLOW_START = True
    out = {}
    for net, trs in V6.nets(split).items():
        rows, mem = [], None
        mdl = model_for(kind, net)
        for tr in trs:
            if kind == "v6":
                st = V6.ElastiqueV6(LADDER, mem, steady=True, replace=True)
            else:
                st = Predictive(LADDER, mem, kind=kind, trace=tr, model=mdl, z=z)
            rows.append(V6.simulate(st, tr))
            mem = st.memory_out()
        out[net] = rows
    return kind if z is None else f"{kind}", out

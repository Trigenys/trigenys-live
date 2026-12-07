"""
Analyse du banc : (1) erreur de l'ancien modèle de réseau contre le vrai TCP / QUIC émulé ;
(2) calibration du modèle corrigé sur les expériences « calibration » ; (3) erreur sur « validation » ;
(4) comparaison directe TCP / QUIC sur les mêmes calendriers.
"""
import itertools
import os
import json
import math
import statistics
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import modele_reseau as M  # noqa: E402

D = os.path.join(os.path.dirname(os.path.abspath(__file__)), "exp")
plan = json.load(open(f"{D}/plan.json"))


def charger(eid, proto):
    try:
        rows = json.load(open(f"{D}/{eid}_{proto}.json"))
    except FileNotFoundError:
        return None
    return [(st, en, n, rc) for ts, st, en, n, rc in rows]


def erreurs(eid, proto, model, **over):
    tr = json.load(open(f"{D}/{eid}_trace.json"))
    mes = charger(eid, proto)
    if not mes:
        return []
    pred = M.predire(tr, [(s, e, n) for s, e, n, _ in mes], model, **over)
    return [(p, e - s) for p, (s, e, n, _) in zip(pred, mes)]


def metriques(pairs):
    lr = [math.log(max(p, 1e-3) / max(r, 1e-3)) for p, r in pairs]
    ape = sorted(abs(p - r) / r for p, r in pairs)
    longs = [(p, r) for p, r in pairs if r > 4.0]
    rappel = sum(1 for p, r in longs if p > 4.0) / len(longs) if longs else float("nan")
    fausses = sum(1 for p, r in pairs if p > 4.0 and r <= 4.0)
    tot_p, tot_r = sum(p for p, _ in pairs), sum(r for _, r in pairs)
    return {"n": len(pairs), "erreur_mediane_%": 100 * ape[len(ape) // 2], "erreur_p90_%": 100 * ape[int(0.9 * len(ape))],
            "biais_median_%": 100 * (math.exp(statistics.median(lr)) - 1), "erreur_duree_totale_%": 100 * (tot_p - tot_r) / tot_r,
            "longs_reels": len(longs), "longs_detectes_%": 100 * rappel, "longs_inventes": fausses,
            "_score": statistics.mean(abs(x) for x in lr)}


def groupe(role, proto, model, **over):
    pairs = []
    for p in plan:
        if p["role"] == role:
            pairs += erreurs(p["id"], proto, model, **over)
    return pairs


if __name__ == "__main__":
    res = {}
    for proto in ("tcp", "quic"):
        # (1) ancien modèle
        for role in ("calibration", "validation"):
            res[(proto, "ancien", role)] = metriques(groupe(role, proto, "ancien"))
        # (2) calibration du modèle corrigé (grille)
        best = None
        for eta, rto0, idle in itertools.product([0.86, 0.89, 0.92, 0.95, 0.98], [0.3, 0.6, 1.0, 2.0], [0.3, 1.0]):
            sc = metriques(groupe("calibration", proto, proto, eta=eta, rto0=rto0, cwnd_idle=idle))["_score"]
            if best is None or sc < best[0]:
                best = (sc, dict(eta=eta, rto0=rto0, cwnd_idle=idle))
        res[(proto, "reglage", "")] = best[1]
        for role in ("calibration", "validation"):
            res[(proto, "corrige", role)] = metriques(groupe(role, proto, proto, **best[1]))
        # ablation : modèle corrigé sans délai d'expiration / sans attente de retransmission
        res[(proto, "corrige_sans_timeout", "validation")] = metriques(groupe("validation", proto, proto, timeout=None, **best[1]))
        res[(proto, "corrige_sans_rto", "validation")] = metriques(groupe("validation", proto, proto, **{**best[1], "rto0": None}))
    # (4) TCP contre QUIC, mêmes calendriers
    comp = []
    for p in plan:
        a, b = charger(p["id"], "tcp"), charger(p["id"], "quic")
        if a and b:
            k = min(len(a), len(b))
            dt = [a[i][1] - a[i][0] for i in range(k)]
            dq = [b[i][1] - b[i][0] for i in range(k)]
            comp.append({"id": p["id"], "reseau": p["reseau"],
                         "duree_mediane_tcp": statistics.median(dt), "duree_mediane_quic": statistics.median(dq),
                         "longs_tcp": sum(1 for x in dt if x > 4), "longs_quic": sum(1 for x in dq if x > 4),
                         "fin_tcp": a[k - 1][1], "fin_quic": b[k - 1][1],
                         "reconnexions_tcp": sum(r for *_, r in a), "reconnexions_quic": sum(r for *_, r in b)})
    out = {"|".join(k): v for k, v in res.items()}
    out["comparaison_tcp_quic"] = comp
    json.dump(out, open(f"{D}/analyse.json", "w"), ensure_ascii=False, indent=1, default=float)
    for k, v in res.items():
        print(k, {kk: (round(vv, 2) if isinstance(vv, float) else vv) for kk, vv in v.items() if not kk.startswith("_")})
    print()
    for c in comp:
        print(c)

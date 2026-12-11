"""Spike règle 5 : remplacement « fin de tampon » (tail) contre H1, réseaux de test, démarrage lent.

Moyennes : moyenne des moyennes par réseau (comme resultats_v6_test.csv).
Wilcoxon apparié sur les traces avec approximation normale et correction des ex aequo,
puis correction de Holm sur les variantes comparées à H1, par métrique.
Sortie : resultats/regle5_tail_test.csv.
"""
import csv
import math
import statistics
from multiprocessing import Pool

import simulateur_v6 as V6

SPEC = dict(steady=True)            # v6 spécifiée (vecteurs de conformité, adaptateurs) : q=None
H2M = dict(steady=True, q=0.5)      # H1 + H2m, simulée mais non retenue
FAMILLES = {
    "v6 spécifiée (sans H2m)": [(f"v6 {m} g{g}", dict(SPEC, replace=r, min_gain=g))
                                for m, r in (("insertion", True), ("fin de tampon", "tail")) for g in (1, 2)],
    "avec H2m (non retenue)": [(f"H2m {m} g{g}", dict(H2M, replace=r, min_gain=g))
                               for m, r in (("insertion", True), ("fin de tampon", "tail")) for g in (1, 2)],
}
VARIANTES = [("H1", dict(steady=True))] + [v for f in FAMILLES.values() for v in f]
METRIQUES = ["qoe_lat", "stall_pct", "bitrate", "waste_pct"]


def wilcoxon(x, y):
    """p bilatéral du test des rangs signés (différences nulles écartées, approximation normale)."""
    d = [a - b for a, b in zip(x, y) if a != b]
    n = len(d)
    if n == 0:
        return 1.0
    order = sorted(range(n), key=lambda i: abs(d[i]))
    ranks, i, ties = [0.0] * n, 0, 0.0
    while i < n:
        j = i
        while j + 1 < n and abs(d[order[j + 1]]) == abs(d[order[i]]):
            j += 1
        for k in range(i, j + 1):
            ranks[order[k]] = (i + j) / 2 + 1
        t = j - i + 1
        ties += t ** 3 - t
        i = j + 1
    w = sum(r for r, v in zip(ranks, d) if v > 0)
    mu = n * (n + 1) / 4
    sd = math.sqrt(n * (n + 1) * (2 * n + 1) / 24 - ties / 48)
    if sd == 0:
        return 1.0
    z = (abs(w - mu) - 0.5) / sd
    return max(0.0, min(1.0, math.erfc(max(z, 0) / math.sqrt(2))))


def holm(ps):
    order = sorted(range(len(ps)), key=lambda i: ps[i])
    out, best = [0.0] * len(ps), 0.0
    for rank, i in enumerate(order):
        best = max(best, min(1.0, (len(ps) - rank) * ps[i]))
        out[i] = best
    return out


def flat(res):
    return [r for net in sorted(res) for r in res[net]]


if __name__ == "__main__":
    assert abs(wilcoxon([1, 2, 3, 4, 5, 6, 7, 8], [0] * 8) - 0.0142) < 0.002   # table : W=36, n=8
    assert [round(p, 9) for p in holm([0.01, 0.04, 0.03])] == [0.03, 0.06, 0.06]
    with Pool() as p:
        res = dict(p.map(V6.eval_cfg, [(n, o, "test", True) for n, o in VARIANTES]))
    ref = flat(res["H1"])
    pvals = {}    # Holm par famille, métrique par métrique
    for fam in FAMILLES.values():
        noms = [n for n, _ in fam]
        for m in METRIQUES:
            ps = holm([wilcoxon([r[m] for r in flat(res[n])], [r[m] for r in ref]) for n in noms])
            pvals.update({(n, m): p for n, p in zip(noms, ps)})
    with open("resultats/regle5_tail_test.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["variante", "n_traces"] + [x for m in METRIQUES for x in (m, f"holm_{m}")])
        for n, _ in VARIANTES:
            rows = flat(res[n])
            ligne = [n, len(rows)]
            for m in METRIQUES:   # moyenne des moyennes par réseau, comme resultats_v6_test.csv
                moy = statistics.mean(statistics.mean(r[m] for r in rs) for rs in res[n].values())
                ligne += [round(moy, 4), "" if n == "H1" else f"{pvals[(n, m)]:.2g}"]
            w.writerow(ligne)
            print(*ligne, sep=" | ")

"""
Prépare les expériences du banc : 16 traces de test variées, la trace (kbit/s par seconde) et le calendrier de
téléchargements que la v6 produit dans le simulateur (240 premières secondes).
Moitié « calibration » (indices pairs), moitié « validation » (indices impairs).
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import simulateur_v6 as V6  # noqa: E402
import simulateur_v81 as S  # noqa: E402
from simulateur_v2 import LADDER  # noqa: E402

DUR = 240
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "exp")
os.makedirs(OUT, exist_ok=True)

nets = S.nets81("test")
choix = []
for net, k in [("Voiture · 3G UMTS (T-Mobile)", 2), ("Voiture · 3G EVDO très faible (Verizon)", 2),
               ("Voiture · 4G LTE (AT&T)", 2), ("Voiture · 4G LTE (Verizon)", 2),
               ("Norvège (test)", 4), ("Synth · Coupures", 2), ("Norvège dégradée (test)", 2)]:
    trs = nets[net]
    step = max(1, len(trs) // k)
    for j in range(k):
        choix.append((net, j * step, trs[j * step]))

V6.SLOW_START = True
plan = []
for n, (net, idx, tr) in enumerate(choix):
    V6.LOG = []
    V6.simulate(V6.ElastiqueV6(LADDER, None, steady=True, replace=True), tr)
    cal = [[round(t0, 3), int(size * 1000 / 8)] for t0, size, dur, rep in V6.LOG if t0 < DUR]
    V6.LOG = None
    name = f"e{n:02d}"
    json.dump([float(v) for v in tr[:DUR + 60]], open(f"{OUT}/{name}_trace.json", "w"))
    json.dump(cal, open(f"{OUT}/{name}_cal.json", "w"))
    plan.append({"id": name, "reseau": net, "trace_index": idx, "role": "calibration" if n % 2 == 0 else "validation",
                 "n_requetes": len(cal)})
json.dump(plan, open(f"{OUT}/plan.json", "w"), ensure_ascii=False, indent=1)
for p in plan:
    print(p)

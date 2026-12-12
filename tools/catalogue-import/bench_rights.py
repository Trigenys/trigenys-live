"""Banc du moteur de droits sur des catalogues synthétiques (aucun appel réseau).

Usage : python bench_rights.py [5000 20000 50000]
Chaque chaîne a deux flux ; les statuts tournent sur les sept d'ADR-005.
"""
from __future__ import annotations

import datetime as dt
import json
import sys
import time
from pathlib import Path

import rights

ROOT = Path(__file__).resolve().parents[2]
SCHEMA = json.loads((ROOT / "catalogue" / "rights" / "registry.schema.json").read_text(encoding="utf-8"))
STATUSES = ["AUTHORIZED", "RESTRICTED", "PENDING", "UNKNOWN", "EXPIRED", "REVOKED", "DENIED"]
GRANT = {"rightsHolder": {"name": "Ayant droit synthétique"}, "proof": {"kind": "contract", "ref": "BENCH-0001"},
         "territories": ["CM"], "platforms": ["web"], "modes": ["live"], "monetization": ["free"],
         "validFrom": "2027-01-01", "validUntil": "2027-12-31", "lastVerifiedAt": "2027-01-01"}


def synth(n):
    providers = [{"id": f"p{i}", "name": f"P{i}", "streamHosts": [f"*.p{i}.example"]} for i in range(20)]
    entries, channels = [], []
    for i in range(n):
        cid, prov, status = f"ch-{i:06d}", f"p{i % 20}", STATUSES[i % 7]
        urls = [f"https://cdn.p{i % 20}.example/{i}/a.m3u8", f"https://cdn.p{i % 20}.example/{i}/b.m3u8"]
        channels.append({"id": cid, "name": cid, "mono": "CH", "color": "#123456", "country": "CM",
                         "languages": ["fr"], "genres": ["info"], "logo": None,
                         "streams": [{"url": u, "type": "hls"} for u in urls]})
        e = {"id": f"e-{i:06d}", "provider": prov, "channelId": cid, "status": status,
             "history": [{"date": "2027-01-01", "event": "requested"}]}
        if status in ("AUTHORIZED", "RESTRICTED", "REVOKED"):
            e.update(GRANT)
        if status == "RESTRICTED":
            e["restrictions"] = [{"kind": "mode", "exclude": ["replay"]}]
        if status == "REVOKED":
            e["revokedAt"] = "2027-03-01"
        if i % 3 == 0:  # autorisation partielle : un seul des deux flux
            e["streams"] = [rights.stream_id(urls[0])]
        entries.append(e)
    return {"schemaVersion": 1, "providers": providers, "entries": entries}, {"schemaVersion": 1, "channels": channels}


def main(sizes):
    t = rights.Target("CM", "web", "live", "free", dt.date(2027, 6, 15))
    print("| chaînes | validation registre | filtrage | publiées |")
    print("|---:|---:|---:|---:|")
    for n in sizes:
        data, cat = synth(n)
        t0 = time.perf_counter()
        reg = rights.Registry(data, SCHEMA)
        t1 = time.perf_counter()
        public, _ = rights.filter_catalogue(cat, reg, t)
        t2 = time.perf_counter()
        print(f"| {n} | {t1 - t0:.2f} s | {t2 - t1:.2f} s | {len(public['channels'])} |")


if __name__ == "__main__":
    main([int(a) for a in sys.argv[1:]] or [5000, 20000, 50000])

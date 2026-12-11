"""
Rejoue vecteurs_v6.json sur la classe Python de référence (ElastiqueV6) : vérifie que le fichier est
cohérent et sert de modèle d'implémentation aux cœurs Kotlin et TypeScript.
Décisions discrètes : égalité exacte. Valeurs continues : tolérance absolue 1e-9.
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import simulateur_v6 as V6  # noqa: E402

TOL = 1e-9


def close(a, b):
    return (a is None and b is None) or (a is not None and b is not None and abs(a - b) <= TOL)


def replay_session(s):
    errs = []
    st = V6.ElastiqueV6(s["ladder"], s["memory_in"], steady=True, replace=True, min_gain=s["min_gain"])
    if st.start_latency() != s["start_latency"]:
        errs.append("start_latency")
    for i, e in enumerate(s["events"]):
        k = e[0]
        if k == "observe":
            st.observe(e[1])
        elif k == "stall":
            st.on_stall(e[1])
        elif k == "outage":
            st.now = e[1]
            st.on_dead(e[2])
        elif k == "set_cur":
            st.cur = e[1]
        elif k == "segment":
            st.on_segment(e[1], e[2], e[3])
            if not close(st.target, e[4]):
                errs.append(f"#{i} segment cible {st.target} != {e[4]}")
        elif k == "choose":
            r = st.choose_bitrate(e[1], e[2], e[3])
            est = st.estimate()
            f = None if est is None else st.factor(e[2])
            if r != e[4] or not close(est, e[5]) or not close(f, e[6]):
                errs.append(f"#{i} choose {r},{est},{f} != {e[4:]}")
        elif k == "abandon":
            if st.should_abandon(e[1], e[2]) != e[3]:
                errs.append(f"#{i} abandon")
        elif k == "pick":
            segs = [{"start": a, "r": b} for a, b in e[3]]
            out = st.pick_replacement(e[1], e[2], segs, e[4])
            got = None if out is None else [out[0]["start"], out[1]]
            if got != e[5]:
                errs.append(f"#{i} pick {got} != {e[5]}")
        elif k == "rate_run":
            _, n, dt, buf, lat, every, outs = e
            j = 0
            for q in range(n):
                v = st.playback_rate(buf, lat, dt)
                if q % every == 0 or q == n - 1:
                    if not close(v, outs[j]):
                        errs.append(f"#{i} rate pas {q}: {v} != {outs[j]}")
                        break
                    j += 1
                buf -= v * dt
                lat += dt - v * dt
        else:
            errs.append(f"événement inconnu {k}")
    if st.memory_out() != json.loads(json.dumps(s["memory_out"])) and not mem_close(st.memory_out(), s["memory_out"]):
        errs.append("memory_out")
    return errs


def mem_close(a, b):
    if not close(a["target"], b["target"]) or len(a["gaps"]) != len(b["gaps"]):
        return False
    return all(close(x[0], y[0]) and close(x[1], y[1]) for x, y in zip(a["gaps"], b["gaps"]))


def main(path=None):
    path = path or os.path.join(HERE, "vecteurs_v6.json")
    with open(path, encoding="utf-8") as f:
        data = json.load(f)
    bad = 0
    for s in data["sessions"]:
        errs = replay_session(s)
        print(s["name"], "OK" if not errs else errs[:3])
        bad += bool(errs)
    return bad


if __name__ == "__main__":
    sys.exit(1 if main() else 0)

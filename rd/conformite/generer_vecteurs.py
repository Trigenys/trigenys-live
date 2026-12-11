"""
Vecteurs de conformité de l'algorithme v6 (ElastiqueV6, steady=True, replace=True).

Rejoue simulate() de simulateur_v6.py sur des traces et enregistre, à chaque appel de l'algorithme,
l'entrée et la sortie. Les cœurs Kotlin et TypeScript doivent retrouver ces sorties.

Sorties (dans ce dossier) :
  vecteurs_v6.json : séquences d'événements par session (décisions pas à pas).
  qoe_v6.json      : traces complètes et résultats attendus de simulate() (test de bout en bout).

Usage : python generer_vecteurs.py            (écrit les fichiers)
        python generer_vecteurs.py --check    (régénère en mémoire et compare, sans écrire)
"""
import functools
import json
import os
import platform
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
RD = os.path.dirname(HERE)
sys.path.insert(0, RD)

import modele_reseau as M          # noqa: E402
import simulateur_v2 as V2         # noqa: E402
import simulateur_v3 as V3         # noqa: E402
import simulateur_v4 as V4         # noqa: E402
import simulateur_v6 as V6         # noqa: E402

FORMAT = 1
VECTOR_DURATION = 90               # s simulées par session de vecteurs (le fichier reste lisible)
SEED_BASE = 2000                   # graines des traces synthétiques (jeu de test de la R&D)
DECIMALES_SYNTH = 6               # le RNG diffère au dernier ulp entre versions de Python : on arrondit les entrées


def synth(seed):
    """Trace synthétique « Coupures » arrondie à DECIMALES_SYNTH décimales avant simulation (entrées exactes, portables)."""
    return [round(x, DECIMALES_SYNTH) for x in V2.synth_trace("Coupures", seed)]

RATE_CHECK_EVERY = 10              # une sortie de vitesse sur 10 est enregistrée (les autres sont recalculées)
SPARSE_EVERY = 10                  # appels sans état et sans effet (pick vide, abandon refusé) : un sur 10 est conservé


class Recorder(V6.ElastiqueV6):
    """ElastiqueV6 qui note chaque appel (entrées, sortie). N'altère aucune décision.

    Les appels consécutifs à playback_rate sont regroupés en une « rampe » : entre deux autres événements,
    tampon et retard évoluent par récurrence (tampon -= v*dt ; retard += dt - v*dt), donc seules les entrées
    du premier appel et une sortie sur K sont conservées (le rejeu calcule toutes les autres).
    """
    log = None
    _inner = 0
    _nulls = 0
    _run = None

    @property
    def cur(self):
        return self._cur

    @cur.setter
    def cur(self, v):
        self._cur = v
        if self.log is not None and not self._inner:      # affectation faite par le moteur (abandon)
            self._rec("set_cur", v)

    def _flush(self):
        r, self._run = self._run, None
        if r:
            keep = [o for i, o in enumerate(r["outs"]) if i % RATE_CHECK_EVERY == 0 or i == len(r["outs"]) - 1]
            self.log.append(["rate_run", len(r["outs"]), r["dt"], r["buf0"], r["lat0"], RATE_CHECK_EVERY, keep])

    def finish(self):
        self._flush()

    def _rec(self, *e):
        if self.log is not None:
            self._flush()
            self.log.append(list(e))

    def observe(self, kbps):
        super().observe(kbps)
        self._rec("observe", kbps)

    def on_stall(self, t):
        super().on_stall(t)
        self._rec("stall", t)

    def on_dead(self, seconds, t=None):
        super().on_dead(seconds, t)
        self._rec("outage", self.now, seconds)

    def on_segment(self, t, buffer_s, latency):
        super().on_segment(t, buffer_s, latency)
        self._rec("segment", t, buffer_s, latency, self.target)

    def choose_bitrate(self, t, buffer_s, latency):
        self._inner += 1
        try:
            r = super().choose_bitrate(t, buffer_s, latency)
        finally:
            self._inner -= 1
        est = self.estimate()
        self._rec("choose", t, buffer_s, latency, r, est, None if est is None else self.factor(buffer_s))
        return r

    def playback_rate(self, buffer_s, latency, dt):
        out = super().playback_rate(buffer_s, latency, dt)
        if self.log is not None:
            r = self._run
            if r and r["dt"] == dt and abs(buffer_s - r["buf"]) < 1e-10 and abs(latency - r["lat"]) < 1e-10:
                r["outs"].append(out)
            else:
                self._flush()
                r = self._run = {"dt": dt, "buf0": buffer_s, "lat0": latency, "outs": [out]}
            r["buf"] = buffer_s - out * dt                 # entrées prévues du prochain appel
            r["lat"] = latency + dt - out * dt
        return out

    def should_abandon(self, buffer_s, remaining_s):
        out = super().should_abandon(buffer_s, remaining_s)
        if out:
            self._rec("abandon", buffer_s, remaining_s, out)
        else:                                              # sans état : un refus sur K est conservé
            self._nulls += 1
            if self._nulls % SPARSE_EVERY == 0:
                self._rec("abandon", buffer_s, remaining_s, out)
        return out

    def pick_replacement(self, t, play, segs, buffer_s):
        out = super().pick_replacement(t, play, segs, buffer_s)
        if out is None:
            self._nulls += 1
            if self._nulls % SPARSE_EVERY:
                return out
        self._rec("pick", t, play, [[g["start"], g["r"]] for g in segs], buffer_s,
                  None if out is None else [out[0]["start"], out[1]])
        return out


def sessions_spec():
    """(nom, trace, options Recorder, échelle, conditions réseau ou None). Les sessions d'un même nom se chaînent par la mémoire."""
    d = os.path.join(RD, "traces_cellulaires")
    files = [f for v in V2.real_traces().values() for f in v]
    norway = [V2.real_trace(f) for f in files[1::2]]            # moitié « test », comme V4.norway_split
    evdo = lambda off: V3.mahimahi_trace(os.path.join(d, V3.CELL["3G EVDO très faible (Verizon)"]), off)
    lte = lambda off: V3.mahimahi_trace(os.path.join(d, V3.CELL["4G LTE (AT&T)"]), off)
    afrique = dict(proto="tcp", cc="cubic", rtt=0.25, loss=0.02)  # banc « Afrique » : 250 ms, 2 % de pertes
    full, no_top = list(V2.LADDER), list(V2.LADDER[:4])             # no_top : plafond d'économie de données à 1100
    return [
        ("norvege", norway[0], {}, full, None),
        ("norvege", norway[1], {}, full, None),
        ("evdo", evdo(0), {}, full, None),
        ("evdo", evdo(60), {}, full, None),
        ("lte-eco", lte(0), {"min_gain": 2}, full, None),
        ("coupures-plafond", synth(SEED_BASE), {}, no_top, None),
        ("afrique", evdo(120), {}, full, afrique),
        ("afrique", synth(SEED_BASE + 1), {}, full, afrique),
    ]


def run_conditions(cond, fn):
    """Exécute fn() avec le modèle réseau demandé (None : modèle par défaut du simulateur v6), puis restaure."""
    saved = (V6.Conn, V6.RTT, M.LOSS, M.CC, M.RTT)
    try:
        if cond:
            M.LOSS, M.CC, M.RTT = cond["loss"], cond["cc"], cond["rtt"]
            V6.RTT = cond["rtt"]
            V6.Conn = functools.partial(M.Conn2, cond["proto"])
        return fn()
    finally:
        V6.Conn, V6.RTT, M.LOSS, M.CC, M.RTT = saved


def build_vectors():
    V6.SLOW_START = True
    old_dur, V6.DURATION = V6.DURATION, VECTOR_DURATION
    memories, sessions = {}, []
    try:
        for name, trace, opts, ladder, cond in sessions_spec():
            mem_in = memories.get(name)
            st = Recorder(ladder, mem_in, steady=True, replace=True, **opts)
            st.log = []
            start_latency = st.start_latency()
            res = run_conditions(cond, lambda: V6.simulate(st, trace))
            st.finish()
            mem_out = st.memory_out()
            memories[name] = mem_out
            sessions.append({
                "name": name, "ladder": ladder, "min_gain": st.min_gain, "network": cond,
                "memory_in": mem_in, "start_latency": start_latency,
                "events": st.log, "memory_out": mem_out, "result": {k: res[k] for k in ("qoe", "qoe_lat", "stalls", "replaced")},
            })
    finally:
        V6.DURATION = old_dur
    return sessions


def build_qoe():
    """3 traces complètes de 600 s, modèle réseau par défaut : résultats de simulate() à retrouver à 0,5 % près."""
    V6.SLOW_START = True
    d = os.path.join(RD, "traces_cellulaires")
    files = [f for v in V2.real_traces().values() for f in v]
    traces = [
        ("norvege", V2.real_trace(files[1])),
        ("evdo", V3.mahimahi_trace(os.path.join(d, V3.CELL["3G EVDO très faible (Verizon)"]), 0)),
        ("coupures", synth(SEED_BASE)),
    ]
    out = []
    for name, tr in traces:
        st = V6.ElastiqueV6(V2.LADDER, None, steady=True, replace=True)
        res = V6.simulate(st, tr)
        out.append({"name": name, "trace": tr, "expected": res})
    return {"engine": {"SEG": V2.SEG, "RTT": V2.RTT, "DT": V2.DT, "DURATION": V2.DURATION, "LIVE0": V2.LIVE0,
                       "IDLE_RESET": V6.IDLE_RESET, "CWND0": V6.CWND0, "REPLACE_MARGIN": V6.REPLACE_MARGIN,
                       "LAMBDA": V4.LAMBDA, "STALL_PENALTY": 4.3, "LADDER": V2.LADDER},
            "tolerance_relative": 0.005, "runs": out}


def header():
    def git(*a):
        try:
            return subprocess.check_output(["git", *a], cwd=RD, text=True).strip()
        except Exception:
            return "inconnu"
    return {"format": FORMAT, "commit": git("rev-parse", "HEAD"), "python": platform.python_version(),
            "generateur": "rd/conformite/generer_vecteurs.py", "algorithme": "ElastiqueV6(steady=True, replace=True)",
            "reglages_v4": list(V4.BEST_V4), "graine_synthetiques": SEED_BASE, "traces_synthetiques_arrondies_decimales": DECIMALES_SYNTH, "duree_vecteurs_s": VECTOR_DURATION,
            "tolerance_continue": 1e-9}


def dump(obj):
    return json.dumps(obj, separators=(",", ":"), ensure_ascii=False) + "\n"


def main():
    check = "--check" in sys.argv
    sessions = build_vectors()
    vect = {"header": header(), "sessions": sessions}
    qoe = {"header": header(), **build_qoe()}
    targets = {"vecteurs_v6.json": vect, "qoe_v6.json": qoe}
    ok = True
    for fn, obj in targets.items():
        path = os.path.join(HERE, fn)
        if check:
            with open(path, encoding="utf-8") as f:
                old = json.load(f)
            for k in ("commit", "python"):  # informatifs : version de l'interpréteur et commit ne comptent pas
                old["header"].pop(k, None)
            new = json.loads(dump(obj))
            for k in ("commit", "python"):
                new["header"].pop(k, None)
            same = old == new
            ok &= same
            print(fn, "identique" if same else "DIFFERENT")
        else:
            with open(path, "w", encoding="utf-8", newline="\n") as f:
                f.write(dump(obj))
            n = sum(len(s["events"]) for s in sessions) if fn.startswith("vect") else 0
            print(fn, os.path.getsize(path) // 1024, "ko", f"{n} événements" if n else "")
    if check:
        import rejouer_vecteurs
        ok &= rejouer_vecteurs.main() == 0
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()

"""
Modèle de réseau corrigé (« v2 du modèle »), calibré sur le banc d'émulation.

Ce que l'ancien modèle (simulateur_v6.Conn) ignorait, et que celui-ci ajoute :
  1. ETA    : rendement utile (en-têtes IP/TCP/TLS ou QUIC) : débit utile = ETA x débit du lien.
  2. RTO    : après une coupure, l'émetteur ne renvoie qu'à des instants espacés en doublant
              (RTO0, 2 RTO0, 4 RTO0 ... plafonné) ; les données ne repartent qu'au premier essai qui suit
              le retour du lien. TCP : retransmission sur délai (RFC 6298) ; QUIC : sonde (PTO, RFC 9002).
  3. TIMEOUT: comme ExoPlayer (DefaultHttpDataSource, 8 s), sans octet reçu pendant 8 s la requête est
              abandonnée et une nouvelle connexion est ouverte : poignée de main (HS_RTT allers-retours),
              puis le segment est redemandé en entier avec une fenêtre neuve.
  4. Démarrage lent après pause, comme avant.
Les paramètres par protocole sont dans PARAMS ; ils sont ajustés par calibrer() sur les expériences de calibration.
"""
from simulateur_v2 import RTT, DT

PARAMS = {
    "ancien": dict(eta=1.0, rto0=None, timeout=None, hs_rtt=0, cwnd_idle=0.3),
    # calibrés sur le banc (expériences « calibration ») ; l'attente de retransmission (rto0) dégradait
    # l'ajustement quel que soit son réglage : retirée. cwnd_idle = 1 s (délai de retransmission initial, RFC 6298).
    "tcp": dict(eta=0.98, rto0=None, timeout=8.0, hs_rtt=2, cwnd_idle=1.0),
    "quic": dict(eta=0.92, rto0=None, timeout=8.0, hs_rtt=1, cwnd_idle=1.0),   # QUIC = aioquic (Python), pas Cronet
}
# 5. PERTES ALÉATOIRES (ajout après le banc « Afrique ») : un contrôle de congestion qui réagit aux pertes
#    (CUBIC, Reno ; TCP comme QUIC) plafonne vers 1,22 x MSS / (RTT x racine(p)) (Mathis et al., 1997) ;
#    BBR, qui mesure le débit, ne perd que la part p des paquets. Constante théorique, NON ajustée.
LOSS = 0.0
CC = "cubic"
MSS_KBIT = 1460 * 8 / 1000
CWND0 = 10 * 1460 * 8 / 1000
RTO_MAX = 60.0


class Conn2:
    """Remplace simulateur_v6.Conn. Interface : start(t), rate(bw) ; attributs reconnect et hs_wait."""

    def __init__(self, proto="tcp", **over):
        p = dict(PARAMS[proto]); p.update(over)
        self.p = p
        self.cwnd = CWND0
        self.last_active = -1e9
        self.t = 0.0
        self.out_since = None        # début de la coupure en cours (pendant un téléchargement)
        self.next_try = None         # prochain essai de retransmission
        self.backoff = None
        self.silent = 0.0            # secondes sans octet reçu (pour le délai d'expiration)
        self.reconnect = False
        self.hs_wait = p["hs_rtt"] * RTT

    def start(self, t):
        self.t = t
        if t - self.last_active > self.p["cwnd_idle"]:
            self.cwnd = CWND0
        self.out_since = self.next_try = self.backoff = None
        self.silent = 0.0

    def rate(self, bw):
        """Débit utile (kbit/s) pendant ce pas DT, compte tenu des retransmissions et de la fenêtre."""
        p = self.p
        self.t += DT
        up = bw >= 50
        if p["rto0"] is not None:
            if not up:
                if self.out_since is None:
                    self.out_since = self.t
                    self.backoff = p["rto0"]
                    self.next_try = self.t + self.backoff
                while self.next_try is not None and self.t >= self.next_try:   # essais pendant la coupure : perdus
                    self.backoff = min(2 * self.backoff, RTO_MAX)
                    self.next_try += self.backoff
            elif self.out_since is not None:
                if self.t < self.next_try:        # le lien est revenu, mais on attend le prochain essai
                    up = False
                else:
                    self.out_since = self.next_try = self.backoff = None
                    self.cwnd = CWND0             # après un délai expiré, la fenêtre repart de 1 à 10 paquets
        if not up:
            self.silent += DT
            if p["timeout"] is not None and self.silent >= p["timeout"]:
                self.reconnect = True
                self.silent = 0.0
                self.cwnd = CWND0
                self.out_since = self.next_try = self.backoff = None
            return 0.0
        self.silent = 0.0
        if LOSS > 0:
            bw = bw * (1 - LOSS) if CC == "bbr" else min(bw, 1.22 * MSS_KBIT / (RTT * LOSS ** 0.5))
        r = min(bw, self.cwnd / RTT)
        if self.cwnd / RTT < bw:
            self.cwnd *= 2 ** (DT / RTT)
        else:
            self.cwnd = min(self.cwnd, 2 * bw * RTT + CWND0)
        return p["eta"] * r


def rejouer(trace, requetes, proto="tcp", **over):
    """Durées prédites pour une suite de requêtes [(départ_s, octets)] faites l'une après l'autre
    sur une même connexion (comme le client du banc). Renvoie [(départ_effectif, fin)]."""
    c = Conn2(proto, **over)
    out = []
    t = 0.0
    for ts, nbytes in requetes:
        t = max(t, ts)
        start = t
        c.start(t)
        size = nbytes * 8 / 1000.0
        left, wait = size, RTT
        while left > 0 and t < start + 300:
            if wait > 0:
                wait -= DT
            else:
                s = int(t)
                bw = trace[s] if s < len(trace) else trace[-1]
                left -= c.rate(bw) * DT
                if c.reconnect:
                    c.reconnect = False
                    left, wait = size, c.hs_wait + RTT
            c.last_active = t
            t += DT
            c.t = t
        out.append((start, t))
    return out


def predire(trace, mesures, proto="tcp", **over):
    """Pour chaque requête mesurée sur le banc (départ réel, fin réelle, octets), prédit sa durée en partant
    du MÊME départ réel et du même temps de pause avant elle : les erreurs ne se cumulent pas d'une requête à l'autre."""
    c = Conn2(proto, **over)
    preds = []
    prev_end = -1e9
    for start, end, nbytes in mesures:
        c.last_active = prev_end
        c.start(start)
        t = start
        size = nbytes * 8 / 1000.0
        left, wait = size, RTT
        while left > 0 and t < start + 300:
            if wait > 0:
                wait -= DT
            else:
                s = int(t)
                bw = trace[s] if s < len(trace) else trace[-1]
                left -= c.rate(bw) * DT
                if c.reconnect:
                    c.reconnect = False
                    left, wait = size, c.hs_wait + RTT
            t += DT
            c.t = t
        preds.append(t - start)
        prev_end = end
    return preds


def eval_modele(args):
    """(modèle 'ancien'|'tcp'|'quic', version 'v4'|'v6') -> ((modèle, version), {réseau: [lignes]}) sur les traces de test."""
    import functools
    import simulateur_v6 as V6
    from simulateur_v2 import LADDER
    model, version = args
    V6.SLOW_START = True
    if model != "ancien":
        V6.Conn = functools.partial(Conn2, model)
    opts = {} if version == "v4" else dict(steady=True, replace=True)
    out = {}
    for net, trs in V6.nets("test").items():
        rows, mem = [], None
        for tr in trs:
            st = V6.ElastiqueV6(LADDER, mem, **opts)
            rows.append(V6.simulate(st, tr))
            mem = st.memory_out()
        out[net] = rows
    return (model, version), out


def eval_conditions(args):
    """(nom, proto, cc, rtt, perte) -> (nom, {réseau: [lignes]}) : la v6 en boucle fermée sur les traces de test,
    avec le modèle de réseau corrigé dans les conditions données."""
    import functools
    import simulateur_v6 as V6
    from simulateur_v2 import LADDER
    global LOSS, CC, RTT
    name, proto, cc, rtt, loss = args
    LOSS, CC, RTT = loss, cc, rtt
    V6.RTT = rtt
    V6.SLOW_START = True
    V6.Conn = functools.partial(Conn2, proto)
    out = {}
    for net, trs in V6.nets("test").items():
        rows, mem = [], None
        for tr in trs:
            st = V6.ElastiqueV6(LADDER, mem, steady=True, replace=True)
            rows.append(V6.simulate(st, tr))
            mem = st.memory_out()
        out[net] = rows
    return name, out

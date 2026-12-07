"""
Émulateur de lien cellulaire (à la mahimahi), en Python, pour le banc Trigenys Live.

Topologie (une instance = un identifiant i) :
    espace réseau srv{i} [10.9.0.1]  --veth--  (racine: s{i})  ==PONT==  (racine: c{i})  --veth--  cli{i} [10.9.0.2]

Le pont (ce programme) lit les trames brutes (AF_PACKET) :
  - descendant (serveur -> client) : file d'attente limitée (perte si pleine), débit de la trace seconde
    par seconde (kbit/s), puis délai fixe à sens unique ;
  - montant (client -> serveur) : délai fixe seulement.
Le vrai TCP de Linux et une vraie pile QUIC tournent de part et d'autre, sans rien savoir du pont.

Usage :  python3 netemu.py setup I | teardown I | run I TRACE.json DELAY_MS QUEUE_PKTS
"""
import json
import os
import random
import select
import socket
import subprocess
import sys
import time
from collections import deque

ETH_P_ALL = 3
PACKET_OUTGOING = 4


def sh(cmd):
    subprocess.run(cmd, shell=True, check=True)


def setup(i):
    for ns, peer, addr in (("srv", "s", "10.9.0.1"), ("cli", "c", "10.9.0.2")):
        n, r = f"{ns}{i}", f"{peer}{i}"
        sh(f"ip netns add {n}")
        sh(f"ip link add v{n} type veth peer name {r}")
        sh(f"ip link set v{n} netns {n}")
        sh(f"ip -n {n} addr add {addr}/24 dev v{n}")
        sh(f"ip -n {n} link set v{n} up && ip -n {n} link set lo up")
        sh(f"ip link set {r} up && ip link set {r} promisc on")
        for dev, pre in ((f"v{n}", f"ip netns exec {n} "), (r, "")):
            sh(f"{pre}ethtool -K {dev} tso off gso off gro off tx off rx off >/dev/null 2>&1 || true")
        sh(f"ip netns exec {n} sysctl -qw net.ipv4.tcp_congestion_control=cubic >/dev/null 2>&1 || true")
        sh(f"ip netns exec {n} sysctl -qw net.ipv4.tcp_slow_start_after_idle=1")


def teardown(i):
    for n in (f"srv{i}", f"cli{i}"):
        subprocess.run(f"ip netns del {n}", shell=True, stderr=subprocess.DEVNULL)
    for r in (f"s{i}", f"c{i}"):
        subprocess.run(f"ip link del {r}", shell=True, stderr=subprocess.DEVNULL)


def run(i, trace_file, delay_ms, queue_pkts, loss=0.0):
    loss = float(loss)
    rng = random.Random(int(i) * 7919)
    trace = json.load(open(trace_file))          # kbit/s par seconde
    delay = delay_ms / 1000.0
    s_dev, c_dev = f"s{i}", f"c{i}"
    ss = socket.socket(socket.AF_PACKET, socket.SOCK_RAW, socket.htons(ETH_P_ALL)); ss.bind((s_dev, 0))
    cs = socket.socket(socket.AF_PACKET, socket.SOCK_RAW, socket.htons(ETH_P_ALL)); cs.bind((c_dev, 0))
    for s in (ss, cs):
        s.setblocking(False)
        s.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 4 << 20)
    t0 = time.monotonic()
    open(f"/tmp/emu_t0_{i}", "w").write(repr(t0))
    down_q = deque()          # trames en attente du lien descendant
    down_fly = deque()        # (instant de sortie, trame) après sérialisation
    up_fly = deque()
    credit = 0.0              # octets disponibles sur le lien descendant
    last = t0
    stats = {"down_bytes": 0, "drops": 0, "pkts": 0}
    stop_at = t0 + len(trace) + 5
    while True:
        now = time.monotonic()
        if now > stop_at or os.path.exists(f"/tmp/emu_stop_{i}"):
            break
        sec = int(now - t0)
        rate = trace[sec] if sec < len(trace) else trace[-1]          # kbit/s
        credit = min(credit + rate * 125.0 * (now - last), 3000.0)    # au plus 2 trames d'avance
        last = now
        while down_q and credit >= len(down_q[0]):
            f = down_q.popleft(); credit -= len(f)
            down_fly.append((now + delay, f))
        if not down_q:
            credit = min(credit, 1514.0)
        while down_fly and down_fly[0][0] <= now:
            cs.send(down_fly.popleft()[1]); stats["down_bytes"] += 1
        while up_fly and up_fly[0][0] <= now:
            ss.send(up_fly.popleft()[1])
        nxt = [0.001]
        if down_fly: nxt.append(down_fly[0][0] - now)
        if up_fly: nxt.append(up_fly[0][0] - now)
        r, _, _ = select.select([ss, cs], [], [], max(0.0, min(nxt)))
        for s in r:
            while True:
                try:
                    data, addr = s.recvfrom(65535)
                except BlockingIOError:
                    break
                if addr[2] == PACKET_OUTGOING:
                    continue
                if loss and rng.random() < loss:           # perte aléatoire (radio), dans les deux sens
                    stats["drops"] += 1
                    continue
                if s is ss:
                    if len(down_q) >= queue_pkts:
                        stats["drops"] += 1
                    else:
                        down_q.append(data); stats["pkts"] += 1
                else:
                    up_fly.append((time.monotonic() + delay, data))
    json.dump(stats, open(f"/tmp/emu_stats_{i}.json", "w"))


if __name__ == "__main__":
    cmd, i = sys.argv[1], sys.argv[2]
    if cmd == "setup":
        setup(i)
    elif cmd == "teardown":
        teardown(i)
    elif cmd == "run":
        run(i, sys.argv[3], float(sys.argv[4]), int(sys.argv[5]), *(sys.argv[6:7]))

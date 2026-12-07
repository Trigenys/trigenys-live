"""
Client du banc : rejoue un calendrier de téléchargements (instant de départ, taille) et mesure la durée réelle.
Comportement calqué sur ExoPlayer (DefaultHttpDataSource) : délai d'expiration de lecture de 8 s ; à
l'expiration, nouvelle connexion (nouvelle poignée de main) et le segment est redemandé en entier.
Usage : python3 client.py tcp|quic CALENDRIER.json T0_FILE SORTIE.json
Calendrier : [[t_depart_s, octets], ...] (t relatif au démarrage du lien émulé).
"""
import asyncio
import json
import os
import ssl
import sys
import time

HOST, PORT = "10.9.0.1", 4433
READ_TIMEOUT = 8.0
HERE = os.path.dirname(os.path.abspath(__file__))


class TcpConn:
    async def open(self):
        ctx = ssl.create_default_context(cafile=os.path.join(HERE, "cert.pem"))
        ctx.check_hostname = False
        self.r, self.w = await asyncio.wait_for(
            asyncio.open_connection(HOST, PORT, ssl=ctx), READ_TIMEOUT)

    async def get(self, n):
        self.w.write(f"GET /bytes/{n} HTTP/1.1\r\nHost: t\r\n\r\n".encode())
        await self.w.drain()
        while True:
            line = await asyncio.wait_for(self.r.readline(), READ_TIMEOUT)
            if line in (b"\r\n", b""):
                break
        got = 0
        while got < n:
            d = await asyncio.wait_for(self.r.read(min(65536, n - got)), READ_TIMEOUT)
            if not d:
                raise ConnectionError("fermée")
            got += len(d)

    def close(self):
        try:
            self.w.close()
        except Exception:
            pass


class QuicConn:
    async def open(self):
        from aioquic.asyncio import connect
        from aioquic.asyncio.protocol import QuicConnectionProtocol
        from aioquic.h3.connection import H3_ALPN, H3Connection
        from aioquic.h3.events import DataReceived, HeadersReceived
        from aioquic.quic.configuration import QuicConfiguration

        class P(QuicConnectionProtocol):
            def __init__(s, *a, **k):
                super().__init__(*a, **k)
                s.h3 = H3Connection(s._quic)
                s.waiters = {}

            def quic_event_received(s, event):
                for ev in s.h3.handle_event(event):
                    if isinstance(ev, (DataReceived, HeadersReceived)) and ev.stream_id in s.waiters:
                        q = s.waiters[ev.stream_id]
                        n = len(ev.data) if isinstance(ev, DataReceived) else 0
                        q.put_nowait((n, ev.stream_ended))

        cfg = QuicConfiguration(is_client=True, alpn_protocols=H3_ALPN, idle_timeout=60.0,
                                congestion_control_algorithm="cubic")
        cfg.load_verify_locations(os.path.join(HERE, "cert.pem"))
        cfg.server_name = "trigenys.test"
        # aioquic ouvre une socket IPv6 par défaut ; le noyau du banc n'a que l'IPv4
        import socket
        from aioquic.quic.connection import QuicConnection
        loop = asyncio.get_running_loop()
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sock.bind(("0.0.0.0", 0))
        transport, proto = await loop.create_datagram_endpoint(
            lambda: P(QuicConnection(configuration=cfg)), sock=sock)
        self.transport, self.p = transport, proto
        proto.connect((HOST, PORT))
        await asyncio.wait_for(proto.wait_connected(), READ_TIMEOUT)

    async def get(self, n):
        p = self.p
        sid = p._quic.get_next_available_stream_id()
        q = asyncio.Queue()
        p.waiters[sid] = q
        p.h3.send_headers(sid, [(b":method", b"GET"), (b":scheme", b"https"), (b":authority", b"t"),
                                (b":path", f"/bytes/{n}".encode())], end_stream=True)
        p.transmit()
        got = 0
        while True:
            k, ended = await asyncio.wait_for(q.get(), READ_TIMEOUT)
            got += k
            if ended:
                break
        del p.waiters[sid]

    def close(self):
        try:
            self.p.close()
            self.transport.close()
        except Exception:
            pass


async def main(proto, cal_file, t0_file, out_file):
    cal = json.load(open(cal_file))
    while not os.path.exists(t0_file):
        await asyncio.sleep(0.01)
    t0 = float(open(t0_file).read())
    mk = TcpConn if proto == "tcp" else QuicConn
    conn, out = None, []
    for ts, nbytes in cal:
        now = time.monotonic() - t0
        if ts > now:
            await asyncio.sleep(ts - now)
        start = time.monotonic() - t0
        reconnects = 0
        while True:
            try:
                if conn is None:
                    conn = mk()
                    await conn.open()
                await conn.get(nbytes)
                break
            except Exception:
                reconnects += 1
                if conn is not None:
                    conn.close()
                conn = None
                if time.monotonic() - t0 > ts + 120:
                    break
        out.append([ts, start, time.monotonic() - t0, nbytes, reconnects])
    json.dump(out, open(out_file, "w"))
    if conn:
        conn.close()


if __name__ == "__main__":
    asyncio.run(main(*sys.argv[1:5]))

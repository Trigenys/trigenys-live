"""
Serveurs du banc : GET /bytes/N renvoie N octets.
  tcp  : HTTPS (TLS 1.3) en HTTP/1.1 persistant sur TCP, contrôle de congestion CUBIC
  quic : HTTP/3 sur QUIC (aioquic), contrôle de congestion CUBIC
Usage : python3 serveurs.py tcp|quic
"""
import asyncio
import os
import socket
import ssl
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
CERT, KEY = os.path.join(HERE, "cert.pem"), os.path.join(HERE, "key.pem")
HOST, PORT = "10.9.0.1", 4433
CHUNK = b"x" * 65536


async def tcp_handle(reader, writer):
    sock = writer.get_extra_info("socket")
    try:
        sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_CONGESTION, os.environ.get("TCP_CC", "cubic").encode())
    except OSError:
        pass
    try:
        while True:
            line = await reader.readline()
            if not line:
                break
            path = line.split()[1].decode()
            while (await reader.readline()) not in (b"\r\n", b""):
                pass
            n = int(path.rsplit("/", 1)[1])
            writer.write(f"HTTP/1.1 200 OK\r\nContent-Length: {n}\r\n\r\n".encode())
            while n > 0:
                k = min(n, len(CHUNK))
                writer.write(CHUNK[:k]); n -= k
                await writer.drain()
    except (ConnectionError, IndexError, ValueError, ssl.SSLError):
        pass
    finally:
        writer.close()


async def run_tcp():
    ctx = ssl.create_default_context(ssl.Purpose.CLIENT_AUTH)
    ctx.load_cert_chain(CERT, KEY)
    srv = await asyncio.start_server(tcp_handle, HOST, PORT, ssl=ctx)
    async with srv:
        await srv.serve_forever()


def run_quic():
    from aioquic.asyncio import serve
    from aioquic.asyncio.protocol import QuicConnectionProtocol
    from aioquic.h3.connection import H3_ALPN, H3Connection
    from aioquic.h3.events import HeadersReceived
    from aioquic.quic.configuration import QuicConfiguration

    class H3Server(QuicConnectionProtocol):
        def __init__(self, *a, **k):
            super().__init__(*a, **k)
            self.h3 = H3Connection(self._quic)

        def quic_event_received(self, event):
            for ev in self.h3.handle_event(event):
                if isinstance(ev, HeadersReceived):
                    path = dict(ev.headers)[b":path"].decode()
                    n = int(path.rsplit("/", 1)[1])
                    self.h3.send_headers(ev.stream_id, [(b":status", b"200"), (b"content-length", str(n).encode())])
                    self.h3.send_data(ev.stream_id, b"x" * n, end_stream=True)
                    self.transmit()

    cfg = QuicConfiguration(is_client=False, alpn_protocols=H3_ALPN, max_datagram_frame_size=None,
                            congestion_control_algorithm="cubic", idle_timeout=60.0)
    cfg.load_cert_chain(CERT, KEY)

    async def main():
        await serve(HOST, PORT, configuration=cfg, create_protocol=H3Server)
        await asyncio.Future()
    asyncio.run(main())


if __name__ == "__main__":
    if sys.argv[1] == "tcp":
        asyncio.run(run_tcp())
    else:
        run_quic()

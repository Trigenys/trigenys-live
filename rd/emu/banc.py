"""
Lance une expérience du banc : un lien émulé (trace), un serveur (tcp|quic), le client qui rejoue un calendrier.
Usage : python3 banc.py I PROTO TRACE.json CALENDRIER.json SORTIE.json [DELAI_MS=75] [FILE_PKTS=150]
"""
import os
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))


def main(i, proto, trace, cal, out, delay="75", queue="150", loss="0"):
    py = sys.executable
    subprocess.run([py, f"{HERE}/netemu.py", "teardown", i])
    subprocess.run([py, f"{HERE}/netemu.py", "setup", i], check=True)
    for f in (f"/tmp/emu_t0_{i}", f"/tmp/emu_stop_{i}"):
        if os.path.exists(f):
            os.remove(f)
    real = "tcp" if proto == "tcpbbr" else proto
    env = dict(os.environ, TCP_CC="bbr" if proto == "tcpbbr" else "cubic")
    srv = subprocess.Popen(["ip", "netns", "exec", f"srv{i}", py, f"{HERE}/serveurs.py", real], env=env,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1.5)
    cli = subprocess.Popen(["ip", "netns", "exec", f"cli{i}", py, f"{HERE}/client.py", real, cal, f"/tmp/emu_t0_{i}", out])
    emu = subprocess.Popen([py, f"{HERE}/netemu.py", "run", i, trace, delay, queue, loss])
    cli.wait()
    open(f"/tmp/emu_stop_{i}", "w").close()
    emu.wait()
    srv.kill()
    subprocess.run([py, f"{HERE}/netemu.py", "teardown", i])


if __name__ == "__main__":
    main(*sys.argv[1:])

// Port du moteur `simulate()` de rd/simulateur_v6.py (connexion TCP simplifiée à démarrage lent, tampon par
// segment, abandon, remplacement). Sert uniquement à rejouer des traces complètes contre le cœur : pas du code
// de production.
import { ElastiqueV6, SEG, type Segment } from "./coeur.ts";

export interface Moteur {
  SEG: number; RTT: number; DT: number; DURATION: number; LIVE0: number;
  IDLE_RESET: number; CWND0: number; LAMBDA: number; STALL_PENALTY: number; LADDER: number[];
}

export interface Resultat {
  qoe_lat: number; qoe: number; stall_pct: number; stalls: number;
  bitrate: number; switches: number; latency: number; waste_pct: number; replaced: number;
}

interface Dl { r: number; left: number; size: number; wait: number; t0: number; half: number | null; rep: Segment | null; dead: number }
type SegPlus = Segment & { lat: number };

const moyenne = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

export function simuler(m: Moteur, st: ElastiqueV6, trace: number[]): Resultat {
  const { RTT, DT, DURATION, LIVE0, IDLE_RESET, CWND0 } = m;
  const ladder = m.LADDER;
  let t = 0, live = LIVE0;
  let segIdx = Math.floor((live - st.startLatency()) / SEG);
  let play = segIdx * SEG;
  let downloadedEnd = play;
  let playing = false, stalled = false;
  let dl: Dl | null = null;
  let cwnd = CWND0, lastActive = -1e9;
  const connStart = (now: number) => { if (now - lastActive > IDLE_RESET) cwnd = CWND0; };
  const connRate = (bw: number) => {
    const r = Math.min(bw, cwnd / RTT);
    if (cwnd / RTT < bw) cwnd *= 2 ** (DT / RTT);
    else cwnd = Math.min(cwnd, 2 * bw * RTT + CWND0);
    return r;
  };
  let stallTime = 0, stalls = 0, wasted = 0, total = 0, replaced = 0;
  const segs: SegPlus[] = [];
  const lat: number[] = [];
  const nouveau = (r: number, rep: Segment | null): Dl => ({ r, left: r * SEG, size: r * SEG, wait: RTT, t0: t, half: null, rep, dead: 0 });

  while (t < DURATION) {
    const bw = trace[Math.trunc(t)];
    const latency = live - play;
    let buffer = downloadedEnd - play;
    if (dl === null) {
      if (live >= (segIdx + 1) * SEG) {
        dl = nouveau(st.chooseBitrate(t, buffer, latency), null);
        connStart(t);
      } else if (playing && !stalled && Math.trunc(t / DT) % 5 === 0) {
        const pick = st.pickReplacement(t, play, segs.filter((g) => g.start >= play), buffer);
        if (pick) {
          dl = nouveau(pick.rate, pick.seg);
          connStart(t);
        }
      }
    } else {
      if (dl.wait > 0) {
        dl.wait -= DT;
      } else {
        const got = connRate(bw);
        dl.left -= got * DT;
        total += got * DT;
        if (dl.half === null && dl.left <= dl.size / 2) dl.half = t;
        if (bw < 50) dl.dead += DT;
        else if (dl.dead > 0) { st.onOutage(t, dl.dead); dl.dead = 0; }
      }
      lastActive = t;
      const el = t - dl.t0;
      const low = ladder[0];
      if (dl.rep !== null) {
        if (dl.rep.start - play < SEG) { wasted += dl.size - dl.left; dl = null; }
      } else if (dl.r > low && dl.left > 0 && playing && el > 1.0) {
        const speed = (dl.size - dl.left) / Math.max(el, 1e-6);
        if (st.shouldAbandon(buffer, dl.left / Math.max(speed, 1e-6))) {
          st.onAbandon(speed);
          wasted += dl.size - dl.left;
          dl = nouveau(low, null);
          connStart(t);
        }
      }
      if (dl !== null && dl.left <= 0) {
        const dur = Math.max(t - dl.t0, 1e-3);
        if (dl.half !== null && t - dl.half > 0.05) st.observe(dl.size / 2 / (t - dl.half));
        else st.observe(dl.size / dur);
        if (dl.rep !== null) {
          if (dl.rep.start >= play) { wasted += dl.rep.r * SEG; dl.rep.r = dl.r; replaced++; }
          else wasted += dl.size;
        } else {
          segs.push({ start: downloadedEnd, r: dl.r, lat: latency });
          downloadedEnd += SEG;
          segIdx++;
          st.onSegmentAppended(t, downloadedEnd - play, latency);
        }
        dl = null;
      }
    }
    buffer = downloadedEnd - play;
    if (!playing && buffer >= SEG) playing = true;
    if (playing) {
      if (stalled) {
        stallTime += DT;
        if (buffer >= Math.min(SEG, 2.0)) stalled = false;
      } else {
        const rate = st.playbackRate(buffer, latency, DT);
        if (rate * DT >= buffer) { play = downloadedEnd; stalled = true; stalls++; st.onStall(t); }
        else play += rate * DT;
      }
      lat.push(live - play);
    }
    t += DT;
    live += DT;
  }
  let played = segs.filter((g) => g.start < play);
  if (played.length === 0) played = segs.slice(0, 1);
  const rs = played.map((g) => g.r);
  let qoe = rs.reduce((a, r) => a + r / 1000, 0);
  for (let i = 1; i < rs.length; i++) qoe -= Math.abs(rs[i] - rs[i - 1]) / 1000;
  qoe -= m.STALL_PENALTY * stallTime;
  const n = Math.max(1, rs.length);
  const latPen = played.reduce((a, g) => a + m.LAMBDA * g.lat, 0);
  let switches = 0;
  for (let i = 1; i < rs.length; i++) if (rs[i] !== rs[i - 1]) switches++;
  return {
    qoe_lat: (qoe - latPen) / n, qoe: qoe / n, stall_pct: (100 * stallTime) / DURATION, stalls,
    bitrate: moyenne(rs), switches, latency: moyenne(lat), waste_pct: (100 * wasted) / Math.max(total, 1), replaced,
  };
}

// Démo réseau : une courbe de débit simulée pilote deux télés, une lecture classique qui se fige et Prisme qui baisse de palier.
import { NET, levelOf } from "../data/site";
import { loadVideo } from "./media";

const duel = document.querySelector<HTMLElement>(".duel");
const scrub = document.querySelector<HTMLElement>(".net .scrub");
if (duel && scrub) {
  const bw: number[] = JSON.parse(duel.dataset.bw!);
  const [cSet, pSet] = duel.querySelectorAll<HTMLElement>(".set");
  const cCv = cSet.querySelector("canvas")!, pCv = pSet.querySelector("canvas")!;
  const cCtx = cCv.getContext("2d")!, pCtx = pCv.getContext("2d")!;
  const cState = cSet.querySelector(".state em")!;
  const qBadge = pSet.querySelector(".q")!;
  const range = scrub.querySelector<HTMLInputElement>("input")!;
  const head = scrub.querySelector<SVGGElement>(".head")!;
  const dot = head.querySelector("circle")!;

  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  const clipOk = !reduce && !conn?.saveData && !/^(slow-2g|2g|3g)$/.test(conn?.effectiveType ?? "");

  const img = new Image();
  img.src = "/genres/genre_sport-800.webp";
  let video: HTMLVideoElement | null = null;

  const at = (x: number) => {
    const f = Math.max(0, Math.min(800, x)) / 20, i = Math.min(bw.length - 2, Math.floor(f));
    return bw[i] + (bw[i + 1] - bw[i]) * (f - i);
  };
  // recadrage « cover » d'une source 4:3 dans un écran 16:9
  const draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    const src: CanvasImageSource = video && video.readyState >= 2 ? video : img;
    const sw = video && src === video ? video.videoWidth : img.naturalWidth;
    const sh = video && src === video ? video.videoHeight : img.naturalHeight;
    if (!sw || !sh) return;
    const k = Math.max(w / sw, h / sh), cw = w / k, ch = h / k;
    ctx.drawImage(src, (sw - cw) / 2, (sh - ch) / 2, cw, ch, 0, 0, w, h);
  };

  let x = reduce ? 330 : 0, hold = 0, lag = 0, last = 0, level = -1, stalled = false, on = false, running = false;
  const SPEED = 800 / 16; // une traversée de la courbe en 16 s

  const setLevel = (k: number) => {
    level = k;
    const l = NET.levels[k];
    pCv.width = l.w;
    pCv.height = Math.round((l.w * 9) / 16);
    qBadge.textContent = l.label;
    pSet.classList.toggle("low", k > 0);
  };

  function frame(now: number) {
    if (!on) { running = false; return; }
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    if (!reduce && now > hold) {
      x += SPEED * dt;
      if (x > 800) { x = 0; lag = 0; }
      range.value = String(Math.round(x));
    }
    const v = at(x);
    head.setAttribute("transform", `translate(${x.toFixed(1)} 0)`);
    dot.setAttribute("cy", (150 - v * 120).toFixed(1));

    const s = v < NET.stall;
    if (s) lag += dt;
    if (s !== stalled) { stalled = s; cSet.classList.toggle("stalled", s); }
    cState.textContent = s ? "Figé" : lag > 0.5 ? `${Math.round(lag)} s de retard` : "En direct";
    cSet.classList.toggle("late", !s && lag > 0.5);
    if (!s) draw(cCtx, cCv.width, cCv.height);

    const k = levelOf(v);
    if (k !== level) setLevel(k);
    draw(pCtx, pCv.width, pCv.height);
    requestAnimationFrame(frame);
  }

  range.addEventListener("input", () => {
    const nx = +range.value;
    if (nx < x - 200) lag = 0; // retour au début : la lecture classique repart du direct
    x = nx;
    hold = performance.now() + 2500;
  });

  new IntersectionObserver(([e]) => {
    on = e.isIntersecting;
    if (on && clipOk && !video) {
      video = document.createElement("video");
      Object.assign(video, { muted: true, loop: true, playsInline: true });
      const v = video;
      loadVideo(v, "/genres/genre_sport.mp4").then(() => { if (on) v.play().catch(() => {}); });
    }
    if (video) on ? video.play().catch(() => {}) : video.pause();
    if (on && !running) { running = true; last = performance.now(); requestAnimationFrame(frame); }
  }, { rootMargin: "120px 0px" }).observe(duel);
  img.onload = () => { if (!on) { draw(cCtx, cCv.width, cCv.height); setLevel(levelOf(at(x))); draw(pCtx, pCv.width, pCv.height); } };
}

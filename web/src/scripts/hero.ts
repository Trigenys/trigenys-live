// Ruban de programmes + cadran. Un seul état : `pos` (position flottante) qui suit `target`.
// Le ruban est circulaire : après le dernier genre vient le premier, sans rembobinage.
import { loadVideo } from "./media";
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const stage = document.getElementById("ribbon") as HTMLElement | null;
if (stage) init(stage);

function init(stage: HTMLElement) {
  const track = stage.querySelector<HTMLElement>(".track")!;
  const panels = [...track.querySelectorAll<HTMLElement>(".panel")];
  const N = panels.length;
  const names = panels.map((p) => p.dataset.name ?? "");
  const dial = document.getElementById("dial") as unknown as SVGSVGElement;
  const dialRot = document.getElementById("dial-rot")!;
  const labels = [...dialRot.querySelectorAll<SVGTextElement>(".dl")];
  const counter = document.getElementById("counter")!;
  const live = document.getElementById("live")!;
  const canvas = stage.querySelector<HTMLCanvasElement>(".noise")!;
  const ctx = canvas.getContext("2d")!;
  const tv = canvas.parentElement!;
  const PIX = 9; // taille d'un pixel de neige à l'écran : on doit le voir
  let img = ctx.createImageData(1, 1);
  let noiseAt = 0;

  const STEP = 9; // degrés par genre, identique au dessin du cadran
  const GAP = 6;
  let W = 0, H = 0, wide = 300, narrow = 70;
  let pos = reduce ? 0 : N - 1;
  let target = 0;
  let running = false;
  let last = 0;
  let dragging = false;
  let touched = false;
  let shown = -1;

  // ambilight : deux calques qui se relaient en fondu
  const amb = [...document.querySelectorAll<HTMLImageElement>(".ambient img")];
  let ambI = 0, ambT = 0 as unknown as ReturnType<typeof setTimeout>, ambK = -1;
  // Ken Burns : l'image active dérive lentement, dans son cadran et en fond, du même mouvement.
  // Propriétés individuelles scale/translate : elles se composent avec le transform CSS (parallaxe).
  const KB_DELAY = 1100; // le cadran montre l'image, le fond apparaît, puis tout s'anime
  const drift = (k: number) => {
    const a = (k * 137.5 * Math.PI) / 180; // angle d'or : une direction différente par genre
    return `${(Math.cos(a) * 4).toFixed(2)}% ${(Math.sin(a) * 3).toFixed(2)}%`;
  };
  function startKb(el: Element, k: number, delay: number) {
    if (reduce) return;
    const a = el.animate([{ scale: "1", translate: "0 0" }, { scale: "1.14", translate: drift(k) }], {
      duration: 9000, delay, iterations: Infinity, direction: "alternate", easing: "ease-in-out",
    });
    a.id = "kb";
  }
  // arrêt sans saut : on repart de la position courante vers le repos
  function stopKb(el: Element | null | undefined) {
    const runs = el?.getAnimations().filter((a) => a.id === "kb") ?? [];
    if (!el || !runs.length) return;
    const cs = getComputedStyle(el);
    const from: Keyframe = { scale: cs.scale, translate: cs.translate };
    runs.forEach((a) => a.cancel());
    el.animate([from, { scale: "1", translate: "0 0" }], { duration: 700, easing: "cubic-bezier(.2,.7,.2,1)" });
  }
  const panelImg = (k: number) => panels[k].querySelector("img")!;

  // clip animé : créé à la demande, uniquement pour le genre actif
  // pas de clip (1 Mo chacun) sur une connexion lente ou en mode économie de données
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  const clipOk = !reduce && !conn?.saveData && !/^(slow-2g|2g|3g)$/.test(conn?.effectiveType ?? "");
  const clipOf = (k: number) => panels[k].querySelector<HTMLVideoElement>("video.clip");
  function startClip(k: number) {
    if (!clipOk) return;
    let v = clipOf(k);
    if (!v) {
      v = document.createElement("video");
      v.className = "clip";
      v.muted = true; v.loop = true; v.playsInline = true; v.preload = "auto";
      v.setAttribute("aria-hidden", "true");
      // un clip encore en chargement quand on quitte le genre ne doit pas se rallumer
      v.addEventListener("playing", () => (shown === k ? v!.classList.add("on") : v!.pause()));
      const nv = v;
      loadVideo(nv, `/genres/genre_${panels[k].dataset.slug}.mp4`).then(() => {
        if (shown === k) nv.play().catch(() => {});
      });
      panelImg(k).after(v);
      return;
    }
    v.play().catch(() => {});
  }
  function stopClip(k: number) {
    const v = clipOf(k);
    if (!v) return;
    v.classList.remove("on");
    setTimeout(() => { if (!v.classList.contains("on")) v.pause(); }, 700);
  }

  function ambient(k: number) {
    if (!panelImg(k).getAnimations().some((a) => a.id === "kb")) startKb(panelImg(k), k, k === ambK ? 0 : KB_DELAY);
    if (k === ambK || amb.length < 2) return;
    ambK = k;
    stage.closest(".hero")?.dispatchEvent(new CustomEvent("genre", { detail: panelImg(k) }));
    const prev = amb[ambI];
    const next = amb[1 - ambI];
    // le fond reste lisible : même résolution que le cadran
    next.src = panelImg(k).currentSrc || panelImg(k).src;
    const show = () => {
      next.getAnimations().forEach((a) => a.cancel());
      if (!reduce) {
        // l'image sort du cadran : elle grandit et se dessine derrière la fumée
        const end = getComputedStyle(next);
        next.animate(
          [{ transform: "scale(1.24)", filter: "blur(40px) saturate(1.2) brightness(0.4)" }, { transform: end.transform, filter: end.filter }],
          { duration: 1400, easing: "cubic-bezier(.2,.7,.2,1)" },
        );
        startKb(next, k, KB_DELAY - 140);
      }
      next.classList.add("on");
      prev.classList.remove("on");
      ambI = 1 - ambI;
      setTimeout(() => { if (!prev.classList.contains("on")) prev.getAnimations().forEach((a) => a.cancel()); }, 1300);
    };
    next.decode().then(show, show);
  }

  const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
  const mod = (v: number) => ((v % N) + N) % N;
  // écart signé le plus court sur la boucle, dans [-N/2, N/2)
  const wrap = (v: number) => { const r = mod(v); return r >= N / 2 ? r - N : r; };
  const nearest = (i: number) => target + wrap(i - target);

  function measure() {
    const r = stage.getBoundingClientRect();
    W = r.width;
    H = r.height;
    narrow = W < 640 ? 42 : Math.round(clamp(W * 0.056, 56, 88));
    wide = Math.round(Math.min(W < 640 ? W * 0.66 : W * 0.4, H * 1.2));
    stage.style.setProperty("--wide", `${wide}px`);
    panels.forEach((p, i) => {
      const h2 = p.querySelector<HTMLElement>("h2")!;
      const fs = Math.min(wide * 0.19, (wide - 44) / (names[i].length * 0.6));
      h2.style.fontSize = `${Math.max(22, fs)}px`;
    });
    const tr = tv.getBoundingClientRect();
    canvas.width = Math.max(8, Math.round(tr.width / PIX));
    canvas.height = Math.max(8, Math.round(tr.height / PIX));
    img = ctx.createImageData(canvas.width, canvas.height);
    noiseAt = 0;
    render();
  }

  function render() {
    const p = pos;
    const rels: number[] = [];
    const widths: number[] = [];
    const ts: number[] = [];
    for (let i = 0; i < N; i++) {
      const r = wrap(i - p);
      rels.push(r);
      const t = clamp(1 - Math.abs(r), 0, 1);
      const e = t * t * (3 - 2 * t);
      ts.push(e);
      widths.push(narrow + (wide - narrow) * e);
    }
    // disposition dans l'ordre de la boucle autour de la position courante
    const order = [...Array(N).keys()].sort((a, b) => rels[a] - rels[b]);
    const lefts: number[] = new Array(N);
    let x = 0;
    for (const i of order) {
      lefts[i] = x;
      x += widths[i] + GAP;
    }
    const i0 = mod(Math.floor(p));
    const i1 = mod(i0 + 1);
    const f = p - Math.floor(p);
    const c0 = lefts[i0] + widths[i0] / 2;
    const c1 = lefts[i1] + widths[i1] / 2;
    const off = W / 2 - (c0 + (c1 - c0) * f);
    for (let i = 0; i < N; i++) {
      const el = panels[i];
      el.style.width = `${widths[i].toFixed(1)}px`;
      // mur concave : les panneaux latéraux pivotent vers le centre et reculent
      const n = clamp((lefts[i] + off + widths[i] / 2 - W / 2) / (W / 2), -1.6, 1.6);
      const ry = reduce ? 0 : -n * 24;
      const tz = reduce ? 0 : -Math.abs(n) * 150 + ts[i] * 40;
      el.style.transform = `translate3d(${(lefts[i] + off).toFixed(1)}px,0,${tz.toFixed(1)}px) rotateY(${ry.toFixed(2)}deg)`;
      el.style.setProperty("--t", ts[i].toFixed(3));
      el.style.setProperty("--d", Math.min(1, Math.abs(n)).toFixed(3));
      // le panneau qui passe d'un bord à l'autre de la boucle s'efface avant de sauter
      const o = clamp(N / 2 - 0.4 - Math.abs(rels[i]), 0, 1);
      el.style.opacity = o.toFixed(3);
      el.style.visibility = o < 0.01 ? "hidden" : "";
    }
    // graduations : motif périodique de 9°, on ne tourne que de la fraction ; les noms sont placés un à un
    dialRot.setAttribute("transform", `rotate(${(-f * STEP).toFixed(2)} 600 1100)`);
    for (let i = 0; i < N; i++) {
      const d = Math.abs(rels[i]);
      const deg = rels[i] * STEP;
      const a = (deg * Math.PI) / 180;
      const lx = 600 + 938 * Math.sin(a), ly = 1100 - 938 * Math.cos(a);
      labels[i].setAttribute("x", lx.toFixed(1));
      labels[i].setAttribute("y", ly.toFixed(1));
      labels[i].setAttribute("transform", `rotate(${deg.toFixed(2)} ${lx.toFixed(1)} ${ly.toFixed(1)})`);
      labels[i].style.opacity = String(clamp(1 - d * 0.34, 0.22, 1));
      labels[i].style.fill = d < 0.5 ? "#ff6a2b" : "#f5f5f7";
    }
    const k = mod(Math.round(pos));
    if (k !== shown) {
      if (shown >= 0) { stopKb(panelImg(shown)); stopClip(shown); }
      shown = k;
      counter.innerHTML = `<b>${String(k + 1).padStart(2, "0")}</b> / ${N}`;
      live.textContent = names[k];
      panels.forEach((el, i) => el.toggleAttribute("aria-current", i === k));
      dial.setAttribute("aria-valuenow", String(k));
      dial.setAttribute("aria-valuetext", names[k]);
      clearTimeout(ambT);
      ambT = setTimeout(() => { ambient(k); startClip(k); }, 140);
    }
    drawNoise(clamp(Math.abs(target - pos) * 0.9, 0, 1));
  }

  function drawNoise(level: number) {
    if (reduce || level < 0.03) {
      canvas.style.opacity = "0";
      return;
    }
    canvas.style.opacity = Math.min(0.94, level * 1.5).toFixed(2);
    // neige analogique, seulement dans l'écran : ~7 images par seconde, lente et douce
    const now = performance.now();
    if (now - noiseAt < 140) return;
    noiseAt = now;
    const d = img.data;
    const cw = canvas.width, ch = canvas.height;
    const band = ((now / 3600) % 1.3) * ch; // barre de roulement qui descend
    for (let y = 0; y < ch; y++) {
      const lift = Math.max(0, 1 - Math.abs(y - band) / 3) * 70;
      for (let x = 0; x < cw; x++) {
        const i = (y * cw + x) * 4;
        // moitié de l'image précédente gardée : le grain coule au lieu de clignoter
        const v = Math.min(255, d[i] * 0.5 + Math.random() * 118 + lift) | 0;
        d[i] = d[i + 1] = d[i + 2] = v;
        // quelques pixels teintés, comme un tube cathodique
        if (Math.random() < 0.025) d[i + ((Math.random() * 3) | 0)] = 255;
        d[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  function frame(now: number) {
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    const d = target - pos;
    if (Math.abs(d) < 0.0008) {
      pos = target;
      render();
      running = false;
      return;
    }
    pos += d * (1 - Math.exp(-dt * (dragging ? 18 : 6.5)));
    render();
    requestAnimationFrame(frame);
  }
  function go(v: number, user = true) {
    target = v;
    if (user) touched = true;
    if (reduce) {
      pos = target;
      render();
      return;
    }
    if (!running) {
      running = true;
      last = performance.now();
      requestAnimationFrame(frame);
    }
  }
  const snap = (v: number) => Math.round(v);

  // glisser (ruban et cadran) : le contenu suit le doigt
  let sx = 0, st = 0, sv = 0, sl = 0, st0 = 0, moved = false;
  function down(e: PointerEvent, unit: number) {
    if ((e.target as HTMLElement).closest("a")) return;
    dragging = true;
    moved = false;
    sx = e.clientX;
    st = target;
    sl = e.clientX;
    st0 = performance.now();
    sv = 0;
    dragUnit = unit;
    (e.currentTarget as HTMLElement | SVGElement).setPointerCapture(e.pointerId);
    stage.classList.add("dragging");
  }
  let dragUnit = 90;
  function move(e: PointerEvent) {
    if (!dragging) return;
    const dx = e.clientX - sx;
    if (Math.abs(dx) > 4) moved = true;
    const now = performance.now();
    sv = (e.clientX - sl) / Math.max(1, now - st0);
    sl = e.clientX;
    st0 = now;
    go(st - dx / dragUnit);
  }
  function up() {
    if (!dragging) return;
    dragging = false;
    stage.classList.remove("dragging");
    go(snap(target - sv * 3.2));
  }
  track.addEventListener("pointerdown", (e) => down(e, narrow + GAP + 20));
  track.addEventListener("pointermove", move);
  track.addEventListener("pointerup", up);
  track.addEventListener("pointercancel", up);
  dial.addEventListener("pointerdown", (e) => down(e, 70));
  dial.addEventListener("pointermove", move);
  dial.addEventListener("pointerup", up);
  dial.addEventListener("pointercancel", up);

  panels.forEach((p, i) =>
    p.addEventListener("click", () => {
      if (moved) return;
      go(nearest(i));
    }),
  );

  // molette : seulement sur le cadran, ou horizontale sur le ruban ; le défilement de la page reste libre
  let wheelAcc = 0;
  const onWheel = (e: WheelEvent, force: boolean) => {
    const horizontal = Math.abs(e.deltaX) > Math.abs(e.deltaY);
    if (!force && !horizontal) return;
    const d = horizontal ? e.deltaX : e.deltaY;
    const next = target + d / 140;
    e.preventDefault();
    wheelAcc += d;
    go(next);
    clearTimeout((onWheel as any).t);
    (onWheel as any).t = setTimeout(() => go(snap(target)), 140);
  };
  dial.addEventListener("wheel", (e) => onWheel(e, true), { passive: false });
  stage.addEventListener("wheel", (e) => onWheel(e, false), { passive: false });

  dial.addEventListener("keydown", (e) => {
    const k = snap(target);
    if (e.key === "ArrowRight" || e.key === "ArrowUp") go(k + 1);
    else if (e.key === "ArrowLeft" || e.key === "ArrowDown") go(k - 1);
    else if (e.key === "Home") go(nearest(0));
    else if (e.key === "End") go(nearest(N - 1));
    else return;
    e.preventDefault();
  });

  // parallaxe au pointeur : image et titre du panneau actif se décalent, le point de fuite suit
  let mx = 0, my = 0, tmx = 0, tmy = 0, pRun = false;
  function parallax() {
    mx += (tmx - mx) * 0.1;
    my += (tmy - my) * 0.1;
    stage.style.setProperty("--mx", mx.toFixed(3));
    stage.style.setProperty("--my", my.toFixed(3));
    track.style.setProperty("--px", `${(50 - mx * 10).toFixed(2)}%`);
    if (Math.abs(tmx - mx) + Math.abs(tmy - my) > 0.002) requestAnimationFrame(parallax);
    else pRun = false;
  }
  function aim(x: number, y: number) {
    tmx = x;
    tmy = y;
    if (!pRun) {
      pRun = true;
      requestAnimationFrame(parallax);
    }
  }
  if (!reduce) {
    stage.addEventListener("pointermove", (e) => {
      if (e.pointerType !== "mouse" || dragging) return;
      const r = stage.getBoundingClientRect();
      aim(clamp(((e.clientX - r.left) / r.width) * 2 - 1, -1, 1), clamp(((e.clientY - r.top) / r.height) * 2 - 1, -1, 1));
    });
    stage.addEventListener("pointerleave", () => aim(0, 0));
  }

  // arrivée : le ruban balaie tous les genres puis se pose sur le premier
  new ResizeObserver(measure).observe(stage);
  measure();
  document.documentElement.classList.add("ready");
  if (!reduce) setTimeout(() => go(0, false), 350);

  // lecture automatique tant que le visiteur n'a rien touché
  let inView = true;
  new IntersectionObserver(([en]) => (inView = en.isIntersecting), { threshold: 0.4 }).observe(stage);
  if (!reduce) {
    setInterval(() => {
      if (touched || !inView || document.hidden) return;
      go(snap(target) + 1, false);
    }, 6000);
  }
}

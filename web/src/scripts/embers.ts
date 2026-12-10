// Braises et crépitements : particules qui montent au-dessus de la fumée, en parallaxe selon leur profondeur.
const canvas = document.querySelector<HTMLCanvasElement>(".embers");
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const ctx = canvas?.getContext("2d") ?? null;
if (canvas && ctx && !reduce) start(canvas, ctx);

interface Spark { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; z: number; ph: number; hot: boolean }

function start(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D) {
  const DPR = Math.min(1.5, devicePixelRatio || 1);
  let W = 0, H = 0;
  const small = () => innerWidth < 700;
  function size() {
    W = innerWidth;
    H = innerHeight;
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }

  // halo pré-rendu : un seul dessin, réutilisé pour chaque braise
  const sprite = document.createElement("canvas");
  sprite.width = sprite.height = 64;
  const sc = sprite.getContext("2d")!;
  const g = sc.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,244,214,1)");
  g.addColorStop(0.18, "rgba(255,190,90,0.9)");
  g.addColorStop(0.45, "rgba(255,106,43,0.35)");
  g.addColorStop(1, "rgba(255,60,20,0)");
  sc.fillStyle = g;
  sc.fillRect(0, 0, 64, 64);

  const sparks: Spark[] = [];
  const rnd = (a: number, b: number) => a + Math.random() * (b - a);

  function ember(y = H + 10) {
    const z = rnd(0.25, 1);
    sparks.push({ x: rnd(0, W), y, vx: rnd(-8, 8), vy: -rnd(18, 46) * (0.5 + z), life: 0, max: rnd(5, 11), size: rnd(1.2, 2.6) * z, z, ph: rnd(0, 6.28), hot: false });
  }
  // crépitement : une gerbe d'étincelles rapides et brèves
  function crackle(x: number, y: number, n: number) {
    for (let i = 0; i < n; i++) {
      const a = rnd(-Math.PI * 0.92, -Math.PI * 0.08);
      const sp = rnd(90, 320);
      const z = rnd(0.6, 1);
      sparks.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0, max: rnd(0.5, 1.4), size: rnd(0.8, 1.8), z, ph: rnd(0, 6.28), hot: true });
    }
  }

  const target = () => (small() ? 30 : 64);
  let nextCrackle = performance.now() + rnd(900, 2200);
  let px = -9999, py = -9999;
  addEventListener("pointermove", (e) => { px = e.clientX; py = e.clientY; }, { passive: true });
  document.addEventListener("pointerleave", () => { px = py = -9999; });

  document.querySelector(".hero")?.addEventListener("genre", () => {
    const st = document.querySelector(".stage")?.getBoundingClientRect();
    if (st && st.bottom > 0 && st.top < H) crackle(st.left + st.width / 2, st.top + st.height * 0.92, 18);
  });

  let lastScroll = scrollY;
  let last = performance.now();
  let raf = 0;
  function loop(now: number) {
    raf = 0;
    if (document.hidden) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const t = now / 1000;
    const ds = scrollY - lastScroll;
    lastScroll = scrollY;

    while (sparks.filter((s) => !s.hot).length < target()) ember(sparks.length < 8 ? rnd(0, H) : H + 10);
    if (now > nextCrackle) {
      crackle(rnd(W * 0.1, W * 0.9), rnd(H * 0.55, H * 0.98), Math.round(rnd(8, 18)));
      nextCrackle = now + rnd(1100, 3600);
    }

    ctx.clearRect(0, 0, W, H);
    ctx.globalCompositeOperation = "lighter";
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      s.life += dt;
      if (s.life > s.max || s.y < -40 || s.x < -40 || s.x > W + 40) { sparks.splice(i, 1); continue; }
      // profondeur : les braises proches suivent davantage le défilement
      s.y -= ds * s.z * 0.6;
      if (s.hot) {
        s.vy += 260 * dt; // les étincelles retombent un peu
        s.vx *= 0.985; s.vy *= 0.985;
      } else {
        s.vx += Math.sin(t * 1.7 + s.ph) * 14 * dt;
        s.vx *= 0.99;
      }
      const dx = s.x - px, dy = s.y - py, d2 = dx * dx + dy * dy;
      if (d2 < 140 * 140) {
        const f = (1 - Math.sqrt(d2) / 140) * 520 * dt;
        const d = Math.sqrt(d2) || 1;
        s.vx += (dx / d) * f; s.vy += (dy / d) * f;
      }
      s.x += s.vx * dt;
      s.y += s.vy * dt;

      const k = s.life / s.max;
      const flick = 0.65 + 0.35 * Math.sin(t * (s.hot ? 40 : 9) + s.ph * 7);
      const fade = Math.min(1, s.life * 4) * (1 - k);
      const a = fade * flick * (s.hot ? 1 : 0.55 + 0.45 * s.z);
      if (a <= 0.01) continue;
      ctx.globalAlpha = a;
      const r = s.size * (s.hot ? 7 : 9) * (1 - k * 0.5);
      if (s.hot) {
        // traînée : la vitesse dessine l'étincelle
        ctx.strokeStyle = `rgba(255,${Math.round(220 - k * 120)},${Math.round(150 - k * 120)},1)`;
        ctx.lineWidth = s.size;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(s.x - s.vx * 0.035, s.y - s.vy * 0.035);
        ctx.stroke();
      }
      ctx.drawImage(sprite, s.x - r, s.y - r, r * 2, r * 2);
    }
    ctx.globalAlpha = 1;
    raf = requestAnimationFrame(loop);
  }
  const kick = () => {
    if (!raf && !document.hidden) {
      last = performance.now();
      raf = requestAnimationFrame(loop);
    }
  };
  addEventListener("resize", size);
  document.addEventListener("visibilitychange", kick);
  size();
  kick();
}

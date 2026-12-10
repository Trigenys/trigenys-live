// Démonstration de l'onboarding : on balaie des genres, comme dans l'application.
const root = document.getElementById("swipe");
if (root) {
  const stack = root.querySelector<HTMLElement>(".stack")!;
  const cards = [...stack.querySelectorAll<HTMLElement>(".card")];
  const done = root.querySelector<HTMLElement>(".swipe-done")!;
  const doneText = root.querySelector<HTMLElement>(".swipe-done b")!;
  const count = root.querySelector<HTMLElement>(".swipe-count")!;
  const N = cards.length;
  let i = 0;
  let liked = 0;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  function layout() {
    cards.forEach((c, k) => {
      const r = k - i;
      c.style.display = r < 0 || r > 2 ? "none" : "";
      c.style.zIndex = String(N - k);
      c.style.pointerEvents = r === 0 ? "auto" : "none";
      if (r >= 0 && c.dataset.fly !== "1") {
        c.style.transform = `translate3d(0, ${r * 14}px, ${-r * 70}px) rotateX(${r * 3}deg)`;
        c.style.filter = r ? `brightness(${1 - r * 0.22})` : "";
      }
    });
    count.textContent = i < N ? `${i + 1} / ${N}` : "";
    done.classList.toggle("on", i >= N);
  }
  // fil vertical : un genre gardé s'envole vers le second téléphone et s'ajoute en tête du fil
  const feed = document.querySelector<HTMLElement>(".feed");
  const hint = document.querySelector<HTMLElement>(".feed-hint");
  const fio = feed && new IntersectionObserver(
    (es) => es.forEach((en) => en.isIntersecting && syncDots(en.target)),
    { root: feed, threshold: 0.6 },
  );
  function syncDots(on: Element | null) {
    if (!feed || !hint) return;
    const slides = [...feed.querySelectorAll(".slide")].slice(0, 8);
    hint.innerHTML = slides.map((sl) => `<i${sl === on ? ' class="on"' : ""}></i>`).join("");
  }
  feed?.querySelectorAll(".slide").forEach((sl) => fio!.observe(sl));
  syncDots(feed?.querySelector(".slide") ?? null);

  function toFeed(card: HTMLElement) {
    if (!feed) return;
    const pic = card.querySelector("img")!;
    const sl = feed.querySelector<HTMLElement>(".slide")!.cloneNode(true) as HTMLElement;
    sl.classList.add("new");
    sl.querySelector("img")!.src = pic.src;
    sl.querySelector("h4")!.textContent = card.querySelector("h4")!.textContent;
    sl.querySelector(".tag")!.textContent = "Ajouté à l'instant";
    const a = card.getBoundingClientRect(), b = feed.getBoundingClientRect();
    const show = () => { feed.prepend(sl); feed.scrollTo({ top: 0 }); fio!.observe(sl); syncDots(sl); };
    // vol seulement si le fil est à l'écran
    if (reduce || b.top > innerHeight || b.bottom < 0) return show();
    const g = pic.cloneNode() as HTMLImageElement;
    g.className = "ghost";
    Object.assign(g.style, { left: `${a.left}px`, top: `${a.top}px`, width: `${a.width}px`, height: `${a.height}px` });
    document.body.append(g);
    const dx = b.left - a.left, dy = b.top - a.top, sx = b.width / a.width, sy = b.height / a.height;
    const f = (x: number, y: number, ry: number, s1: number, s2: number) =>
      `translate(${x}px, ${y}px) perspective(900px) rotateY(${ry}deg) scale(${s1}, ${s2})`;
    g.animate(
      [{ transform: f(0, 0, 0, 1, 1), opacity: 1 },
       { transform: f(dx * 0.45, dy * 0.45 - 150, -38, 1.12, 1.12), opacity: 1, offset: 0.45 },
       { transform: f(dx, dy, 0, sx, sy), opacity: 0.7 }],
      { duration: 900, easing: "cubic-bezier(0.45, 0, 0.2, 1)" },
    ).finished.then(() => { g.remove(); show(); });
  }

  function fly(card: HTMLElement, dir: 1 | -1) {
    if (dir === 1) { liked++; toFeed(card); }
    card.dataset.fly = "1";
    card.classList.remove("drag");
    card.style.transform = `translate3d(${dir * 480}px, -30px, 120px) rotate(${dir * 24}deg) rotateY(${dir * 40}deg)`;
    i++;
    if (i >= N) doneText.textContent = liked ? `Votre fil est prêt : ${liked} genre${liked > 1 ? "s" : ""}.` : "Aucun genre ? Recommencez.";
    layout();
    if (reduce) card.style.display = "none";
  }
  function top() {
    return cards[i];
  }

  let x0 = 0, y0 = 0, dx = 0, active: HTMLElement | null = null;
  stack.addEventListener("pointerdown", (e) => {
    const c = top();
    if (!c || !c.contains(e.target as Node)) return;
    active = c;
    x0 = e.clientX;
    y0 = e.clientY;
    dx = 0;
    c.classList.add("drag");
    c.setPointerCapture(e.pointerId);
  });
  stack.addEventListener("pointermove", (e) => {
    if (!active) return;
    dx = e.clientX - x0;
    const dy = (e.clientY - y0) * 0.25;
    active.style.transform = `translate3d(${dx}px, ${dy}px, 40px) rotate(${dx * 0.07}deg) rotateY(${dx * 0.12}deg)`;
    active.querySelector<HTMLElement>(".yes")!.style.opacity = String(Math.min(1, Math.max(0, dx / 90)));
    active.querySelector<HTMLElement>(".no")!.style.opacity = String(Math.min(1, Math.max(0, -dx / 90)));
  });
  const end = () => {
    if (!active) return;
    const c = active;
    active = null;
    if (Math.abs(dx) > 90) fly(c, dx > 0 ? 1 : -1);
    else {
      c.classList.remove("drag");
      c.style.transform = "";
      c.querySelector<HTMLElement>(".yes")!.style.opacity = "0";
      c.querySelector<HTMLElement>(".no")!.style.opacity = "0";
      layout();
    }
  };
  stack.addEventListener("pointerup", end);
  stack.addEventListener("pointercancel", end);

  root.querySelector(".round.no")!.addEventListener("click", () => top() && fly(top(), -1));
  root.querySelector(".round.yes")!.addEventListener("click", () => top() && fly(top(), 1));
  root.querySelector(".again")!.addEventListener("click", () => {
    i = 0;
    liked = 0;
    feed?.querySelectorAll(".slide.new").forEach((sl) => (fio!.unobserve(sl), sl.remove()));
    syncDots(feed?.querySelector(".slide") ?? null);
    cards.forEach((c) => {
      delete c.dataset.fly;
      c.style.transform = "";
      c.querySelectorAll<HTMLElement>(".stamp").forEach((s) => (s.style.opacity = "0"));
    });
    layout();
  });
  layout();

}

// scène 3D : la caméra suit la souris et bascule à l'entrée de la section
const stage = document.querySelector<HTMLElement>(".gest-grid");
if (stage && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
  const sec = stage.closest("section")!;
  let mx = 0, my = 0, tx = 0, ty = 0, gx = 0, on = false, raf = 0;
  sec.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    mx = (e.clientX / innerWidth) * 2 - 1;
    my = (e.clientY / innerHeight) * 2 - 1;
  });
  sec.addEventListener("pointerleave", () => (mx = my = 0));
  const tick = () => {
    const r = stage.getBoundingClientRect();
    // 0 quand la scène entre par le bas, 1 quand elle est bien en vue
    const enter = Math.min(1, Math.max(0, (innerHeight - r.top) / (innerHeight * 0.75)));
    tx += ((1 - enter) * 24 - my * 7 - tx) * 0.08;
    ty += (mx * 13 - ty) * 0.08;
    gx += (mx - gx) * 0.08;
    stage.style.setProperty("--tx", tx.toFixed(2));
    stage.style.setProperty("--ty", ty.toFixed(2));
    stage.style.setProperty("--gx", gx.toFixed(3));
    raf = on ? requestAnimationFrame(tick) : 0;
  };
  new IntersectionObserver(([en]) => {
    on = en.isIntersecting;
    if (on && !raf) raf = requestAnimationFrame(tick);
  }).observe(sec);
}

// révélations au défilement
const targets = document.querySelectorAll(".reveal, .chart");
const rio = new IntersectionObserver(
  (es) => es.forEach((en) => en.isIntersecting && (en.target.classList.add("in"), rio.unobserve(en.target))),
  { threshold: 0.12, rootMargin: "0px 0px -6% 0px" },
);
targets.forEach((t) => {
  rio.observe(t);
  t.addEventListener("animationend", (e) => e.target === t && t.classList.add("done"));
});

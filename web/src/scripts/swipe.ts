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
        c.style.transform = `translateY(${r * 12}px) scale(${1 - r * 0.05})`;
        c.style.filter = r ? `brightness(${1 - r * 0.22})` : "";
      }
    });
    count.textContent = i < N ? `${i + 1} / ${N}` : "";
    done.classList.toggle("on", i >= N);
  }
  function fly(card: HTMLElement, dir: 1 | -1) {
    if (dir === 1) liked++;
    card.dataset.fly = "1";
    card.classList.remove("drag");
    card.style.transform = `translate(${dir * 480}px, -30px) rotate(${dir * 24}deg)`;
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
    active.style.transform = `translate(${dx}px, ${dy}px) rotate(${dx * 0.07}deg)`;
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
    cards.forEach((c) => {
      delete c.dataset.fly;
      c.style.transform = "";
      c.querySelectorAll<HTMLElement>(".stamp").forEach((s) => (s.style.opacity = "0"));
    });
    layout();
  });
  layout();

  // fil vertical : les repères suivent la diapositive affichée
  const feed = document.querySelector<HTMLElement>(".feed");
  const dots = [...document.querySelectorAll<HTMLElement>(".feed-hint i")];
  if (feed) {
    const slides = [...feed.querySelectorAll<HTMLElement>(".slide")];
    const fio = new IntersectionObserver(
      (es) =>
        es.forEach((en) => {
          if (en.isIntersecting) dots.forEach((d, k) => d.classList.toggle("on", slides[k] === en.target));
        }),
      { root: feed, threshold: 0.6 },
    );
    slides.forEach((sl) => fio.observe(sl));
  }
}

// téléphones : légère inclinaison 3D sous la souris
if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
  document.querySelectorAll<HTMLElement>(".gest").forEach((g) => {
    const ph = g.querySelector<HTMLElement>(".phone");
    if (!ph) return;
    g.addEventListener("pointermove", (e) => {
      if (e.pointerType !== "mouse" || e.buttons) return;
      const r = ph.getBoundingClientRect();
      const x = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1));
      const y = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height) * 2 - 1));
      ph.classList.add("tilting");
      ph.style.setProperty("--ry", `${(x * 9).toFixed(2)}deg`);
      ph.style.setProperty("--rx", `${(-y * 7).toFixed(2)}deg`);
    });
    g.addEventListener("pointerleave", () => {
      ph.classList.remove("tilting");
      ph.style.setProperty("--ry", "0deg");
      ph.style.setProperty("--rx", "0deg");
    });
  });
}

// révélations au défilement
const targets = document.querySelectorAll(".reveal, .chart");
const rio = new IntersectionObserver(
  (es) => es.forEach((en) => en.isIntersecting && (en.target.classList.add("in"), rio.unobserve(en.target))),
  { threshold: 0.12, rootMargin: "0px 0px -6% 0px" },
);
targets.forEach((t) => rio.observe(t));

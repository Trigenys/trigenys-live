// Pilule de navigation : remplace la barre du haut une fois le hero passé, et suit la section en cours.
const dock = document.querySelector<HTMLElement>(".dock");
const top = document.querySelector<HTMLElement>(".top");
const hero = document.querySelector<HTMLElement>(".hero");

if (dock && top && hero) {
  const links = [...dock.querySelectorAll<HTMLAnchorElement>("a[data-s]")];
  const setDocked = (on: boolean) => {
    document.documentElement.classList.toggle("docked", on);
    dock.inert = !on;
    top.inert = on;
  };
  setDocked(false);
  // la pilule n'arrive qu'une fois le cadran sorti de l'écran
  let docked = false, tick = 0;
  const check = () => {
    tick = 0;
    const on = hero.getBoundingClientRect().bottom < innerHeight * 0.4;
    if (on !== docked) setDocked((docked = on));
  };
  addEventListener("scroll", () => { if (!tick) tick = requestAnimationFrame(check); }, { passive: true });
  check();

  const mark = (id: string | null) => {
    const a = links.find((l) => l.dataset.s === id);
    links.forEach((l) => (l === a ? l.setAttribute("aria-current", "true") : l.removeAttribute("aria-current")));
    dock.classList.toggle("has-active", !!a);
    if (a) {
      dock.style.setProperty("--dx", `${a.offsetLeft + a.offsetWidth / 2}px`);
    }
  };
  const sections = [...document.querySelectorAll<HTMLElement>("main > section")];
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) if (e.isIntersecting) mark((e.target as HTMLElement).id || null);
    },
    { rootMargin: "-50% 0px -50% 0px" },
  );
  sections.forEach((s) => io.observe(s));
  addEventListener("resize", () => mark(links.find((l) => l.hasAttribute("aria-current"))?.dataset.s ?? null));
}

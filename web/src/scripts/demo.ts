// Interface : le scroll vertical fait glisser les téléphones vers la gauche, amène la démo, puis fait avancer le film.
// Même requête média que le CSS ; ailleurs (mobile, animations réduites) la démo garde ses contrôles.
import { loadVideo } from "./media";
const wrap = document.querySelector<HTMLElement>("[data-demo]");
if (wrap && matchMedia("(min-width: 761px) and (prefers-reduced-motion: no-preference)").matches) {
  const pin = wrap.querySelector<HTMLElement>(".demo-pin")!;
  const v = wrap.querySelector<HTMLVideoElement>("video")!;
  const steps = [...wrap.querySelectorAll<HTMLLIElement>(".demo-steps li")];
  const clamp = (x: number) => Math.min(1, Math.max(0, x));
  const ease = (x: number) => x * x * (3 - 2 * x);
  // phases du défilement épinglé : pause sur les téléphones, glissement, film
  const SLIDE = [0.15, 0.42], FILM = [0.47, 0.95];
  v.controls = false;
  v.removeAttribute("aria-label");
  v.setAttribute("aria-hidden", "true");
  // l'affiche montre la fin du film : on affiche le début dès qu'il est chargé
  v.addEventListener("loadeddata", () => (v.currentTime = T0), { once: true });
  const T0 = 0.5; // le film s'ouvre sur un fondu au noir : on démarre après
  let cur = T0, on = false, raf = 0, loaded = false;

  const range = () => wrap.offsetHeight - innerHeight;
  const tick = () => {
    const P = clamp(-wrap.getBoundingClientRect().top / range());
    const h = ease(clamp((P - SLIDE[0]) / (SLIDE[1] - SLIDE[0])));
    const p = clamp((P - FILM[0]) / (FILM[1] - FILM[0]));
    pin.style.setProperty("--h", h.toFixed(4));
    pin.style.setProperty("--e", h.toFixed(4));
    steps.forEach((li) => {
      const a = +li.style.getPropertyValue("--a"), b = +li.style.getPropertyValue("--b");
      li.style.setProperty("--f", clamp((p - a) / (b - a)).toFixed(3));
      li.classList.toggle("on", P >= FILM[0] && p >= a && (p < b || b === 1));
    });
    if (v.duration) {
      cur += (T0 + p * (v.duration - T0 - 0.05) - cur) * 0.2;
      if (!v.seeking && Math.abs(v.currentTime - cur) > 0.03) v.currentTime = cur;
    }
    raf = on ? requestAnimationFrame(tick) : 0;
  };

  // la vidéo (≈ 400 Ko) ne se charge qu'à l'approche de la section
  new IntersectionObserver(([en]) => {
    on = en.isIntersecting;
    if (on && !loaded) { loaded = true; v.preload = "auto"; loadVideo(v, v.getAttribute("src")!); }
    if (on && !raf) raf = requestAnimationFrame(tick);
  }, { rootMargin: "100% 0px" }).observe(wrap);

  wrap.querySelectorAll<HTMLButtonElement>(".demo-steps button").forEach((btn) =>
    btn.addEventListener("click", () => {
      const P = FILM[0] + +btn.dataset.at! * (FILM[1] - FILM[0]);
      scrollTo({ top: scrollY + wrap.getBoundingClientRect().top + P * range() + 2, behavior: "smooth" });
    }),
  );
}
else if (wrap) {
  // mobile / animations réduites : contrôles natifs, mais source en blob pour que la lecture marche sur Safari
  const v = wrap.querySelector<HTMLVideoElement>("video")!;
  new IntersectionObserver(([en], io) => {
    if (en.isIntersecting) { io.disconnect(); loadVideo(v, v.getAttribute("src")!); }
  }, { rootMargin: "100% 0px" }).observe(wrap);
}

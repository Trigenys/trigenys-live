// Fermeture : la télé s'allume (tube cathodique) à l'écran, et la scène réagit à la souris et au scroll (3D + parallaxe).
const tv = document.querySelector<HTMLElement>("[data-crt]");
if (tv && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
  tv.classList.add("armed");
  new IntersectionObserver(([en], io) => {
    if (!en.isIntersecting) return;
    tv.classList.add("on");
    io.disconnect();
  }, { threshold: 0.5 }).observe(tv);

  const world = tv.closest<HTMLElement>(".crt-world")!;
  const sec = tv.closest("section")!;
  const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  let mx = 0, my = 0, tx = 18, ty = -8, on = false, raf = 0;
  sec.addEventListener("pointermove", (e) => { if (e.pointerType !== "mouse") return; mx = (e.clientX / innerWidth) * 2 - 1; my = (e.clientY / innerHeight) * 2 - 1; });
  sec.addEventListener("pointerleave", () => (mx = my = 0));
  const tick = () => {
    const r = world.getBoundingClientRect();
    const enter = clamp((innerHeight - r.top) / (innerHeight * 0.8));
    tx += ((1 - enter) * 22 - my * 6 - tx) * 0.08;
    ty += (mx * 14 - 8 - ty) * 0.08;
    world.style.setProperty("--tx", tx.toFixed(2));
    world.style.setProperty("--ty", ty.toFixed(2));
    world.style.setProperty("--p", clamp((r.top + r.height / 2 - innerHeight / 2) / innerHeight, -1, 1).toFixed(3));
    raf = on ? requestAnimationFrame(tick) : 0;
  };
  new IntersectionObserver(([en]) => { on = en.isIntersecting; if (on && !raf) raf = requestAnimationFrame(tick); }, { rootMargin: "20% 0px" }).observe(sec);
}

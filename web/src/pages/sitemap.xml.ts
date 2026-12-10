import type { APIRoute } from "astro";
import { ROUTES } from "../data/institutional";

// Toutes les pages publiques, dérivées des routes : rien à tenir à jour à la main.
const paths = ["/", ...Object.values(ROUTES).flatMap((r) => [r.fr, r.en])].filter((p, i, a) => a.indexOf(p) === i);

export const GET: APIRoute = ({ site }) =>
  new Response(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${paths.map((p) => `  <url><loc>${new URL(p, site).href}</loc></url>`).join("\n")}\n</urlset>\n`,
    { headers: { "Content-Type": "application/xml" } },
  );

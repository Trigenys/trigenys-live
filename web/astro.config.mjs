import { defineConfig } from "astro/config";

// Lecteur Prisme (/prisme) : outil interne de découverte et de qualification (ADR-007).
// Ses sources n'ont pas de droits démontrés : la page n'entre jamais dans le build public.
const INTERNE = process.env.PRISME_INTERNAL === "1" || /:interne$/.test(process.env.npm_lifecycle_event ?? "");
// Cloudflare Pages ne publie que dist/ : le build interne y est interdit et sort ailleurs.
if (INTERNE && process.env.CF_PAGES) throw new Error("Build interne refuse sur Cloudflare Pages (ADR-007).");

// Site 100 % statique : aucun framework côté navigateur, quelques Ko de JavaScript.
export default defineConfig({
  site: "https://trigenys-live.pages.dev",
  output: "static",
  outDir: INTERNE ? "./dist-interne" : "./dist",
  build: { inlineStylesheets: "auto" },
  integrations: INTERNE ? [{
    name: "prisme-interne",
    hooks: { "astro:config:setup": ({ injectRoute }) => injectRoute({ pattern: "/prisme", entrypoint: "./src/internal/prisme.astro" }) },
  }] : [],
});

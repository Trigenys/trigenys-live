import { defineConfig } from "astro/config";

// Site 100 % statique : aucun framework côté navigateur, quelques Ko de JavaScript.
export default defineConfig({
  site: "https://trigenys-live.pages.dev",
  output: "static",
  build: { inlineStylesheets: "auto" },
});

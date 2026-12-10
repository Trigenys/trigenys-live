import { defineConfig } from "astro/config";

// Site 100 % statique : aucun framework côté navigateur, quelques Ko de JavaScript.
export default defineConfig({
  output: "static",
  build: { inlineStylesheets: "auto" },
});

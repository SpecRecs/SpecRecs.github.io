import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// SpecRecs.github.io is served from the domain root, so base stays "/".
// Each HTML page at the repo root is an entry point; data/*.json is copied from public/ as-is.
export default defineConfig({
  base: "/",
  plugins: [react()],
  build: {
    rolldownOptions: {
      input: { index: "index.html", survey: "survey.html", results: "results.html", saved: "saved.html", about: "about.html", help: "help.html", build: "build.html", notfound: "404.html" },
    },
  },
});

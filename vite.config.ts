import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { visualizer } from "rollup-plugin-visualizer";
import { defineConfig } from "vite";

export default defineConfig(({ isSsrBuild }) => ({
  // The prerender bundle needs no copy of the game data.
  ...(isSsrBuild === true
    ? { build: { copyPublicDir: false } }
    : // The performance harness maps profile hotspots back to source files (docs/performance.md).
      { build: { sourcemap: process.env["ATLAS_SOURCEMAP"] === "1" } }),
  plugins: [
    react({ compiler: true }),
    tailwindcss(),
    ...(process.env["ATLAS_BUNDLE_REPORT"] === "1"
      ? [visualizer({ filename: "reference/bundle/stats.yml", template: "list", gzipSize: true })]
      : []),
  ],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "./src") } },
}));

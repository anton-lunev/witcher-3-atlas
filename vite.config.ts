import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { visualizer } from "rollup-plugin-visualizer";
import { defineConfig } from "vite";
import { webAnalytics, webAnalyticsToken } from "./tools/web-analytics.ts";

export default defineConfig(({ isSsrBuild }) => ({
  // The prerender bundle needs no copy of the game data.
  build:
    isSsrBuild === true
      ? { copyPublicDir: false }
      : {
          // The performance harness maps profile hotspots back to source files (docs/performance.md).
          sourcemap: process.env["ATLAS_SOURCEMAP"] === "1",
          manifest: true,
          rolldownOptions: {
            output: {
              codeSplitting: {
                // Consolidate only shared static imports. Lazy routes keep their own dependencies.
                groups: [
                  {
                    name: "effect",
                    test: /node_modules\/effect\//u,
                    tags: ["$initial"],
                    priority: 2,
                  },
                  { name: "startup", tags: ["$initial"], minShareCount: 2, priority: 1 },
                ],
              },
            },
          },
        },
  plugins: [
    react({ compiler: true }),
    tailwindcss(),
    webAnalytics(webAnalyticsToken(process.env)),
    ...(process.env["ATLAS_BUNDLE_REPORT"] === "1"
      ? [visualizer({ filename: "reference/bundle/stats.yml", template: "list", gzipSize: true })]
      : []),
  ],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "./src") } },
}));

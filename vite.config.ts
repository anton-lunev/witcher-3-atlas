import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { visualizer } from "rollup-plugin-visualizer";
import { defineConfig } from "vite";
import { webAnalytics } from "./tools/web-analytics.ts";

export default defineConfig(({ command, isSsrBuild }) => ({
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
              // Rolldown otherwise puts the names of every importing entry in the URL.
              chunkFileNames: ({ name }) =>
                name.includes("~") ? "assets/shared-[hash].js" : "assets/[name]-[hash].js",
              codeSplitting: {
                groups: [
                  // A shared chunk cycle can evaluate SmoothDragPan before its OpenLayers base class.
                  { name: "openlayers", test: /node_modules\/ol\//u, priority: 3 },
                  {
                    name: "effect",
                    test: /node_modules\/effect\//u,
                    tags: ["$initial"],
                    priority: 2,
                  },
                  { name: "startup", tags: ["$initial"], minShareCount: 2, priority: 1 },
                  // Keep other pages separate from the map.
                  {
                    name: "pages",
                    test: /src\/routes\/(Home|About|EntityIndex)\.tsx$/u,
                    entriesAware: true,
                  },
                  // Keep shared map modules together. Partial merges can introduce import cycles.
                  {
                    name: "region",
                    test: /src\/routes\/Region\.tsx$/u,
                    entriesAware: true,
                    entriesAwareMergeThreshold: 4_000_000,
                  },
                ],
              },
            },
          },
        },
  plugins: [
    react({ compiler: true }),
    tailwindcss(),
    webAnalytics(command, process.env),
    {
      name: "atlas-install-assets",
      async configureServer(server) {
        const { installAssets } = await import("./tools/install-assets.ts");
        const { files } = await installAssets();
        server.middlewares.use((request, response, next) => {
          const path = request.url?.split("?")[0] ?? "";
          const file = files.get(path);
          if (!file) return next();
          const type = path.endsWith(".webmanifest")
            ? "application/manifest+json"
            : path.endsWith(".svg")
              ? "image/svg+xml"
              : path.endsWith(".ico")
                ? "image/x-icon"
                : "image/png";
          response.setHeader("Content-Type", type);
          response.end(file);
        });
      },
    },
    ...(process.env["ATLAS_BUNDLE_REPORT"] === "1"
      ? [visualizer({ filename: "reference/bundle/stats.yml", template: "list", gzipSize: true })]
      : []),
  ],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "./src") } },
}));

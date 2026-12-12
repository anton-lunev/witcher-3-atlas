import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { Schema } from "effect";
import type { Locale } from "../src/i18n/locales.ts";

const asset = Schema.String.check(Schema.isPattern(/^assets\/[^/\\]+$/u));
const Chunk = Schema.Struct({
  file: asset,
  imports: Schema.optionalKey(Schema.Array(Schema.String)),
  dynamicImports: Schema.optionalKey(Schema.Array(Schema.String)),
  css: Schema.optionalKey(Schema.Array(asset)),
});
const decodeManifest = Schema.decodeSync(
  Schema.fromJsonString(Schema.Record(Schema.String, Chunk)),
);

const mapChunk = "src/routes/Region.tsx";
const sheetChunk = "src/ui/PanelSheet.tsx";
const region = ["src/routes/RegionRoute.tsx", mapChunk];
const routes = {
  home: ["src/routes/Home.tsx"],
  about: ["src/routes/About.tsx"],
  index: ["src/routes/EntityIndex.tsx"],
  region,
  items: [...region, "src/items/ItemDialog.tsx"],
  bestiary: [...region, "src/monsters/full/MonsterEntry.tsx"],
};
export type InitialRoute = keyof typeof routes;

export function initialAssets(dist: string) {
  const manifest = decodeManifest(readFileSync(join(dist, ".vite/manifest.json"), "utf8"));
  function collect(roots: ReadonlyArray<string>) {
    const files = new Set<string>();
    function visit(key: string) {
      const chunk = manifest[key];
      if (chunk === undefined) throw new Error(`Missing Vite chunk: ${key}`);
      if (files.has(chunk.file)) return;
      files.add(chunk.file);
      for (const file of chunk.css ?? []) files.add(file);
      for (const dependency of chunk.imports ?? []) visit(dependency);
    }
    for (const root of roots) visit(root);
    return files;
  }
  // Vite already links the entry and its static imports in every shell.
  const shell = collect(["index.html"]);
  return (route: InitialRoute, lang: Locale, phone: boolean, webMcp = false) => {
    const map = routes[route].includes(mapChunk);
    const files = collect([
      "src/i18n/locales/en/ui.json",
      ...(lang === "en" ? [] : [`src/i18n/locales/${lang}/ui.json`]),
      ...routes[route],
      ...(webMcp ? ["src/agent.ts"] : []),
      // An initially open Drawer requests its lazy driver as soon as it mounts.
      ...(phone && map ? [sheetChunk, ...(manifest[sheetChunk]?.dynamicImports ?? [])] : []),
    ]);
    return { shell, extra: [...files].filter((file) => !shell.has(file)) };
  };
}

// Gzip bytes per response, including shared chunks once. Both indexes share a route.
// Phone sheets, the Russian catalogue and WebMCP add their own chunks.
const limits = {
  home: { js: 352301, css: 19900 },
  about: { js: 309662, css: 19200 },
  index: { js: 311010, css: 19200 },
  region: { js: 650019, css: 19400 },
  items: { js: 656724, css: 19400 },
  bestiary: { js: 654811, css: 19400 },
} as const satisfies Record<InitialRoute, { js: number; css: number }>;

export function checkBundle(dist: string): Array<string> {
  const problems: Array<string> = [];
  const check = (name: string, actual: number, limit: number) => {
    if (actual > limit) problems.push(`bundle: ${name} is ${actual}, limit ${limit}`);
  };
  const fonts = readdirSync(join(dist, "assets")).filter((file) =>
    /\.(?:woff2?|ttf|otf)$/iu.test(file),
  );
  check("font count", fonts.length, 3);
  check(
    "font bytes",
    fonts.reduce((sum, file) => sum + statSync(join(dist, "assets", file)).size, 0),
    87000,
  );
  const assetsFor = initialAssets(dist);
  const sizes = new Map<string, number>();
  const bytes = (file: string) => {
    const size = sizes.get(file) ?? gzipSync(readFileSync(join(dist, file))).length;
    sizes.set(file, size);
    return size;
  };
  for (const route of ["home", "about", "index", "region", "items", "bestiary"] as const) {
    const map = routes[route].includes(mapChunk);
    for (const lang of ["en", "ru"] as const)
      for (const phone of map ? [false, true] : [false])
        for (const bridge of [false, true]) {
          const { shell, extra } = assetsFor(route, lang, phone, bridge);
          const total = (suffix: string) =>
            [...shell, ...extra]
              .filter((file) => file.endsWith(suffix))
              .reduce((sum, file) => sum + bytes(file), 0);
          const name = `${route} ${lang}${phone ? " phone" : ""}${bridge ? " WebMCP" : ""}`;
          const allowance =
            (lang === "ru" ? 16810 : 0) +
            (phone ? 19162 : 0) +
            (bridge ? (map ? 20605 : 20853) : 0);
          check(`${name} JS gzip bytes`, total(".js"), limits[route].js + allowance);
          check(`${name} CSS gzip bytes`, total(".css"), limits[route].css);
        }
  }
  return problems;
}

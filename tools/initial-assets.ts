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
    const visiting = new Set<string>();
    function visit(key: string) {
      const chunk = manifest[key];
      if (chunk === undefined) throw new Error(`Missing Vite chunk: ${key}`);
      // A second entry point can reverse the evaluation order of a cycle on a cold load.
      if (visiting.has(key))
        throw new Error(`Circular startup import: ${[...visiting, key].join(" -> ")}`);
      if (files.has(chunk.file)) return;
      files.add(chunk.file);
      for (const file of chunk.css ?? []) files.add(file);
      visiting.add(key);
      for (const dependency of chunk.imports ?? []) visit(dependency);
      visiting.delete(key);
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

const fontFiles = (dist: string) =>
  readdirSync(join(dist, "assets")).filter((file) => /\.(?:woff2?|ttf|otf)$/iu.test(file));

export function precache(dist: string, englishPrefix: boolean) {
  // The Russian home graph includes both catalogues, including the English fallback.
  const { shell, extra } = initialAssets(dist)("home", "ru", false);
  return [
    englishPrefix ? "/en" : "/",
    "/ru",
    ...[...shell, ...extra].map((file) => "/" + file),
    ...fontFiles(dist).map((file) => "/assets/" + file),
  ];
}

// Gzip bytes per response, including shared chunks once. Both indexes share a route.
// Phone sheets, the Russian catalogue and WebMCP add their own chunks.
const limits = {
  home: { js: 371830, css: 20500 },
  about: { js: 324450, css: 19800 },
  index: { js: 326510, css: 19800 },
  region: { js: 710000, css: 20000 },
  items: { js: 735420, css: 20000 },
  bestiary: { js: 729240, css: 20000 },
} as const satisfies Record<InitialRoute, { js: number; css: number }>;

export function checkBundle(dist: string): Array<string> {
  const problems: Array<string> = [];
  const check = (name: string, actual: number, limit: number) => {
    if (actual > limit) problems.push(`bundle: ${name} is ${actual}, limit ${limit}`);
  };
  const fonts = fontFiles(dist);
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
            (lang === "ru" ? 17000 : 0) + (phone ? 20000 : 0) + (bridge ? 21000 : 0);
          check(`${name} JS gzip bytes`, total(".js"), limits[route].js + allowance);
          check(`${name} CSS gzip bytes`, total(".css"), limits[route].css);
        }
  }
  return problems;
}

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { Order } from "effect";

export const RESERVED_PAGES: ReadonlySet<string> = new Set([
  "index",
  "about",
  "design",
  "all",
  "coverage",
  "atlas",
  "data",
  "assets",
  "404",
  // Published pages (tools/prerender.ts): the type indexes, the language prefixes, the page data.
  "bestiary",
  "items",
  "en",
  "ru",
  "pages",
  "sitemap",
  "robots",
]);

// A folder index would serve /ru/ instead of the published /ru.
export const pageFile = (path: string): string =>
  path === "/" ? "index.html" : `${path.slice(1)}.html`;

export const h1Count = (html: string): number => html.match(/<h1\b/gu)?.length ?? 0;

export interface PageOptions {
  readonly design: boolean;
}

// The deployed build has no Design page, so Cloudflare answers `/design` with its 404.
export function routePages(
  regionIds: ReadonlyArray<string>,
  options: PageOptions = { design: true },
): ReadonlyArray<string> {
  return [
    "about.html",
    ...(options.design ? ["design.html"] : []),
    ...regionIds.map((id) => `${id}.html`),
  ].toSorted(Order.String);
}

export function writeRoutePages(
  distDir: string,
  options: PageOptions = { design: true },
): ReadonlyArray<string> {
  const atlasJson = readFileSync(join(distDir, "atlas.json"), "utf8");
  let entry: unknown;
  try {
    entry = JSON.parse(atlasJson);
  } catch (cause) {
    throw new Error("atlas.json is not valid JSON", { cause });
  }

  const invalidRegions = "atlas.json must contain a regions array of objects with string IDs";
  if (
    typeof entry !== "object" ||
    entry === null ||
    !("regions" in entry) ||
    !Array.isArray(entry.regions)
  ) {
    throw new Error(invalidRegions);
  }

  const seen = new Set<string>();
  const regionIds = entry.regions.map((region: unknown) => {
    if (
      typeof region !== "object" ||
      region === null ||
      !("id" in region) ||
      typeof region.id !== "string"
    ) {
      throw new Error(invalidRegions);
    }
    const { id } = region;
    if (RESERVED_PAGES.has(id)) throw new Error(`Reserved route page for region ID "${id}"`);
    if (id.length === 0 || /[^a-z0-9-]/.test(id))
      throw new Error(`Invalid slug for region ID "${id}"`);
    if (seen.has(id)) throw new Error(`Duplicate region ID "${id}"`);
    seen.add(id);
    return id;
  });

  const index = readFileSync(join(distDir, "index.html"));
  const pages = routePages(regionIds, options);
  for (const page of pages) writeFileSync(join(distDir, page), index);
  return pages;
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({
    args: process.argv.slice(2),
    options: { public: { type: "boolean", default: false } },
    allowPositionals: true,
  });
  for (const page of writeRoutePages(positionals[0] ?? "dist", { design: !values.public }))
    console.log(page);
}

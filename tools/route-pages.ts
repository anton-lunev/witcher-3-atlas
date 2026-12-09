import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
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
]);

export function routePages(regionIds: ReadonlyArray<string>): ReadonlyArray<string> {
  return ["about.html", "design.html", ...regionIds.map((id) => `${id}.html`)].toSorted(
    Order.String,
  );
}

export function writeRoutePages(distDir: string): ReadonlyArray<string> {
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
  const pages = routePages(regionIds);
  for (const page of pages) writeFileSync(join(distDir, page), index);
  return pages;
}

if (import.meta.main) {
  for (const page of writeRoutePages(process.argv[2] ?? "dist")) console.log(page);
}

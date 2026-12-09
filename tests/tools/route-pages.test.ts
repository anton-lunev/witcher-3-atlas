import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { RESERVED_PAGES, writeRoutePages } from "../../tools/route-pages.ts";
import { tempDir } from "../extraction/helpers.ts";

const INDEX = "<!doctype html><title>The Witcher 3 Atlas</title><div id=root></div>";
const dist = (regions: ReadonlyArray<string>, withIndex = true): string => {
  const dir = tempDir("atlas-dist-");
  if (withIndex) writeFileSync(join(dir, "index.html"), INDEX);
  const entry = {
    schemaVersion: 1,
    gameBuild: "0.0.0.1",
    regions: regions.map((id) => ({
      id,
      manifest: `data/regions/${id}/manifest.0000000000000000.json`,
      nameStringIds: [],
    })),
    locales: [],
    coverage: "data/coverage.0000000000000000.json",
  };
  writeFileSync(join(dir, "atlas.json"), JSON.stringify(entry));
  return dir;
};

test("each route becomes a copy of index.html", () => {
  const dir = dist(["skellige", "fixture-land"]);
  expect(writeRoutePages(dir)).toEqual(["about.html", "fixture-land.html", "skellige.html"]);
  for (const name of ["about.html", "fixture-land.html", "skellige.html"])
    expect(readFileSync(join(dir, name), "utf8")).toBe(INDEX);
});

test("a region that would shadow another route or file is refused, and nothing is written", () => {
  for (const id of ["about", "all", "coverage", "data", "assets", "atlas", "index", "404"]) {
    expect(RESERVED_PAGES.has(id)).toBe(true);
    const dir = dist(["fixture-land", id]);
    expect(() => writeRoutePages(dir)).toThrow(id);
    expect(readdirSync(dir).sort()).toEqual(["atlas.json", "index.html"]);
  }
});

test("a region ID that is not a slug is refused", () => {
  expect(() => writeRoutePages(dist(["Velen Novigrad"]))).toThrow("Velen Novigrad");
  expect(() => writeRoutePages(dist(["../escape"]))).toThrow("../escape");
  expect(() => writeRoutePages(dist(["fixture_land"]))).toThrow("fixture_land");
});

test("a build without index.html, without atlas.json or with a malformed one is refused", () => {
  expect(() => writeRoutePages(dist(["fixture-land"], false))).toThrow("index.html");
  expect(() => writeRoutePages(tempDir("atlas-dist-"))).toThrow("atlas.json");
  const dir = dist(["fixture-land"]);
  writeFileSync(join(dir, "atlas.json"), JSON.stringify({ regions: [{ manifest: "x" }] }));
  expect(() => writeRoutePages(dir)).toThrow("atlas.json");
  expect(readdirSync(dir).sort()).toEqual(["atlas.json", "index.html"]);
});

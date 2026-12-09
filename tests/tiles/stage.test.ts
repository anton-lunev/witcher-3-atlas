import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { Schema } from "effect";
import { beforeAll, expect, test } from "vitest";
import { AtlasEntry, CoverageReport, FeaturesFile, RegionManifest } from "../../src/data/schema.ts";
import { openGame } from "../../tools/extract/game.ts";
import { readStringTable } from "../../tools/extract/locales.ts";
import { discoverRegions } from "../../tools/extract/regions.ts";
import { createCoverage } from "../../tools/extract/report.ts";
import { type ExtractContext, runExtract } from "../../tools/extract/run.ts";
import { openTextureCache } from "../../tools/extract/textures.ts";
import { buildRegionTiles } from "../../tools/tiles/stage.ts";
import { emptyDir, fixtureGame, readJson } from "../extraction/helpers.ts";

const gameRoot = fixtureGame();
const out = emptyDir();
let entry: AtlasEntry;
let manifestFile = "";
let manifest: RegionManifest;

beforeAll(async () => {
  entry = await runExtract({ gameRoot, out, detailRegions: ["fixture-land"] });
  manifestFile = join(out, entry.regions.find((region) => region.id === "fixture-land")!.manifest);
  manifest = Schema.decodeUnknownSync(RegionManifest)(readJson(manifestFile));
}, 60_000);

test("the fixture region has both layers on one grid", () => {
  expect(manifest.bounds).toEqual({ minX: -256, minY: -256, maxX: 256, maxY: 256 });
  expect(manifest.layers.map((layer) => [layer._tag, layer.kind])).toEqual([
    ["Available", "regional"],
    ["Available", "outdoor"],
  ]);
  for (const layer of manifest.layers) {
    expect(layer).toMatchObject({ tileSize: 64, origin: { x: -256, y: 256 }, resolutions: [8, 4] });
  }
  const [regional, outdoor] = manifest.layers;
  expect(regional).toMatchObject({
    levels: [
      { z: 0, minX: 0, maxX: 0, minY: 0, maxY: 0, absent: [] },
      { z: 1, minX: 0, maxX: 1, minY: 0, maxY: 1, absent: [{ x: 1, y: 0 }] },
    ],
  });
  expect(outdoor).toMatchObject({
    levels: [
      { z: 0, minX: 0, maxX: 0, minY: 0, maxY: 0, absent: [] },
      { z: 1, minX: 0, maxX: 1, minY: 0, maxY: 1, absent: [{ x: 1, y: 0 }] },
    ],
  });
});

test("every listed tile is a file next to the manifest and no absent tile is", () => {
  for (const layer of manifest.layers) {
    if (layer._tag !== "Available") continue;
    const file = (z: number, x: number, y: number): string =>
      join(
        dirname(manifestFile),
        layer.urlTemplate
          .replace("{z}", String(z))
          .replace("{x}", String(x))
          .replace("{y}", String(y)),
      );
    expect(existsSync(file(0, 0, 0))).toBe(true);
    expect(existsSync(file(1, 0, 0))).toBe(true);
    expect(existsSync(file(1, 0, 1))).toBe(true);
    expect(existsSync(file(1, 1, 1))).toBe(true);
    expect(existsSync(file(1, 1, 0))).toBe(false);
  }
});

test("the signpost is a control point at the same world position on both layers", () => {
  expect(manifest.controlPoints).toEqual([
    {
      name: "fixture_crossing",
      featureId: "fixture-land/RoadSign/fixture_crossing",
      world: { x: 100, y: 50 },
      layer: "regional",
      pixel: { x: 89, y: 51.5 },
      heldOut: false,
    },
    {
      name: "fixture_crossing",
      featureId: "fixture-land/RoadSign/fixture_crossing",
      world: { x: 100, y: 50 },
      layer: "outdoor",
      pixel: { x: 89, y: 51.5 },
      heldOut: false,
    },
  ]);
});

test("the coverage report counts the tiles and records the encoding", () => {
  const report = Schema.decodeUnknownSync(CoverageReport)(readJson(join(out, entry.coverage)));
  const row = (family: string) =>
    report.sources.find((source) => source.family === family && source.region === "fixture-land");
  expect(row("regional-tiles")).toMatchObject({ found: 4, emitted: 4, skipped: [] });
  expect(row("outdoor-tiles")).toMatchObject({
    found: 4,
    emitted: 3,
    skipped: [{ reason: "transparent", count: 1 }],
  });
  expect(row("outdoor-overview-tiles")).toMatchObject({ found: 1, emitted: 1 });
  // the report sorts encodings by region, then layer
  expect(
    report.encodings.map((encoding) => [encoding.region, encoding.layer, encoding.setting]),
  ).toEqual([
    ["fixture-land", "outdoor", "webp q90"],
    ["fixture-land", "regional", "webp q90"],
  ]);
  expect(report.encodings.every((encoding) => encoding.bytes > 0)).toBe(true);
});

test("a region outside the detail list gets its bounds but no tiles", async () => {
  const bare = emptyDir();
  const bareEntry = await runExtract({ gameRoot, out: bare, detailRegions: [] });
  const file = join(
    bare,
    bareEntry.regions.find((region) => region.id === "fixture-land")!.manifest,
  );
  const bareManifest = Schema.decodeUnknownSync(RegionManifest)(readJson(file));
  expect(bareManifest.bounds).toEqual({ minX: -256, minY: -256, maxX: 256, maxY: 256 });
  expect(bareManifest.layers).toEqual([
    { _tag: "Unavailable", kind: "regional", reason: "not-extracted" },
    { _tag: "Unavailable", kind: "outdoor", reason: "not-extracted" },
  ]);
  expect(bareManifest.controlPoints).toEqual([]);
  expect(existsSync(join(dirname(file), "tiles"))).toBe(false);
  const report = Schema.decodeUnknownSync(CoverageReport)(readJson(join(bare, bareEntry.coverage)));
  expect(
    report.sources.find(
      (source) => source.family === "outdoor-tiles" && source.region === "fixture-land",
    ),
  ).toMatchObject({
    found: 4,
    emitted: 0,
    skipped: [{ reason: "not-extracted", count: 4 }],
  });
  expect(report.encodings).toEqual([]);
});

test("a control point tag without its signpost is reported and yields no control point", async () => {
  const features = Schema.decodeUnknownSync(FeaturesFile)(
    readJson(join(dirname(manifestFile), manifest.files.features)),
  ).features.filter((feature) => feature.sourceTag !== "fixture_crossing");
  const game = openGame(gameRoot);
  const textures = openTextureCache(game.textureCache);
  try {
    const dataDir = join(emptyDir(), "data");
    const context: ExtractContext = {
      game,
      textures,
      english: readStringTable(game.stringTable("en")),
      dataDir,
      coverage: createCoverage(),
      useString: () => undefined,
      useKey: () => undefined,
    };
    const [region] = discoverRegions(game);
    const tiles = await buildRegionTiles(
      context,
      region!,
      join(dataDir, "regions", region!.id),
      features,
      true,
    );
    expect(tiles.layers.map((layer) => layer._tag)).toEqual(["Available", "Available"]);
    expect(tiles.controlPoints).toEqual([]);
    expect(context.coverage.build(game.build).unresolved).toEqual([
      {
        kind: "control-point",
        reference: "fixture_land/fixture_crossing",
        reason: "no RoadSign feature with this tag",
      },
    ]);
  } finally {
    textures.close();
    game.close();
  }
});

test("two runs give the same manifest name", async () => {
  const again = emptyDir();
  const second = await runExtract({ gameRoot, out: again, detailRegions: ["fixture-land"] });
  expect(second.regions).toEqual(entry.regions);
});

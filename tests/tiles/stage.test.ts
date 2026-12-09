import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import type { CoverageReport } from "../../src/data/schema.ts";
import { discoverRegions } from "../../tools/extract/regions.ts";
import { runExtract } from "../../tools/extract/run.ts";
import { TEXTURE_FORMAT_DXT5 } from "../../tools/extract/textures.ts";
import { pinsPart } from "../../tools/fixtures/pins.ts";
import { YELLOW, image, tilesPart } from "../../tools/fixtures/tiles.ts";
import { buildRegionTiles } from "../../tools/tiles/stage.ts";
import { emptyDir, fixtureGame, loadAtlas, withStageContext } from "../extraction/helpers.ts";

const gameRoot = fixtureGame();
const out = emptyDir();
let data: ReturnType<typeof loadAtlas>;

beforeAll(async () => {
  await runExtract({ gameRoot, out, detailRegions: ["fixture-land"] });
  data = loadAtlas(out);
}, 60_000);

/** The source row of `family` in Fixture Land. */
const rowOf = (report: CoverageReport, family: string) =>
  report.sources.find((source) => source.family === family && source.region === "fixture-land");

test("the fixture region has both layers on one grid", () => {
  const { manifest } = data;
  expect(manifest.bounds).toEqual({ minX: -256, minY: -256, maxX: 256, maxY: 256 });
  expect(manifest.layers.map((layer) => [layer._tag, layer.kind])).toEqual([
    ["Available", "regional"],
    ["Available", "outdoor"],
  ]);
  for (const layer of manifest.layers) {
    expect(layer).toMatchObject({
      tileSize: 64,
      origin: { x: -256, y: 256 },
      resolutions: [8, 4],
      levels: [
        { z: 0, minX: 0, maxX: 0, minY: 0, maxY: 0, absent: [] },
        { z: 1, minX: 0, maxX: 1, minY: 0, maxY: 1, absent: [{ x: 1, y: 0 }] },
      ],
    });
  }
});

test("every listed tile is a file next to the manifest and no absent tile is", () => {
  const regionDir = dirname(join(out, data.atlas.regions[0]!.manifest));
  for (const layer of data.manifest.layers) {
    if (layer._tag !== "Available") continue;
    const file = (z: number, x: number, y: number): string =>
      join(
        regionDir,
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
  expect(data.manifest.controlPoints).toEqual([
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
  const report = data.coverage;
  expect(rowOf(report, "regional-tiles")).toMatchObject({ found: 4, emitted: 4, skipped: [] });
  expect(rowOf(report, "outdoor-tiles")).toMatchObject({
    found: 4,
    emitted: 3,
    skipped: [{ reason: "transparent", count: 1 }],
  });
  expect(rowOf(report, "outdoor-overview-tiles")).toMatchObject({ found: 1, emitted: 1 });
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
  await runExtract({ gameRoot, out: bare, detailRegions: [] });
  const { atlas, manifest, coverage } = loadAtlas(bare);
  expect(manifest.bounds).toEqual({ minX: -256, minY: -256, maxX: 256, maxY: 256 });
  expect(manifest.layers).toEqual([
    { _tag: "Unavailable", kind: "regional", reason: "not-extracted" },
    { _tag: "Unavailable", kind: "outdoor", reason: "not-extracted" },
  ]);
  expect(manifest.controlPoints).toEqual([]);
  expect(existsSync(join(dirname(join(bare, atlas.regions[0]!.manifest)), "tiles"))).toBe(false);
  expect(rowOf(coverage, "outdoor-tiles")).toMatchObject({
    found: 4,
    emitted: 0,
    skipped: [{ reason: "not-extracted", count: 4 }],
  });
  expect(coverage.encodings).toEqual([]);
});

test("a control point tag without its signpost is reported and yields no control point", async () => {
  const features = data.features.features.filter(
    (feature) => feature.sourceTag !== "fixture_crossing",
  );
  await withStageContext({}, async (context) => {
    const [region] = discoverRegions(context.game);
    const tiles = await buildRegionTiles(
      context,
      region!,
      join(context.dataDir, "regions", region!.id),
      features,
      true,
    );
    expect(tiles.layers.map((layer) => layer._tag)).toEqual(["Available", "Available"]);
    expect(tiles.controlPoints).toEqual([]);
    expect(context.coverage.build(context.game.build).unresolved).toEqual([
      {
        kind: "control-point",
        reference: "fixture_land/fixture_crossing",
        reason: "no RoadSign feature with this tag",
      },
    ]);
  });
});

/** A 64 × 64 yellow texture at `path`. */
const yellowTile = (path: string) => ({
  path,
  width: 64,
  height: 64,
  format: TEXTURE_FORMAT_DXT5,
  rgba: image(YELLOW),
});

test("tile files that give no plan are skipped as outside every grid", async () => {
  const root = fixtureGame(undefined, [
    pinsPart,
    {
      ...tilesPart,
      textures: [
        // Level 3 is above the table's maximum level 1; cell 2 is outside a grid of 2 × 2.
        yellowTile("gameplay/gui_new/maps/fixture_land/level3/tile0x0.jpg"),
        yellowTile("gameplay/gui_new/maps/fixture_land/level1/tile2x0.jpg"),
        yellowTile("gameplay/gui_new/minimaps/fixture_land/tile2x0.jpg"),
      ],
    },
  ]);
  const target = emptyDir();
  await runExtract({ gameRoot: root, out: target, detailRegions: ["fixture-land"] });
  const { manifest, coverage } = loadAtlas(target);
  expect(manifest.layers).toEqual([
    { _tag: "Unavailable", kind: "regional", reason: "not-in-build" },
    { _tag: "Unavailable", kind: "outdoor", reason: "not-in-build" },
  ]);
  expect(rowOf(coverage, "regional-tiles")).toEqual({
    family: "regional-tiles",
    region: "fixture-land",
    found: 2,
    emitted: 0,
    skipped: [{ reason: "no-tile-in-grid", count: 2 }],
  });
  expect(rowOf(coverage, "outdoor-tiles")).toEqual({
    family: "outdoor-tiles",
    region: "fixture-land",
    found: 1,
    emitted: 0,
    skipped: [{ reason: "no-tile-in-grid", count: 1 }],
  });
});

test("a region without map settings skips its tile files and gets a box around its features", async () => {
  const root = fixtureGame(undefined, [pinsPart, { ...tilesPart, resources: [] }]);
  const target = emptyDir();
  await runExtract({ gameRoot: root, out: target, detailRegions: ["fixture-land"] });
  const { manifest, coverage } = loadAtlas(target);
  // The pins lie from (-20, -70) to (100, 50).
  expect(manifest.bounds).toEqual({ minX: -21, minY: -71, maxX: 101, maxY: 51 });
  expect(manifest.layers).toEqual([
    { _tag: "Unavailable", kind: "regional", reason: "not-in-build" },
    { _tag: "Unavailable", kind: "outdoor", reason: "not-in-build" },
  ]);
  expect(manifest.controlPoints).toEqual([]);
  for (const family of ["regional-tiles", "outdoor-tiles"]) {
    expect(rowOf(coverage, family)).toMatchObject({
      found: 4,
      emitted: 0,
      skipped: [{ reason: "no-map-settings", count: 4 }],
    });
  }
  expect(coverage.unresolved).toContainEqual({
    kind: "map-settings",
    reference: "fixture_land",
    reason: "no settings row and no world description",
  });
});

test("two runs give the same manifest name", async () => {
  const again = emptyDir();
  const second = await runExtract({ gameRoot, out: again, detailRegions: ["fixture-land"] });
  expect(second.regions).toEqual(data.atlas.regions);
});

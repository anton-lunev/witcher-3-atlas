import { existsSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import { Schema } from "effect";
import { RegionId } from "../../src/data/schema.ts";
import { type RegionSource, discoverRegions } from "../../tools/extract/regions.ts";
import { runExtract } from "../../tools/extract/run.ts";
import { pinsPart } from "../../tools/fixtures/pins.ts";
import {
  CLEAR,
  MAP_SETTINGS_TEXT,
  YELLOW,
  image,
  texture,
  tilesPart,
} from "../../tools/fixtures/tiles.ts";
import { artworkOffsetOf } from "../../tools/tiles/calibration.ts";
import { buildRegionTiles } from "../../tools/tiles/stage.ts";
import {
  emptyDir,
  fixtureGame,
  loadAtlas,
  sourceRow,
  tileFile,
  withStageContext,
} from "../extraction/helpers.ts";

const gameRoot = fixtureGame();
const out = emptyDir();
let data: ReturnType<typeof loadAtlas>;

beforeAll(async () => {
  await runExtract({ gameRoot, out, detailRegions: ["fixture-land"] });
  data = loadAtlas(out);
}, 60_000);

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
  for (const layer of data.manifest.layers) {
    if (layer._tag !== "Available") continue;
    const file = (z: number, x: number, y: number): string =>
      tileFile(data.regionDir, layer, z, x, y);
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
  expect(sourceRow(report, "regional-tiles", "fixture-land")).toMatchObject({
    found: 4,
    emitted: 4,
    skipped: [],
  });
  expect(sourceRow(report, "outdoor-tiles", "fixture-land")).toMatchObject({
    found: 4,
    emitted: 3,
    skipped: [{ reason: "transparent", count: 1 }],
  });
  expect(sourceRow(report, "outdoor-overview-tiles", "fixture-land")).toMatchObject({
    found: 1,
    emitted: 1,
  });
  // the report sorts encodings by region, then layer
  expect(
    report.encodings.map((encoding) => [encoding.region, encoding.layer, encoding.setting]),
  ).toEqual([
    ["fixture-land", "outdoor", "webp q80 effort 6"],
    ["fixture-land", "regional", "webp q80 effort 6"],
  ]);
  expect(report.encodings.every((encoding) => encoding.bytes > 0)).toBe(true);
});

test("the tile stage fills a gap left by a blank painted level and keeps the minimap grid", async () => {
  const maps = "gameplay/gui_new/maps/fixture_land";
  const root = fixtureGame(undefined, [
    pinsPart,
    {
      ...tilesPart,
      resources: tilesPart.resources.map((resource) => ({
        ...resource,
        bytes: new TextEncoder().encode(MAP_SETTINGS_TEXT.replace(";0;1;<jpg>", ";0;2;<jpg>")),
      })),
      textures: [
        ...tilesPart.textures.filter(({ path }) => !path.includes("/level1/")),
        texture(`${maps}/level1/tile0x0.jpg`, CLEAR),
        texture(`${maps}/level2/tile3x0.jpg`, YELLOW),
      ],
    },
  ]);
  const target = emptyDir();
  await runExtract({ gameRoot: root, out: target, detailRegions: ["fixture-land"] });
  const { manifest, regionDir } = loadAtlas(target);
  const [painted, outdoor] = manifest.layers;
  expect(outdoor).toEqual(data.manifest.layers[1]);
  expect(painted).toMatchObject({
    resolutions: [8, 4, 2],
    levels: [
      { z: 0, minX: 0, minY: 0 },
      { z: 1, minX: 1, minY: 1 },
      { z: 2, minX: 3, minY: 3 },
    ],
  });
  if (painted?._tag !== "Available") throw new Error("Missing painted map");
  expect(existsSync(tileFile(regionDir, painted, 1, 1, 1))).toBe(true);
});

test("a region outside the detail list gets its bounds but no tiles", async () => {
  const bare = emptyDir();
  await runExtract({ gameRoot, out: bare, detailRegions: [] });
  const { manifest, regionDir, coverage } = loadAtlas(bare);
  expect(manifest.bounds).toEqual({ minX: -256, minY: -256, maxX: 256, maxY: 256 });
  expect(manifest.layers).toEqual([
    { _tag: "Unavailable", kind: "regional", reason: "not-extracted" },
    { _tag: "Unavailable", kind: "outdoor", reason: "not-extracted" },
  ]);
  expect(manifest.controlPoints).toEqual([]);
  expect(existsSync(join(regionDir, "tiles"))).toBe(false);
  expect(sourceRow(coverage, "outdoor-tiles", "fixture-land")).toMatchObject({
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

test("tile files that give no plan are skipped as outside every grid", async () => {
  const root = fixtureGame(undefined, [
    pinsPart,
    {
      ...tilesPart,
      textures: [
        // Level 3 is above the table's maximum level 1; cell 2 is outside a grid of 2 × 2.
        texture("gameplay/gui_new/maps/fixture_land/level3/tile0x0.jpg", YELLOW),
        texture("gameplay/gui_new/maps/fixture_land/level1/tile2x0.jpg", YELLOW),
        texture("gameplay/gui_new/minimaps/fixture_land/tile2x0.jpg", YELLOW),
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
  expect(sourceRow(coverage, "regional-tiles", "fixture-land")).toEqual({
    family: "regional-tiles",
    region: "fixture-land",
    found: 2,
    emitted: 0,
    skipped: [{ reason: "no-tile-in-grid", count: 2 }],
  });
  expect(sourceRow(coverage, "outdoor-tiles", "fixture-land")).toEqual({
    family: "outdoor-tiles",
    region: "fixture-land",
    found: 1,
    emitted: 0,
    skipped: [{ reason: "no-tile-in-grid", count: 1 }],
  });
});

test("a blank level cannot hide a tile of the wrong size", async () => {
  const path = "gameplay/gui_new/maps/fixture_land/level0/tile0x0.jpg";
  const tile = { ...texture(path, CLEAR), width: 32, height: 32, rgba: image(CLEAR, CLEAR, 32) };
  const root = fixtureGame(undefined, [pinsPart, { ...tilesPart, textures: [tile] }]);
  await expect(
    runExtract({ gameRoot: root, out: emptyDir(), detailRegions: ["fixture-land"] }),
  ).rejects.toMatchObject({ _tag: "CorruptInput", file: path });
});

test("a painted level that is all black is not published, so the next level is the coarsest", async () => {
  const blackLevel0 = texture(
    "gameplay/gui_new/maps/fixture_land/level0/tile0x0.jpg",
    [0, 0, 0, 255],
  );
  const root = fixtureGame(undefined, [
    pinsPart,
    {
      ...tilesPart,
      textures: tilesPart.textures.map((fixture) =>
        fixture.path === blackLevel0.path ? blackLevel0 : fixture,
      ),
    },
  ]);
  const target = emptyDir();
  await runExtract({ gameRoot: root, out: target, detailRegions: ["fixture-land"] });
  const { manifest, regionDir, coverage } = loadAtlas(target);
  const [regional, outdoor] = manifest.layers;
  expect(regional).toMatchObject({
    _tag: "Available",
    resolutions: [4],
    levels: [{ z: 0, minX: 0, maxX: 1, minY: 0, maxY: 1, absent: [{ x: 1, y: 0 }] }],
  });
  expect(outdoor).toMatchObject({ _tag: "Available", resolutions: [8, 4] });
  if (regional?._tag !== "Available") throw new Error("no regional layer");
  expect(existsSync(tileFile(regionDir, regional, 0, 0, 0))).toBe(true);
  expect(existsSync(tileFile(regionDir, regional, 1, 0, 0))).toBe(false);
  expect(sourceRow(coverage, "regional-tiles", "fixture-land")).toMatchObject({
    found: 4,
    emitted: 3,
    skipped: [{ reason: "blank-level", count: 1 }],
  });
});

test("a region without map settings skips its tile files and gets a box around its features", async () => {
  const root = fixtureGame(undefined, [pinsPart, { ...tilesPart, resources: [] }]);
  const target = emptyDir();
  await runExtract({ gameRoot: root, out: target, detailRegions: ["fixture-land"] });
  const { manifest, coverage } = loadAtlas(target);
  // The pins lie from (-108, -190) to (100, 50).
  expect(manifest.bounds).toEqual({ minX: -109, minY: -191, maxX: 101, maxY: 51 });
  expect(manifest.layers).toEqual([
    { _tag: "Unavailable", kind: "regional", reason: "not-in-build" },
    { _tag: "Unavailable", kind: "outdoor", reason: "not-in-build" },
  ]);
  expect(manifest.controlPoints).toEqual([]);
  for (const family of ["regional-tiles", "outdoor-tiles"]) {
    expect(sourceRow(coverage, family, "fixture-land")).toMatchObject({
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
  // Without settings the interior stage has no scale, so it writes nothing.
  expect(coverage.unresolved).toContainEqual({
    kind: "interior-scale",
    reference: "fixture_land",
    reason: "no map settings; interiors not extracted",
  });
  expect("interiors" in manifest.files).toBe(false);
});

test.each(["velen-novigrad", "white-orchard"])(
  "%s publishes its layers with the origin moved back by its artwork offset",
  async (id) => {
    await withStageContext({}, async (context) => {
      const [plain] = discoverRegions(context.game);
      const build = (region: RegionSource) =>
        buildRegionTiles(
          context,
          region,
          join(context.dataDir, "regions", region.id),
          data.features.features,
          true,
        );
      const before = await build(plain!);
      // The fixture's tiles under the id of a region whose artwork the roofs put west and north of its buildings.
      const moved = await build({ ...plain!, id: Schema.decodeSync(RegionId)(id) });
      const offsetOf = (kind: "outdoor" | "regional") => {
        const offset = artworkOffsetOf(id, kind);
        if (offset === undefined) throw new Error(`${id} has no ${kind} artwork offset`);
        return offset;
      };
      const origin = (tiles: typeof before, kind: string) =>
        tiles.layers.flatMap((layer) =>
          layer._tag === "Available" && layer.kind === kind ? [layer.origin] : [],
        )[0];
      for (const kind of ["outdoor", "regional"] as const) {
        const offset = offsetOf(kind);
        expect(origin(moved, kind)).toEqual({ x: -256 - offset.east, y: 256 - offset.north });
      }
      // The fixture's minimap has 4 m per pixel.
      const pixel = (tiles: typeof before) =>
        tiles.controlPoints.find((point) => point.layer === "outdoor")!.pixel;
      const outdoor = offsetOf("outdoor");
      expect(pixel(moved).x).toBeCloseTo(pixel(before).x + outdoor.east / 4, 6);
      expect(pixel(moved).y).toBeCloseTo(pixel(before).y - outdoor.north / 4, 6);
    });
  },
);

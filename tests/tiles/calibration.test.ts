import { expect, test } from "vitest";
import { layerPixel } from "../../src/map/layer-pixel.ts";
import type { MapSettings } from "../../tools/extract/map-settings.ts";
import {
  artworkOffsetOf,
  boundsOf,
  type GameTile,
  onWorld,
  parseTilePath,
  planOutdoor,
  planRegional,
  withoutBlankLevels,
  withScreenLevel,
} from "../../tools/tiles/calibration.ts";

const VELEN: MapSettings = {
  worldSize: 8625,
  tileCount: 46,
  minimapTextureSize: 512,
  interiorTextureSize: 2048,
  mapTextureSize: 1024,
  minLod: 2,
  maxLod: 4,
  visible: { minX: -500, maxX: 910, minY: -510, maxY: 785 },
};
const DOWNWARREN = { x: 1446.2646484375, y: -328.7046813964844 };
const regional = (level: number, x: number, y: number): GameTile => ({
  kind: "regional",
  level,
  x,
  y,
  path: `level${level}/tile${x}x${y}.jpg`,
});
const outdoor = (x: number, y: number): GameTile => ({
  kind: "outdoor",
  level: 0,
  x,
  y,
  path: `tile${x}x${y}.jpg`,
});

test("tile paths are recognised for one world, with or without an expansion prefix", () => {
  expect(parseTilePath("gameplay/gui_new/maps/novigrad/level4/tile15x14.jpg", "novigrad")).toEqual({
    kind: "regional",
    level: 4,
    x: 15,
    y: 14,
    path: "gameplay/gui_new/maps/novigrad/level4/tile15x14.jpg",
  });
  expect(
    parseTilePath("dlc/bob/data/gameplay/gui_new/minimaps/bob/tile7x24.jpg", "bob"),
  ).toMatchObject({ kind: "outdoor", level: 0, x: 7, y: 24 });
  expect(parseTilePath("gameplay/gui_new/maps/spiral/level2/tile1x-1.jpg", "spiral")).toMatchObject(
    { x: 1, y: -1 },
  );
  expect(
    parseTilePath("gameplay/gui_new/maps/novigrad/level4/tile15x14.jpg", "bob"),
  ).toBeUndefined();
  expect(parseTilePath("gameplay/gui_new/maps/novigrad/tile1x1.jpg", "novigrad")).toBeUndefined();
  expect(
    parseTilePath("gameplay/gui_new/minimaps/novigrad/level2/tile1x1.jpg", "novigrad"),
  ).toBeUndefined();
  expect(parseTilePath("gameplay/gui_new/interiors/novigrad_cave.png", "novigrad")).toBeUndefined();
  expect(
    parseTilePath("xgameplay/gui_new/maps/novigrad/level4/tile1x1.jpg", "novigrad"),
  ).toBeUndefined();
});

test("the bounds are the visibility rectangle in metres, inside the world square", () => {
  expect(boundsOf(VELEN)).toEqual({
    minX: -2105.712890625,
    minY: -2147.8271484375,
    maxX: 3832.3974609375,
    maxY: 3305.96923828125,
  });
  expect(
    boundsOf({ ...VELEN, visible: { minX: -4000, maxX: 4000, minY: -1024, maxY: 1024 } }),
  ).toEqual({
    minX: -4312.5,
    minY: -4312.5,
    maxX: 4312.5,
    maxY: 4312.5,
  });
});

test("the painted map keeps only the levels the game has and counts rows from the north", () => {
  const tiles = [
    regional(4, 15, 14),
    regional(0, 0, 0),
    regional(2, 1, 1),
    regional(2, 3, 3),
    regional(4, 5, 4),
    regional(2, 1, -1),
    regional(1, 0, 0),
    outdoor(18, 15),
  ];
  expect(planRegional(VELEN, tiles)).toEqual({
    kind: "regional",
    tileSize: 1024,
    origin: { x: -4312.5, y: 4312.5 },
    resolutions: [8.4228515625, 2.105712890625, 0.52642822265625],
    tiles: [
      { z: 0, x: 0, y: 0, path: "level0/tile0x0.jpg" },
      { z: 1, x: 1, y: 2, path: "level2/tile1x1.jpg" },
      { z: 1, x: 3, y: 0, path: "level2/tile3x3.jpg" },
      { z: 2, x: 5, y: 11, path: "level4/tile5x4.jpg" },
      { z: 2, x: 15, y: 1, path: "level4/tile15x14.jpg" },
    ],
    outsideGrid: 1,
    outsideLods: 1,
  });
  expect(planRegional(VELEN, [outdoor(18, 15)])).toBeUndefined();
});

test("a level in the LOD range whose tiles are all outside its grid is not published, and they count as outside the grid", () => {
  expect(planRegional(VELEN, [regional(0, 0, 0), regional(3, 8, 0)])).toMatchObject({
    resolutions: [8.4228515625],
    tiles: [{ z: 0, x: 0, y: 0, path: "level0/tile0x0.jpg" }],
    outsideGrid: 1,
    outsideLods: 0,
  });
});

test("the minimap is one level, with coarser levels up to the one tile that holds every tile", () => {
  const plan = planOutdoor(VELEN, [
    outdoor(43, 41),
    outdoor(18, 15),
    outdoor(46, 0),
    regional(4, 5, 4),
  ]);
  expect(plan?.resolutions).toEqual([
    23.4375, 11.71875, 5.859375, 2.9296875, 1.46484375, 0.732421875, 0.3662109375,
  ]);
  expect(plan?.tiles).toEqual([
    { z: 6, x: 18, y: 30, path: "tile18x15.jpg" },
    { z: 6, x: 43, y: 4, path: "tile43x41.jpg" },
  ]);
  expect(plan).toMatchObject({
    kind: "outdoor",
    tileSize: 512,
    origin: { x: -4312.5, y: 4312.5 },
    outsideGrid: 1,
    outsideLods: 0,
  });
  expect(planOutdoor(VELEN, [outdoor(7, 7)])?.resolutions).toEqual([0.3662109375]);
  expect(planOutdoor(VELEN, [])).toBeUndefined();
});

test("a world point lands on the pixel the calibration section lists", () => {
  const painted = planRegional(VELEN, [regional(0, 0, 0), regional(4, 5, 4)])!;
  const minimap = planOutdoor(VELEN, [outdoor(18, 15), outdoor(43, 41)])!;
  expect(layerPixel(painted, DOWNWARREN).x).toBeCloseTo(10939.316, 3);
  expect(layerPixel(painted, DOWNWARREN).y).toBeCloseTo(8816.406, 3);
  expect(layerPixel(minimap, DOWNWARREN).x).toBeCloseTo(15725.267, 3);
  expect(layerPixel(minimap, DOWNWARREN).y).toBeCloseTo(12673.583, 3);
  expect(layerPixel(painted, { x: -4312.5, y: 4312.5 })).toEqual({ x: 0, y: 0 });
});

test("a layer whose artwork stands off the world has its origin moved back, and a pixel lands on the world point it shows", () => {
  const plan = planOutdoor(VELEN, [outdoor(18, 15)]);
  if (plan === undefined) throw new Error("Expected a plan");
  const offset = artworkOffsetOf("velen-novigrad", "outdoor");
  expect(offset).toEqual({ east: -1.88, north: 1.78 });
  const moved = onWorld(plan, offset);
  expect(moved.origin).toEqual({ x: -4312.5 + 1.88, y: 4312.5 - 1.78 });
  // A roof the artwork draws 1.88 m west and 1.78 m north of its building now has the building's pixel.
  const building = { x: 120, y: -40 };
  const roof = { x: building.x - 1.88, y: building.y + 1.78 };
  const before = layerPixel(plan, roof);
  const after = layerPixel(moved, building);
  expect(after.x).toBeCloseTo(before.x, 9);
  expect(after.y).toBeCloseTo(before.y, 9);
  expect(onWorld(plan, artworkOffsetOf("skellige", "outdoor"))).toEqual({
    ...plan,
    origin: { x: -4312.5, y: 4312.5 },
  });
});

test("a level whose every tile is blank is left out and the finer levels move up", () => {
  const plan = planRegional(VELEN, [
    regional(0, 0, 0),
    regional(2, 1, 1),
    regional(2, 2, 1),
    regional(3, 2, 2),
  ])!;
  const blank = new Set(["level0/tile0x0.jpg", "level2/tile1x1.jpg"]);
  const { plan: kept, blankTiles } = withoutBlankLevels(plan, (path) => blank.has(path));
  expect(blankTiles).toBe(1);
  expect(kept?.resolutions).toEqual(plan.resolutions.slice(1));
  expect(kept?.tiles.map(({ z, path }) => [z, path])).toEqual([
    [0, "level2/tile1x1.jpg"],
    [0, "level2/tile2x1.jpg"],
    [1, "level3/tile2x2.jpg"],
  ]);
  expect(withoutBlankLevels(plan, () => false)).toEqual({ plan, blankTiles: 0 });
  expect(withoutBlankLevels(plan, () => true)).toEqual({ plan: undefined, blankTiles: 4 });
});

test("the minimap's levels built by halving have no tile of their own and are kept", () => {
  const plan = planOutdoor(VELEN, [outdoor(20, 10), outdoor(21, 10)])!;
  expect(withoutBlankLevels(plan, () => false).plan).toBe(plan);
  expect(withoutBlankLevels(plan, (path) => path === "tile20x10.jpg").plan).toBe(plan);
});

test("a painted map whose first two levels are four times apart gets a level between them without tiles", () => {
  const plan = planRegional(VELEN, [regional(0, 0, 0), regional(2, 1, 1), regional(3, 2, 2)])!;
  expect(withScreenLevel(plan)).toEqual({
    ...plan,
    resolutions: [8.4228515625, 4.21142578125, 2.105712890625, 1.0528564453125],
    tiles: [
      { z: 0, x: 0, y: 0, path: "level0/tile0x0.jpg" },
      { z: 2, x: 1, y: 2, path: "level2/tile1x1.jpg" },
      { z: 3, x: 2, y: 5, path: "level3/tile2x2.jpg" },
    ],
  });
  // Skellige and White Orchard have level 1, Spiral and Vizima one level: nothing to add.
  const twice = planRegional({ ...VELEN, minLod: 1 }, [
    regional(0, 0, 0),
    regional(1, 0, 0),
    regional(2, 1, 1),
  ])!;
  expect(withScreenLevel(twice)).toBe(twice);
  const single = planRegional(VELEN, [regional(3, 2, 2)])!;
  expect(withScreenLevel(single)).toBe(single);
});

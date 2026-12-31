import { Schema } from "effect";
import { expect, test } from "vitest";
import { RegionManifest, WorldPoint } from "../../src/data/schema.ts";
import {
  availableLayers,
  baseMap,
  coverResolution,
  fitFor,
  layerExtent,
  projectionFor,
  sceneZoomLevels,
  tileGridFor,
  tileUrl,
  viewExtent,
  viewLimits,
  zoomLevels,
  zoomOutLimit,
} from "../../src/map/region.ts";

const PAINTED = {
  _tag: "Available",
  kind: "regional",
  urlTemplate: "tiles/regional-0123456789abcdef/{z}/{x}/{y}.webp",
  tileSize: 1024,
  origin: { x: -4312.5, y: 4312.5 },
  resolutions: [8.4228515625, 2.105712890625, 1.0528564453125, 0.52642822265625],
  levels: [
    { z: 0, minX: 0, maxX: 0, minY: 0, maxY: 0, absent: [] },
    { z: 1, minX: 1, maxX: 3, minY: 0, maxY: 2, absent: [] },
    { z: 2, minX: 2, maxX: 7, minY: 0, maxY: 5, absent: [] },
    { z: 3, minX: 5, maxX: 15, minY: 1, maxY: 11, absent: [{ x: 5, y: 1 }] },
  ],
};
const MINIMAP = {
  _tag: "Available",
  kind: "outdoor",
  urlTemplate: "tiles/outdoor-fedcba9876543210/{z}/{x}/{y}.webp",
  tileSize: 512,
  origin: { x: -4312.5, y: 4312.5 },
  resolutions: [23.4375, 11.71875, 5.859375, 2.9296875, 1.46484375, 0.732421875, 0.3662109375],
  levels: [{ z: 6, minX: 18, maxX: 43, minY: 4, maxY: 30, absent: [] }],
};
const manifestOf = (
  layers: ReadonlyArray<unknown>,
  bounds = {
    minX: -2105.712890625,
    minY: -2147.8271484375,
    maxX: 3832.3974609375,
    maxY: 3305.96923828125,
  },
): RegionManifest =>
  Schema.decodeUnknownSync(RegionManifest)({
    id: "velen-novigrad",
    gameWorld: "novigrad",
    bounds,
    layers,
    controlPoints: [],
    files: { features: "features.0000000000000000.json" },
  });
const MANIFEST = manifestOf([PAINTED, MINIMAP]);
const painted = availableLayers(MANIFEST)[0]!;
const minimap = availableLayers(MANIFEST)[1]!;
const world = (x: number, y: number): WorldPoint => Schema.decodeSync(WorldPoint)({ x, y });
const DOWNWARREN = world(1446.2646484375, -328.7046813964844);
const BASE = "/data/regions/velen-novigrad/";

test("one base map: the regional art, and the minimap over it below the art's finest resolution where it is finer", () => {
  // Velen: the minimap's 0.366 m per pixel is finer than the art's 0.526
  expect(baseMap(MANIFEST)).toEqual({
    base: painted,
    detail: { layer: minimap, below: 0.52642822265625 },
  });
  // Skellige, Toussaint and four more: a minimap as fine as the art adds nothing and is not drawn
  const asFine = manifestOf([PAINTED, { ...MINIMAP, resolutions: [2.1, 1.05, 0.52642822265625] }]);
  expect(baseMap(asFine)?.detail).toBeUndefined();
  const outdoorOnly = manifestOf([
    { _tag: "Unavailable", kind: "regional", reason: "not-in-build" },
    MINIMAP,
  ]);
  expect(baseMap(outdoorOnly)).toEqual({
    base: availableLayers(outdoorOnly)[0],
    detail: undefined,
  });
  expect(
    baseMap(
      manifestOf([
        { _tag: "Unavailable", kind: "regional", reason: "not-extracted" },
        { _tag: "Unavailable", kind: "outdoor", reason: "not-extracted" },
      ]),
    ),
  ).toBeUndefined();
});

test("the tile grid finds the same ground on a layer with a missing level and on the minimap", () => {
  const point = [DOWNWARREN.x, DOWNWARREN.y];
  expect(tileGridFor(painted).getTileCoordForCoordAndZ(point, 3)).toEqual([3, 10, 8]);
  expect(tileGridFor(painted).getTileCoordForCoordAndZ(point, 1)).toEqual([1, 2, 2]);
  expect(tileGridFor(painted).getTileCoordForCoordAndZ(point, 0)).toEqual([0, 0, 0]);
  expect(tileGridFor(painted).getResolutions()).toEqual(PAINTED.resolutions);
  expect(tileGridFor(minimap).getTileCoordForCoordAndZ(point, 6)).toEqual([6, 30, 24]);
  expect(tileGridFor(minimap).getTileCoordForCoordAndZ(point, 0)).toEqual([0, 0, 0]);
});

test("the tile grid picks the level by device pixels, at most two per CSS pixel", () => {
  // The painted map with the level the extractor adds between the game's first two.
  const screen = availableLayers(
    manifestOf([
      {
        ...PAINTED,
        resolutions: [8.4228515625, 4.21142578125, 2.105712890625, 1.0528564453125],
        levels: [
          { z: 0, minX: 0, maxX: 0, minY: 0, maxY: 0, absent: [] },
          { z: 1, minX: 0, maxX: 1, minY: 0, maxY: 1, absent: [] },
          { z: 2, minX: 1, maxX: 3, minY: 0, maxY: 2, absent: [] },
          { z: 3, minX: 2, maxX: 7, minY: 0, maxY: 5, absent: [] },
        ],
      },
    ]),
  )[0]!;
  // Velen-Novigrad's default view on a 1440 × 900 window.
  const view = 4.12;
  const levelAt = (layer: typeof screen, resolution: number, ratio: number) =>
    tileGridFor(layer, false, () => ratio).getZForResolution(resolution);
  expect([1, 1.5, 2, 3].map((ratio) => levelAt(screen, view, ratio))).toEqual([1, 2, 2, 2]);
  expect([1, 1.5, 2, 3].map((ratio) => levelAt(screen, 8.4, ratio))).toEqual([0, 1, 1, 1]);
  expect([1, 1.5, 2, 3].map((ratio) => levelAt(screen, 1.05, ratio))).toEqual([3, 3, 3, 3]);
  const grid = tileGridFor(screen, false, () => 1.25);
  const midpoint = ((grid.getResolution(1) + grid.getResolution(2)) / 2) * 1.25;
  expect(grid.getZForResolution(midpoint + 0.0001)).toBe(1);
  expect(grid.getZForResolution(midpoint)).toBe(2);
  expect(grid.getZForResolution(midpoint, 1)).toBe(1);
  expect(grid.getZForResolution(midpoint, -1)).toBe(2);
  expect(grid.getZForResolution(grid.getResolution(1) * 1.25)).toBe(1);
  expect(levelAt(screen, 7, 2.5)).toBe(1);
  // The minimap's 512 px tiles follow the same rule.
  expect([1, 1.5, 2, 3].map((ratio) => levelAt(minimap, 1.46, ratio))).toEqual([4, 5, 5, 5]);
  expect([1, 1.5, 2, 3].map((ratio) => levelAt(minimap, 0.37, ratio))).toEqual([6, 6, 6, 6]);
  // A zoomed-out browser draws fewer pixels than CSS pixels and takes a coarser level.
  expect(levelAt(screen, view, 0.5)).toBe(0);
  // The overview has one level whatever the screen.
  expect(tileGridFor(screen, true, () => 3).getZForResolution(view)).toBe(0);
  // A tile's coordinates do not depend on the screen.
  const point = [DOWNWARREN.x, DOWNWARREN.y];
  expect(tileGridFor(screen, false, () => 2).getTileCoordForCoordAndZ(point, 2)).toEqual([2, 2, 2]);
});

test("a tile URL exists only inside a level's range and outside its absent list", () => {
  expect(tileUrl(painted, BASE, 3, 10, 8)).toBe(
    "/data/regions/velen-novigrad/tiles/regional-0123456789abcdef/3/10/8.webp",
  );
  expect(tileUrl(painted, BASE, 3, 5, 1)).toBeUndefined(); // absent
  expect(tileUrl(painted, BASE, 3, 4, 8)).toBeUndefined(); // west of the range: the artwork does not start at the grid's origin
  expect(tileUrl(painted, BASE, 3, 10, 0)).toBeUndefined(); // north of the range
  expect(tileUrl(painted, BASE, 3, 16, 8)).toBeUndefined();
  expect(tileUrl(painted, BASE, 3, 10, 12)).toBeUndefined();
  expect(tileUrl(painted, BASE, 4, 0, 0)).toBeUndefined(); // no such level
  expect(tileUrl(minimap, BASE, 5, 9, 2)).toBeUndefined(); // a level this manifest does not list
  expect(tileUrl(painted, BASE, 0, -1, 0)).toBeUndefined();
  expect(tileUrl(minimap, BASE, 6, 18, 4)).toBe(
    "/data/regions/velen-novigrad/tiles/outdoor-fedcba9876543210/6/18/4.webp",
  );
  expect(tileUrl(minimap, BASE, 6, 43, 30)).toBeDefined();
  const empty = {
    ...PAINTED,
    levels: [{ z: 0, minX: 0, maxX: -1, minY: 0, maxY: -1, absent: [] }],
  };
  expect(tileUrl(availableLayers(manifestOf([empty]))[0]!, BASE, 0, 0, 0)).toBeUndefined();
});

test("a layer with one resolution has a one-level grid, zoom limits from that resolution and tiles only at z = 0", () => {
  // the painted map of a region whose table lists only one level
  const single = availableLayers(
    manifestOf([
      {
        ...PAINTED,
        resolutions: [2.105712890625],
        levels: [{ z: 0, minX: 1, maxX: 3, minY: 0, maxY: 2, absent: [{ x: 2, y: 1 }] }],
      },
    ]),
  )[0]!;
  expect(tileGridFor(single).getResolutions()).toEqual([2.105712890625]);
  expect(tileGridFor(single).getMinZoom()).toBe(0);
  expect(tileGridFor(single).getMaxZoom()).toBe(0);
  expect(viewLimits(manifestOf([single]))).toEqual({
    minResolution: 0.52642822265625,
    maxResolution: 2.105712890625,
  });
  expect(tileUrl(single, BASE, 0, 1, 0)).toBe(
    "/data/regions/velen-novigrad/tiles/regional-0123456789abcdef/0/1/0.webp",
  );
  expect(tileUrl(single, BASE, 0, 2, 1)).toBeUndefined(); // absent
  expect(tileUrl(single, BASE, 1, 1, 0)).toBeUndefined(); // no level 1
});

test("the projection and the zoom limits come from the manifest", () => {
  const projection = projectionFor(MANIFEST);
  expect(projection.getCode()).toBe("atlas:velen-novigrad");
  expect(projection.getUnits()).toBe("m");
  expect(projection.getExtent()).toEqual([
    -2105.712890625, -2147.8271484375, 3832.3974609375, 3305.96923828125,
  ]);
  const none = manifestOf(
    [
      { _tag: "Unavailable", kind: "regional", reason: "not-extracted" },
      { _tag: "Unavailable", kind: "outdoor", reason: "not-extracted" },
    ],
    { minX: -256, minY: -128, maxX: 256, maxY: 128 },
  );
  // the minimap's 0.366 enlarged four times: Velen's floor plans' own 0.0916 m per pixel
  expect(viewLimits(MANIFEST)).toEqual({ minResolution: 0.091552734375, maxResolution: 23.4375 });
  expect(viewLimits(none)).toEqual({ minResolution: 0.015625, maxResolution: 1 });
});

test("the view's extent is the bounds, each side grown to at least 512 m around their centre", () => {
  const NO_ARTWORK = [
    { _tag: "Unavailable", kind: "regional", reason: "not-extracted" },
    { _tag: "Unavailable", kind: "outdoor", reason: "not-extracted" },
  ];
  expect(viewExtent(MANIFEST)).toEqual([
    -2105.712890625, -2147.8271484375, 3832.3974609375, 3305.96923828125,
  ]);
  // a point: zero width and zero height
  const point = manifestOf(NO_ARTWORK, { minX: 100, minY: 50, maxX: 100, maxY: 50 });
  expect(viewExtent(point)).toEqual([-156, -206, 356, 306]);
  // zero height only, and a narrow strip: only the short side grows
  expect(viewExtent(manifestOf(NO_ARTWORK, { minX: -1000, minY: 7, maxX: 1000, maxY: 7 }))).toEqual(
    [-1000, -249, 1000, 263],
  );
  expect(viewExtent(manifestOf(NO_ARTWORK, { minX: 0, minY: 0, maxX: 100, maxY: 2000 }))).toEqual([
    -206, 0, 306, 2000,
  ]);
  // the base layers are clipped to bounds with area, and take the grown extent of bounds without
  const narrow = manifestOf(NO_ARTWORK, { minX: -200, minY: -100, maxX: 200, maxY: 100 });
  expect(viewExtent(narrow)).toEqual([-256, -256, 256, 256]);
  expect(layerExtent(narrow)).toEqual([-200, -100, 200, 100]);
  expect(layerExtent(point)).toEqual([-156, -206, 356, 306]);
  // the projection, the fallback limits and a region with artwork use the same extent
  expect(projectionFor(point).getExtent()).toEqual([-156, -206, 356, 306]);
  expect(viewLimits(point)).toEqual({ minResolution: 0.015625, maxResolution: 1 });
  const pointWithArtwork = manifestOf([PAINTED], { minX: 100, minY: 50, maxX: 100, maxY: 50 });
  expect(viewExtent(pointWithArtwork)).toEqual([-156, -206, 356, 306]);
  expect(viewLimits(pointWithArtwork)).toEqual({
    minResolution: 0.1316070556640625,
    maxResolution: 8.4228515625,
  });
});

test("the cover resolution fills the map on both axes", () => {
  // 2000 × 1000 m in 1000 × 800 px: 2 m per pixel across, 1.25 m per pixel down; cover takes the finer
  expect(coverResolution([0, 0, 2000, 1000], [1000, 800])).toBe(1.25);
  expect(coverResolution([0, 0, 1000, 2000], [1000, 800])).toBe(1);
});

test("a region covers the map unless that enlarges its finest artwork past its own pixels", () => {
  // Velen's 5938 × 5454 m at 1920 × 860 px: about 3.09 m per pixel, coarser than the finest 0.366
  expect(fitFor(MANIFEST, [1920, 860])).toBe("cover");
  expect(fitFor(MANIFEST, [390, 523])).toBe("cover");
  // 5938 m across 16,300 px would be 0.364 m per pixel, finer than the minimap's 0.366
  expect(fitFor(MANIFEST, [16_300, 16_300])).toBe("contain");
  const none = manifestOf([
    { _tag: "Unavailable", kind: "regional", reason: "not-extracted" },
    { _tag: "Unavailable", kind: "outdoor", reason: "not-extracted" },
  ]);
  expect(fitFor(none, [1920, 860])).toBe("contain");
});

test("the zoom-out limit is cover where the region covers, capped at the coarsest artwork", () => {
  const { maxResolution } = viewLimits(MANIFEST);
  const extent = viewExtent(MANIFEST);
  expect(zoomOutLimit(MANIFEST, [1920, 860])).toBe(coverResolution(extent, [1920, 860]));
  // a phone's cover is coarser than the coarsest artwork
  expect(zoomOutLimit(MANIFEST, [100, 100])).toBe(maxResolution);
  expect(zoomOutLimit(MANIFEST, [16_300, 16_300])).toBe(maxResolution);
});

test("a collapsed map keeps a finite zoom limit until both dimensions return", () => {
  const { maxResolution } = viewLimits(MANIFEST);
  expect(zoomOutLimit(MANIFEST, [16_300, 0])).toBe(maxResolution);
  expect(zoomOutLimit(MANIFEST, [0, 16_300])).toBe(maxResolution);
});

test("a contained region zooms out until it fits whole, even past its coarsest artwork", () => {
  // Vizima's 450 m square with only its 0.2197 m per pixel level
  const vizima = manifestOf(
    [
      {
        ...PAINTED,
        origin: { x: -1800, y: 1800 },
        resolutions: [0.2197265625],
        levels: [{ z: 0, minX: 7, maxX: 8, minY: 7, maxY: 8, absent: [] }],
      },
    ],
    { minX: -225, minY: -225, maxX: 225, maxY: 225 },
  );
  expect(fitFor(vizima, [2560, 1440])).toBe("contain");
  // the view extent, which the default view fits, grows the 450 m to 512 m
  expect(zoomOutLimit(vizima, [2560, 1440])).toBe(512 / 1440);
  // covering, the coarsest artwork still wins over a coarser cover
  expect(fitFor(vizima, [1920, 1080])).toBe("cover");
  expect(zoomOutLimit(vizima, [1920, 1080])).toBe(0.2197265625);
});

test("zoom levels run from the limit to the finest view, every step at least √2", () => {
  // White Orchard, Velen, Skellige and Kaer Morhen at 1920 × 860, then a sweep of limits
  const limits = [0.9787 / 0.244140625, 1.056 * 4, 1.067 * 8, 1.146 * 2];
  for (let limit = 2; limit < 64; limit *= 1.037) limits.push(limit);
  for (const limit of limits) {
    const levels = zoomLevels(1, limit);
    expect(levels[0]).toBe(limit);
    expect(levels.at(-1)).toBe(1);
    for (let at = 1; at < levels.length; at += 1) {
      expect(
        levels[at - 1]! / levels[at]!,
        `step ${at} of ${levels.join(", ")}`,
      ).toBeGreaterThanOrEqual(Math.SQRT2);
    }
  }
  // past the first step the levels are the powers of two over the finest view
  expect(zoomLevels(1, 5)).toEqual([5, 2, 1]);
  expect(zoomLevels(1, 6)).toEqual([6, 4, 2, 1]);
  expect(zoomLevels(2, 8)).toEqual([8, 4, 2]);
});

test("the 3D view zooms from the whole region to a single house on the 2D map's own steps", () => {
  const manifest = manifestOf([PAINTED, MINIMAP]);
  const levels = sceneZoomLevels(manifest, [1440, 900]);
  const [west, south, east, north] = viewExtent(manifest);
  expect(levels).toEqual(levels.toSorted((one, other) => other - one));
  expect(levels[0]! * 1440).toBeGreaterThan(east - west);
  expect(levels[0]! * 900).toBeGreaterThan(north - south);
  expect(levels.at(-1)).toBeLessThanOrEqual(0.03);
  const { minResolution } = viewLimits(manifest);
  expect(Math.log2(minResolution / levels.at(-1)!) % 1).toBe(0);
});

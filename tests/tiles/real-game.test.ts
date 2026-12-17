import { beforeAll, describe, expect, test } from "vitest";
import type {
  ControlPoint,
  CoverageReport,
  LayerKind,
  RegionManifest,
  TileLayer,
} from "../../src/data/schema.ts";
import { gamePaths } from "../../tools/extract/game.ts";
import { runExtract } from "../../tools/extract/run.ts";
import { type TextureCache, openTextureCache } from "../../tools/extract/textures.ts";
import { artworkOffsetOf } from "../../tools/tiles/calibration.ts";
import { decodeWebp, emptyDir, loadAtlas, sourceRow, tileFile } from "../extraction/helpers.ts";

const root = process.env["ATLAS_GAME_ROOT"];
const REGION = "velen-novigrad";

type AvailableLayer = Extract<TileLayer, { readonly _tag: "Available" }>;

const VELEN_BOUNDS = {
  minX: -2105.712890625,
  minY: -2147.8271484375,
  maxX: 3832.3974609375,
  maxY: 3305.96923828125,
};

// name, held out, painted-map pixel, minimap pixel: data sources, "Control points on Velen and Novigrad",
// with the mosaic's first tile added back (painted: 5 × 1024 and 1 × 1024; minimap: 18 × 512 and 4 × 512)
const CONTROL: ReadonlyArray<readonly [string, boolean, number, number, number, number]> = [
  ["downwarren", false, 10939.316, 8816.406, 15725.267, 12673.583],
  ["crossroads_inn", false, 9170.486, 7142.414, 13182.573, 10267.22],
  ["temple_bridge_south", false, 9414.964, 4269.517, 13534.011, 6137.431],
  ["oxenfurt_west", false, 11433.782, 6476.252, 16436.062, 9309.612],
  ["mudwell", false, 8654.635, 10424.745, 12441.038, 14985.571],
  ["shipwreck_shore", false, 7050.052, 8315.047, 10134.45, 11952.88],
  ["demolished_mansion", false, 12731.894, 6297.001, 18302.097, 9051.939],
  ["gustfields_vinyards", false, 10038.643, 3393.952, 14430.549, 4878.806],
  ["marauders_bridge", false, 11135.997, 7552.082, 16007.996, 10856.118],
  ["popiels_tower", false, 8644.431, 9662.384, 12426.369, 13889.678],
  ["novigrad_garrison", true, 12778.317, 10047.095, 18368.831, 14442.7],
  ["ep1_arnskrone_castle", true, 13373.496, 4959.852, 19224.4, 7129.787],
  ["grassy_knoll_lighthouse", true, 8308.338, 5099.148, 11943.236, 7330.026],
  ["reef_fort", true, 7653.335, 6432.604, 11001.669, 9246.869],
];

// The artwork offset the tile stage applies to Velen (tools/tiles/artwork-offsets.json).
const offset = (kind: LayerKind) => artworkOffsetOf(REGION, kind) ?? { east: 0, north: 0 };
const shifted = (kind: LayerKind) => ({
  x: -4312.5 - offset(kind).east,
  y: 4312.5 - offset(kind).north,
});
const FINEST: Readonly<Record<LayerKind, number>> = {
  regional: 0.52642822265625,
  outdoor: 0.3662109375,
};
const moved = (kind: LayerKind, x: number, y: number) => ({
  x: x + offset(kind).east / FINEST[kind],
  y: y - offset(kind).north / FINEST[kind],
});

/** The side of the square compared around a control point. */
const CROP = 256;

describe.skipIf(root === undefined)("Velen's tiles from the installed game", () => {
  let regionDir = "";
  let manifest: RegionManifest;
  let report: CoverageReport;

  beforeAll(async () => {
    const out = emptyDir();
    await runExtract({ gameRoot: root!, out, detailRegions: [REGION] });
    ({ regionDir, manifest, coverage: report } = loadAtlas(out, REGION));
  }, 900_000);

  const layer = (kind: LayerKind): AvailableLayer => {
    const found = manifest.layers.find((candidate) => candidate.kind === kind);
    if (found?._tag !== "Available") {
      throw new Error(`the ${kind} layer is not available: ${JSON.stringify(found)}`);
    }
    return found;
  };

  const controlPoint = (name: string, kind: LayerKind): ControlPoint => {
    const found = manifest.controlPoints.find(
      (candidate) => candidate.name === name && candidate.layer === kind,
    );
    if (found === undefined) {
      throw new Error(`no control point ${name} on the ${kind} layer`);
    }
    return found;
  };

  const row = (family: string) => sourceRow(report, family, REGION);

  /**
   * The peak signal-to-noise ratio, in dB over R, G and B, between the
   * published tile and the game's own texture in `textures`, on the square of
   * `CROP` pixels around the control point `name`, moved inside the tile at
   * its edges.
   */
  const cropPsnr = async (
    textures: TextureCache,
    name: string,
    kind: LayerKind,
  ): Promise<number> => {
    const tiles = layer(kind);
    const point = controlPoint(name, kind);
    const size = tiles.tileSize;
    const z = tiles.resolutions.length - 1;
    const x = Math.floor(point.pixel.x / size);
    const y = Math.floor(point.pixel.y / size);
    const published = await decodeWebp(tileFile(regionDir, tiles, z, x, y));
    expect(published.width).toBe(size);
    // The game's files count Y from the south: 16 rows of painted level 4, 46 minimap rows.
    const original = textures.read(
      kind === "regional"
        ? `gameplay/gui_new/maps/novigrad/level4/tile${x}x${15 - y}.jpg`
        : `gameplay/gui_new/minimaps/novigrad/tile${x}x${45 - y}.jpg`,
    );
    expect(original.width).toBe(size);
    const start = (pixel: number, tile: number): number =>
      Math.min(Math.max(Math.floor(pixel - tile * size) - CROP / 2, 0), size - CROP);
    const left = start(point.pixel.x, x);
    const top = start(point.pixel.y, y);
    let squaredError = 0;
    for (let line = top; line < top + CROP; line++) {
      for (let column = left; column < left + CROP; column++) {
        const at = (line * size + column) * 4;
        for (let channel = 0; channel < 3; channel++) {
          const difference = published.rgba[at + channel]! - original.rgba[at + channel]!;
          squaredError += difference * difference;
        }
      }
    }
    return 10 * Math.log10(255 ** 2 / (squaredError / (CROP * CROP * 3)));
  };

  test("the painted map has the game's four levels and one built between the first two", () => {
    expect(manifest.bounds).toEqual(VELEN_BOUNDS);
    expect(layer("regional")).toMatchObject({
      tileSize: 1024,
      origin: shifted("regional"),
      resolutions: [8.4228515625, 4.21142578125, 2.105712890625, 1.0528564453125, 0.52642822265625],
      levels: [
        { z: 0, minX: 0, maxX: 0, minY: 0, maxY: 0, absent: [] },
        { z: 1, minX: 0, maxX: 1, minY: 0, maxY: 1, absent: [] },
        { z: 2, minX: 1, maxX: 3, minY: 0, maxY: 2, absent: [] },
        { z: 3, minX: 2, maxX: 7, minY: 0, maxY: 5, absent: [] },
        { z: 4, minX: 5, maxX: 15, minY: 1, maxY: 11, absent: [] },
      ],
    });
  });

  test("the minimap has seven levels, the finest one the game's own", () => {
    const outdoor = layer("outdoor");
    expect(outdoor).toMatchObject({ tileSize: 512, origin: shifted("outdoor") });
    expect(outdoor.resolutions).toEqual([
      23.4375, 11.71875, 5.859375, 2.9296875, 1.46484375, 0.732421875, 0.3662109375,
    ]);
    expect(
      outdoor.levels.map((level) => [
        level.z,
        level.minX,
        level.maxX,
        level.minY,
        level.maxY,
        level.absent.length,
      ]),
    ).toEqual([
      [0, 0, 0, 0, 0, 0],
      [1, 0, 1, 0, 0, 0],
      [2, 1, 2, 0, 1, 0],
      [3, 2, 5, 0, 3, 2],
      [4, 4, 10, 1, 7, 5],
      [5, 9, 21, 2, 15, 22],
      [6, 18, 43, 4, 30, 117],
    ]);
  });

  test("the coverage report has the measured counts", () => {
    expect(row("regional-tiles")).toMatchObject({ found: 167, emitted: 167, skipped: [] });
    expect(row("outdoor-tiles")).toMatchObject({ found: 585, emitted: 585, skipped: [] });
    expect(row("outdoor-overview-tiles")).toMatchObject({ found: 225, emitted: 225 });
    expect(
      report.encodings
        .filter((encoding) => encoding.region === REGION)
        .map((encoding) => [encoding.layer, encoding.setting]),
    ).toEqual([
      ["outdoor", "webp q80 effort 6"],
      ["regional", "webp q80 effort 6"],
    ]);
    // every region reports its tile files, so the totals are the texture cache's counts
    expect(sourceRow(report, "regional-tiles", undefined)).toMatchObject({
      found: 838,
      expected: 838,
    });
    expect(sourceRow(report, "outdoor-tiles", undefined)).toMatchObject({
      found: 1610,
      expected: 1610,
    });
    expect(
      report.unresolved.filter(
        (entry) => entry.kind === "map-settings" || entry.kind === "control-point",
      ),
    ).toEqual([]);
  });

  test("the 14 control points are where the calibration section says", () => {
    expect(manifest.controlPoints).toHaveLength(28);
    for (const [name, heldOut, paintedX, paintedY, minimapX, minimapY] of CONTROL) {
      const painted = controlPoint(name, "regional");
      const minimap = controlPoint(name, "outdoor");
      for (const point of [painted, minimap]) {
        expect(point.heldOut, `${name} ${point.layer}`).toBe(heldOut);
        expect(point.featureId, `${name} ${point.layer}`).toBe(`${REGION}/RoadSign/${name}`);
      }
      // The table is the artwork before its offset; the published pixels move against it.
      expect(Math.abs(painted.pixel.x - moved("regional", paintedX, paintedY).x)).toBeLessThan(
        0.05,
      );
      expect(Math.abs(painted.pixel.y - moved("regional", paintedX, paintedY).y)).toBeLessThan(
        0.05,
      );
      expect(Math.abs(minimap.pixel.x - moved("outdoor", minimapX, minimapY).x)).toBeLessThan(0.05);
      expect(Math.abs(minimap.pixel.y - moved("outdoor", minimapX, minimapY).y)).toBeLessThan(0.05);
    }
  });

  test("a published tile is the game's tile, unmoved, at quality 80", async () => {
    const textures = openTextureCache(gamePaths(root!).textureCache);
    try {
      // crossroads_inn (a road fork), oxenfurt_west (a town), reef_fort (a coastline)
      for (const [name, kind] of [
        ["crossroads_inn", "regional"],
        ["crossroads_inn", "outdoor"],
        ["oxenfurt_west", "regional"],
        ["oxenfurt_west", "outdoor"],
        ["reef_fort", "regional"],
        ["reef_fort", "outdoor"],
      ] as const) {
        const psnr = await cropPsnr(textures, name, kind);
        // 32.8 to 35.2 dB at quality 80; a tile moved by one pixel scores 27.3 at most (docs/performance.md, Tiles).
        expect(psnr, `${name} ${kind}`).toBeGreaterThan(31);
      }
    } finally {
      textures.close();
    }
  });
});

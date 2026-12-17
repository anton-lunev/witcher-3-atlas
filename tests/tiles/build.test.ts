import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { CLEAR, CYAN, type Colour, MAGENTA, YELLOW, image } from "../../tools/fixtures/tiles.ts";
import sharp from "sharp";
import { buildTileLayer, type TileSource } from "../../tools/tiles/build.ts";
import { type LayerPlan, withScreenLevel } from "../../tools/tiles/calibration.ts";
import { contentsOf, decodeWebp, filesOf, tempDir } from "../extraction/helpers.ts";

const SIZE = 64;
const PLAN: LayerPlan = {
  kind: "outdoor",
  tileSize: SIZE,
  origin: { x: -256, y: 256 },
  resolutions: [8, 4],
  tiles: [
    { z: 1, x: 0, y: 0, path: "cyan" },
    { z: 1, x: 0, y: 1, path: "yellow" },
    { z: 1, x: 1, y: 0, path: "clear" },
    { z: 1, x: 1, y: 1, path: "half" },
  ],
  outsideGrid: 0,
  outsideLods: 0,
};
/** The files `PLAN` gives: the clear tile is not written, and level 0 is built by halving. */
const PLAN_FILES = ["0/0/0.webp", "1/0/0.webp", "1/0/1.webp", "1/1/1.webp"];
const PIXELS: Readonly<Record<string, Uint8Array>> = {
  cyan: image(CYAN),
  yellow: image(YELLOW),
  clear: image(CLEAR),
  half: image(MAGENTA, CLEAR),
};
const source = (plan: LayerPlan = PLAN): TileSource => ({
  plan,
  decode: (path) => ({ width: SIZE, height: SIZE, rgba: PIXELS[path] ?? image(CLEAR) }),
});

const readTile = async (file: string) => {
  const { width, height, rgba } = await decodeWebp(file);
  expect([width, height]).toEqual([SIZE, SIZE]);
  return (x: number, y: number) => {
    const start = (y * width + x) * 4;
    return [...rgba.subarray(start, start + 4)];
  };
};
const near = (actual: ReadonlyArray<number>, expected: Colour): void => {
  expect(actual[3]).toBe(expected[3]);
  for (const channel of [0, 1, 2])
    expect(Math.abs(actual[channel]! - expected[channel]!)).toBeLessThanOrEqual(2);
};
const rootOf = (dir: string, urlTemplate: string): string =>
  join(dir, urlTemplate.slice(0, urlTemplate.indexOf("/{z}")));

test("the transparent tile has no file and is listed as absent; the coarser level is built by halving", async () => {
  const dir = tempDir();
  const built = await buildTileLayer(source(), dir);
  const layer = built.layer!;
  expect(layer.urlTemplate).toMatch(/^tiles\/outdoor-[0-9a-f]{16}\/\{z\}\/\{x\}\/\{y\}\.webp$/);
  const root = rootOf(dir, layer.urlTemplate);
  expect(filesOf(root)).toEqual(PLAN_FILES);
  expect(readdirSync(join(dir, "tiles"))).toHaveLength(1);
  expect(layer).toMatchObject({
    _tag: "Available",
    kind: "outdoor",
    tileSize: SIZE,
    origin: { x: -256, y: 256 },
    resolutions: [8, 4],
  });
  expect(layer.levels).toEqual([
    { z: 0, minX: 0, maxX: 0, minY: 0, maxY: 0, absent: [] },
    { z: 1, minX: 0, maxX: 1, minY: 0, maxY: 1, absent: [{ x: 1, y: 0 }] },
  ]);
  expect(built).toMatchObject({
    sourceTiles: 3,
    transparentTiles: 1,
    overviewTiles: 1,
    setting: "webp q80 effort 6",
  });
  expect(built.bytes).toBe(
    filesOf(root).reduce((sum, file) => sum + readFileSync(join(root, file)).length, 0),
  );

  const half = await readTile(join(root, "1/1/1.webp"));
  const overview = await readTile(join(root, "0/0/0.webp"));
  // the half tile: opaque magenta on the west, alpha 0 on the east
  near(half(16, 32), MAGENTA);
  expect(half(48, 32)[3]).toBe(0);
  // the level built by halving: each quarter is one tile of the level below
  near(overview(16, 16), CYAN);
  expect(overview(48, 16)[3]).toBe(0);
  near(overview(16, 48), YELLOW);
  near(overview(40, 48), MAGENTA);
  expect(overview(56, 48)[3]).toBe(0);
});

test("two runs write the same bytes under the same directory name", async () => {
  const first = tempDir();
  const second = tempDir();
  const a = await buildTileLayer(source(), first);
  const b = await buildTileLayer(source(), second);
  expect(a.layer?.urlTemplate).toBe(b.layer?.urlTemplate);
  expect(contentsOf(first)).toEqual(contentsOf(second));
});

test("a level built by halving is itself halved for the next coarser level", async () => {
  // columns alternating yellow and cyan, one pixel wide
  const stripes = new Uint8Array(SIZE * SIZE * 4);
  for (let at = 0; at < SIZE * SIZE; at++) stripes.set(at % 2 === 0 ? YELLOW : CYAN, at * 4);
  const plan: LayerPlan = {
    ...PLAN,
    resolutions: [16, 8, 4],
    tiles: [
      { z: 2, x: 0, y: 0, path: "stripes" },
      { z: 2, x: 2, y: 1, path: "yellow" },
    ],
  };
  const dir = tempDir();
  const built = await buildTileLayer(
    {
      plan,
      decode: (path) => ({
        width: SIZE,
        height: SIZE,
        rgba: path === "stripes" ? stripes : image(YELLOW),
      }),
    },
    dir,
  );
  const root = rootOf(dir, built.layer!.urlTemplate);
  expect(filesOf(root)).toEqual([
    "0/0/0.webp",
    "1/0/0.webp",
    "1/1/0.webp",
    "2/0/0.webp",
    "2/2/1.webp",
  ]);
  expect(built.layer!.levels).toEqual([
    { z: 0, minX: 0, maxX: 0, minY: 0, maxY: 0, absent: [] },
    { z: 1, minX: 0, maxX: 1, minY: 0, maxY: 0, absent: [] },
    {
      z: 2,
      minX: 0,
      maxX: 2,
      minY: 0,
      maxY: 1,
      absent: [
        { x: 0, y: 1 },
        { x: 1, y: 0 },
        { x: 1, y: 1 },
        { x: 2, y: 0 },
      ],
    },
  ]);
  // two tiles at z = 1 and one at z = 0
  expect(built).toMatchObject({ sourceTiles: 2, transparentTiles: 0, overviewTiles: 3 });
  const overview = await readTile(join(root, "0/0/0.webp"));
  // The first halving gives red and blue S = 2 × 255 × 255 and A = 4 × 255, so
  // floor((2S + A) / 2A) = floor(261120 / 2040) = 128: the mean 127.5 rounded up.
  // The second halving of that flat colour gives floor(262140 / 2040) = 128 again,
  // and alpha stays (4 × 255 + 2) >> 2 = 255.
  near(overview(8, 8), [128, 255, 128, 255]);
  // the yellow tile is the south-west quarter of z = 1 tile (1, 0), which is the north-east quarter here
  near(overview(40, 24), YELLOW);
  expect(overview(56, 8)[3]).toBe(0);
});

test("a level the plan supplies is written from its own tile, not by halving", async () => {
  const plan: LayerPlan = {
    ...PLAN,
    kind: "regional",
    tiles: [{ z: 0, x: 0, y: 0, path: "yellow" }, ...PLAN.tiles],
  };
  const dir = tempDir();
  const built = await buildTileLayer(source(plan), dir);
  const root = rootOf(dir, built.layer!.urlTemplate);
  const overview = await readTile(join(root, "0/0/0.webp"));
  near(overview(16, 16), YELLOW);
  near(overview(48, 16), YELLOW);
  expect(built).toMatchObject({ sourceTiles: 4, overviewTiles: 0 });
});

test("a tile is WebP at quality 80 and effort 6", async () => {
  const dir = tempDir();
  // A solid tile encodes identically at effort 4 and 6.
  const pixels = image(CYAN);
  for (let i = 0; i < SIZE * SIZE; i++) pixels[4 * i] = (i * 31) % 256;
  const built = await buildTileLayer(
    {
      plan: PLAN,
      decode: () => ({ width: SIZE, height: SIZE, rgba: pixels }),
    },
    dir,
  );
  const root = rootOf(dir, built.layer!.urlTemplate);
  const expected = await sharp(pixels, { raw: { width: SIZE, height: SIZE, channels: 4 } })
    .webp({ quality: 80, effort: 6 })
    .toBuffer();
  expect(readFileSync(join(root, "1/0/0.webp")).equals(expected)).toBe(true);
});

test("the level the plan adds between the painted map's first two is built by halving the level below", async () => {
  const plan = withScreenLevel({
    ...PLAN,
    kind: "regional",
    resolutions: [16, 4],
    tiles: [{ z: 0, x: 0, y: 0, path: "yellow" }, ...PLAN.tiles],
  });
  expect(plan.resolutions).toEqual([16, 8, 4]);
  const dir = tempDir();
  const built = await buildTileLayer(source(plan), dir);
  const root = rootOf(dir, built.layer!.urlTemplate);
  expect(filesOf(root)).toEqual([
    "0/0/0.webp",
    "1/0/0.webp",
    "2/0/0.webp",
    "2/0/1.webp",
    "2/1/1.webp",
  ]);
  expect(
    built.layer!.levels.map(({ z, minX, maxX, minY, maxY }) => [z, minX, maxX, minY, maxY]),
  ).toEqual([
    [0, 0, 0, 0, 0],
    [1, 0, 0, 0, 0],
    [2, 0, 1, 0, 1],
  ]);
  expect(built).toMatchObject({ sourceTiles: 4, transparentTiles: 1, overviewTiles: 1 });
  near((await readTile(join(root, "0/0/0.webp")))(48, 48), YELLOW);
  const between = await readTile(join(root, "1/0/0.webp"));
  near(between(16, 16), CYAN);
  near(between(16, 48), YELLOW);
  near(between(40, 48), MAGENTA);
  expect(between(48, 16)[3]).toBe(0);
});

test("a layer with one resolution writes its one level and builds nothing by halving", async () => {
  const plan: LayerPlan = {
    ...PLAN,
    resolutions: [4],
    tiles: [{ z: 0, x: 0, y: 0, path: "yellow" }],
  };
  const dir = tempDir();
  const built = await buildTileLayer(source(plan), dir);
  const root = rootOf(dir, built.layer!.urlTemplate);
  expect(filesOf(root)).toEqual(["0/0/0.webp"]);
  expect(built.layer).toMatchObject({ resolutions: [4] });
  expect(built.layer!.levels).toEqual([{ z: 0, minX: 0, maxX: 0, minY: 0, maxY: 0, absent: [] }]);
  expect(built).toMatchObject({ sourceTiles: 1, transparentTiles: 0, overviewTiles: 0 });
  const overview = await readTile(join(root, "0/0/0.webp"));
  near(overview(16, 16), YELLOW);
});

test("lossless returns every pixel and is recorded in the setting and the directory name", async () => {
  const lossyDir = tempDir();
  const losslessDir = tempDir();
  const lossy = await buildTileLayer(source(), lossyDir);
  const lossless = await buildTileLayer(source(), losslessDir, { lossless: true });
  expect(lossless.setting).toBe("webp lossless");
  expect(lossless.layer?.urlTemplate).not.toBe(lossy.layer?.urlTemplate);

  // The half tile has a colour edge and an alpha edge: lossless returns every byte, lossy does not.
  const halfTile = async (dir: string, urlTemplate: string): Promise<Uint8Array> =>
    (await decodeWebp(join(rootOf(dir, urlTemplate), "1/1/1.webp"))).rgba;
  expect(await halfTile(losslessDir, lossless.layer!.urlTemplate)).toEqual(PIXELS.half);
  expect(await halfTile(lossyDir, lossy.layer!.urlTemplate)).not.toEqual(PIXELS.half);
});

test("a tile of the wrong size stops the build and names the texture", async () => {
  const sized = (width: number, height: number): TileSource => ({
    plan: PLAN,
    decode: (path) =>
      path === "yellow"
        ? { width, height, rgba: new Uint8Array(width * height * 4).fill(255) }
        : source().decode(path),
  });
  const dir = tempDir();
  // square but too small, the right width with the wrong height, and the other way round
  for (const [width, height] of [
    [32, 32],
    [64, 32],
    [32, 64],
  ] as const) {
    await expect(buildTileLayer(sized(width, height), dir)).rejects.toMatchObject({
      _tag: "CorruptInput",
      file: "yellow",
      offset: 0,
      reason: `the tile is ${width} × ${height} pixels where the layer's tiles are 64 × 64`,
    });
  }

  // a later run removes what a failed run left in the temporary directory
  mkdirSync(join(dir, "tiles", "outdoor.tmp", "9", "9"), { recursive: true });
  writeFileSync(join(dir, "tiles", "outdoor.tmp", "9", "9", "9.webp"), "stale");
  const built = await buildTileLayer(source(), dir);
  expect(readdirSync(join(dir, "tiles"))).toEqual([built.layer!.urlTemplate.split("/")[1]]);
  expect(filesOf(rootOf(dir, built.layer!.urlTemplate))).toEqual(PLAN_FILES);
});

test("a layer whose tiles are all transparent is not available and leaves nothing behind", async () => {
  const dir = tempDir();
  const empty: LayerPlan = { ...PLAN, tiles: [{ z: 1, x: 1, y: 0, path: "clear" }] };
  const built = await buildTileLayer(source(empty), dir);
  expect(built.layer).toBeUndefined();
  expect(built).toMatchObject({ sourceTiles: 0, transparentTiles: 1, overviewTiles: 0, bytes: 0 });
  expect(readdirSync(dir)).toEqual([]);
});

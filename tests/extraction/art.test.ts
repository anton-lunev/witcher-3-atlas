import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Schema } from "effect";
import sharp from "sharp";
import { expect, test } from "vitest";
import { PinLayer } from "../../tools/extract/model.ts";
import { MAP_SCALE } from "../../src/map/pin-symbols.ts";
import {
  ArtWriter,
  pinAnchor,
  pinView,
  SAMPLED_ONLY,
  smallestRaster,
} from "../../tools/extract/art.ts";
import { encodePng } from "../../tools/extract/png.ts";
import { contentHash } from "../../tools/hash.ts";
import { emptyDir, filesOf } from "./helpers.ts";

const layer = Schema.decodeSync(PinLayer);
const imageLayer = Schema.decodeSync(PinLayer.cases.Image);
const fillLayer = Schema.decodeSync(PinLayer.cases.Fill);
const square = fillLayer({
  _tag: "Fill",
  d: "M0 0L40 0L40 40L0 40L0 0Z",
  paint: { colour: "#ffffff" },
});
const RING = "M-100 -100L100 -100L100 100L-100 100L-100 -100ZM40 -40L-40 -40L-40 40L40 40L40 -40Z";
const red = (width: number, height: number) => ({
  width,
  height,
  rgba: Uint8Array.from({ length: width * height * 4 }, (_, index) =>
    index % 4 === 1 || index % 4 === 2 ? 0 : 255,
  ),
});

test("a raster is a lossless WebP or a PNG, whichever is smaller, its pixels kept", async () => {
  const bitmap = red(16, 16);
  const { bytes, extension } = await smallestRaster(bitmap);
  expect(bytes.length).toBeLessThanOrEqual(encodePng(bitmap.rgba, 16, 16).length);
  const decoded = await sharp(bytes).ensureAlpha().raw().toBuffer();
  expect([extension === "webp" || extension === "png", [...decoded]]).toEqual([
    true,
    [...bitmap.rgba],
  ]);
});

test("a pin's picture is JPEXS's box at the scale, its anchor at JPEXS's origin plus the margin", () => {
  expect(pinAnchor(MAP_SCALE).map((value) => Math.round(value * 1000) / 1000)).toEqual([
    39.797, 41.781,
  ]);
  const view = pinView(MAP_SCALE, 2, [10, 20]);
  expect([view.width, view.height, view.ratio]).toEqual([83, 92, 2]);
  // The point `centre` lies at the anchor.
  const perTwip = MAP_SCALE / 20;
  expect([
    Math.round((10 - view.box[0]) * perTwip * 1000) / 1000,
    Math.round((20 - view.box[1]) * perTwip * 1000) / 1000,
  ]).toEqual([39.797, 41.781]);
});

test("a picture is one content-hashed file per ratio, an identical ratio's written once", async () => {
  const dataDir = join(emptyDir(), "data");
  const writer = new ArtWriter(dataDir);
  const ring = layer({ _tag: "Fill", d: RING, paint: { colour: "#ff9900" } });
  const picture = await writer.pin("pins", "Ring-map", [ring], MAP_SCALE, new Map());
  expect(
    picture.files.every((file) => /^data\/pins\/Ring-map\.[0-9a-f]{16}\.svg$/.test(file)),
  ).toBe(true);
  for (const file of picture.files) {
    expect(file).toContain(`.${contentHash(readFileSync(join(dataDir, "..", file)))}.`);
  }
  // A fill has no hairline, so its three documents are the same file.
  expect(new Set(picture.files).size).toBe(1);
  expect(filesOf(join(dataDir, "pins"))).toHaveLength(1);
});

test("a bitmap element is one raster: its own pixels where enlarged, sampled where not; a bitmap in vector art is embedded", async () => {
  const dataDir = join(emptyDir(), "data");
  const writer = new ArtWriter(dataDir);
  const image = imageLayer({
    _tag: "Image",
    bitmap: "0123456789abcdef",
    width: 4,
    height: 4,
    matrix: [20, 0, 0, 20, 0, 0],
    clip: "M0 0L80 0L80 80L0 80Z",
    smooth: true,
  });
  const files = await writer.picture(
    "ui",
    "block",
    [image],
    (ratio) => ({ box: [0, 0, 80, 80], width: 4, height: 4, ratio }),
    new Map([[image.bitmap, red(4, 4)]]),
  );
  const sizes = (written: ReadonlyArray<string>) =>
    Promise.all(
      written.map(async (file) => {
        // From a buffer: sharp given a path keeps the file open on Windows, and the cleanup fails.
        const bytes = readFileSync(join(dataDir, "..", file));
        const { width, height, format } = await sharp(bytes).metadata();
        return [format, width, height];
      }),
    );
  // One to one at ratio 1; enlarged at 2 and 3, where the browser scales its own 4 × 4 pixels.
  expect(await sizes(files)).toEqual([
    ["webp", 4, 4],
    ["webp", 4, 4],
    ["webp", 4, 4],
  ]);
  expect(new Set(files).size).toBe(1);
  // The elements fidelity keeps on device-sampled files at every ratio.
  for (const stem of SAMPLED_ONLY) {
    const sampled = await writer.picture(
      "ui",
      stem,
      [image],
      (ratio) => ({ box: [0, 0, 80, 80], width: 4, height: 4, ratio }),
      new Map([[image.bitmap, red(4, 4)]]),
    );
    expect(await sizes(sampled)).toEqual([
      ["webp", 4, 4],
      ["webp", 8, 8],
      ["webp", 12, 12],
    ]);
  }
  const [composed] = await writer.picture(
    "ui",
    "composed",
    [image, square],
    (ratio) => ({ box: [0, 0, 80, 80], width: 4, height: 4, ratio }),
    new Map([[image.bitmap, red(4, 4)]]),
  );
  // An SVG drawn as an image loads nothing, so a bitmap among other layers is embedded.
  const svg = readFileSync(join(dataDir, "..", composed), "utf8");
  expect(svg).toMatch(/<image href="data:image\/(?:webp|png);base64,[A-Za-z0-9+/=]+"/);
});

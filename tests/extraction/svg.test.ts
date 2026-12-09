import { Schema } from "effect";
import { expect, test } from "vitest";
import { PinLayer } from "../../tools/extract/model.ts";
import {
  deviceSampled,
  frameDocument,
  minifyPath,
  nativeBitmap,
  padded,
  pureBitmap,
  rasterPicture,
  simplifyLayers,
  svgDocument,
  svgNumber,
  wholeView,
  type ImageHref,
  type SvgBitmap,
} from "../../tools/extract/svg.ts";

const layer = Schema.decodeSync(PinLayer);
// For documents without a bitmap: no image is embedded.
const NO_IMAGES: ImageHref = () => {
  throw new Error("an image in a document without bitmaps");
};
const imageLayer = Schema.decodeSync(PinLayer.cases.Image);
const RING = "M-100 -100L100 -100L100 100L-100 100L-100 -100ZM40 -40L-40 -40L-40 40L40 40L40 -40Z";
const SQUARE = "M-50 -50L50 -50L50 50L-50 50L-50 -50Z";
const fillLayer = Schema.decodeSync(PinLayer.cases.Fill);
const fill = (d: string, colour = "#ffffff", alpha?: number) =>
  fillLayer({ _tag: "Fill", d, paint: alpha === undefined ? { colour } : { colour, alpha } });
/** The value of each `name="…"` attribute in `text`, in order. */
const attributes = (text: string, name: string): Array<string> =>
  [...text.matchAll(new RegExp(` ${name}="([^"]*)"`, "g"))].map(([, value = ""]) => value);

/** A bitmap of `width` × `height` opaque pixels, each `pixel(x, y)`. */
const bitmapOf = (
  width: number,
  height: number,
  pixel: (x: number, y: number) => readonly [number, number, number, number],
): SvgBitmap => ({
  width,
  height,
  rgba: Uint8Array.from(
    Array.from({ length: width * height }, (_, index) =>
      pixel(index % width, Math.floor(index / width)),
    ).flat(),
  ),
});

test("numbers are rounded to 3 decimals without a leading zero; path data takes its shortest form", () => {
  expect([1.23456, -0.5, 0.0001, 12].map((value) => svgNumber(value))).toEqual([
    "1.235",
    "-.5",
    "0",
    "12",
  ]);
  // Each command absolute or relative, whichever is shorter; a repeated L needs no letter.
  expect(minifyPath(SQUARE)).toBe("M-50-50L50-50 50 50-50 50l0-100z");
  expect(minifyPath("M1000 1000L1001 1000L1001 1001Z")).toBe("M1000 1000l1 0 0 1z");
});

test("the simplifier drops what draws nothing and keeps the rest in order", () => {
  const kept = fill(RING, "#ff9900");
  const layers = [
    fill(SQUARE, "#000000", 0),
    kept,
    layer({ _tag: "Clip", clips: [SQUARE], layers: [fill(SQUARE, "#000000", 0)] }),
    layer({
      _tag: "Filter",
      filters: [
        {
          type: "glow",
          colour: "#fe864b",
          alpha: 1,
          blurX: 7,
          blurY: 7,
          passes: 2,
          strength: 2,
          angle: 0,
          distance: 0,
          knockout: false,
        },
      ],
      layers: [fill(SQUARE, "#000000", 0)],
    }),
  ];
  expect(simplifyLayers(layers)).toEqual([kept]);
});

test("a run of fills of one paint shares a group, and paths are not joined", () => {
  const view = wholeView([-100, -100, 200, 200], 1, 1);
  expect(
    svgDocument([fill(RING), fill(SQUARE), fill(SQUARE, "#ff9900")], view, new Map(), NO_IMAGES),
  ).toBe(
    '<svg xmlns="http://www.w3.org/2000/svg" fill-rule="evenodd" clip-rule="evenodd" width="10" height="10" viewBox="-100 -100 200 200">' +
      '<g fill="#fff"><path d="M-100-100l200 0 0 200-200 0 0-200zM40-40l-80 0 0 80 80 0 0-80z"/><path d="M-50-50L50-50 50 50-50 50l0-100z"/></g>' +
      '<path d="M-50-50L50-50 50 50-50 50l0-100z" fill="#f90"/></svg>',
  );
});

test("a stroke is at least one device pixel wide at the file's ratio, its miter limit the canvas's", () => {
  const stroke = layer({
    _tag: "Stroke",
    d: SQUARE,
    paint: { colour: "#ffffff" },
    width: 5,
    cap: "butt",
    join: "miter",
  });
  // One device pixel is 20 twips at ratio 1, 10 at 2 and 6.667 at 3: Chromium ignores a media
  // query inside an SVG drawn as an image, so each ratio has its own file.
  const documents = [1, 2, 3].map((ratio) =>
    svgDocument([stroke], wholeView([-100, -100, 200, 200], 1, ratio), new Map(), NO_IMAGES),
  );
  expect(
    documents.map((text) => [
      attributes(text, "stroke-width"),
      attributes(text, "stroke-miterlimit"),
    ]),
  ).toEqual([
    [["20"], ["10"]],
    [["10"], ["10"]],
    [["6.667"], ["10"]],
  ]);
});

test("a view is the whole CSS px round the view box, the drawing keeping its place", () => {
  // 24.75 × 25.95 px: Chromium would paint an image of that size at 25 × 26 px, stretching it.
  expect(wholeView([0, 0, 495, 519], 1, 2)).toEqual({
    box: [0, 0, 500, 520],
    width: 25,
    height: 26,
    ratio: 2,
  });
});

test("a padded bitmap repeats its edge pixels one pixel out", () => {
  const bitmap = bitmapOf(2, 1, (x) => (x === 0 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
  const out = padded(bitmap);
  const row = (y: number) =>
    Array.from({ length: 4 }, (_, x) => (out.rgba[(y * 4 + x) * 4] === 255 ? "r" : "b")).join("");
  expect([out.width, out.height, row(0), row(1), row(2)]).toEqual([4, 3, "rrbb", "rrbb", "rrbb"]);
});

test("a bitmap drawn smaller than its pixels is sampled bilinearly without mipmaps", () => {
  // A 4 × 4 texture, white in its middle 2 × 2, drawn into one device pixel: a bilinear sample at
  // its centre is white; a mipmapped one, as Chromium draws an SVG image, averages it to a grey.
  const texture = bitmapOf(4, 4, (x, y) =>
    x >= 1 && x <= 2 && y >= 1 && y <= 2 ? [255, 255, 255, 255] : [0, 0, 0, 255],
  );
  const sampled = deviceSampled(
    texture,
    [5, 0, 0, 5, 0, 0],
    true,
    { x: 0, y: 0, perTwip: 1 / 20 },
    [0, 0, 1, 1],
  );
  expect([sampled.width, sampled.height, ...sampled.rgba]).toEqual([1, 1, 255, 255, 255, 255]);
});

test("a clip anti-aliases by area, times the padded quad's coverage", () => {
  // An opaque bitmap under a diamond whose edge runs through pixel centres: those pixels are half in.
  const white = bitmapOf(4, 4, () => [255, 255, 255, 255]);
  const diamond: ReadonlyArray<readonly [number, number]> = [
    [40, 0],
    [80, 40],
    [40, 80],
    [0, 40],
  ];
  const sampled = deviceSampled(
    white,
    [20, 0, 0, 20, 0, 0],
    true,
    { x: 0, y: 0, perTwip: 1 / 20 },
    [0, 0, 4, 4],
    diamond,
  );
  const alpha = (x: number, y: number) => sampled.rgba[(y * 4 + x) * 4 + 3];
  // Pixel (1, 0) lies half inside the diamond's edge from (2, 0) to (0, 2); (1, 1) wholly inside.
  expect([alpha(0, 0), alpha(1, 0), alpha(1, 1)]).toEqual([0, 128, 255]);
});

test("an element that is one bitmap clipped to its own quad is a raster, the same as its sampling", () => {
  const bitmap = bitmapOf(4, 4, () => [255, 0, 0, 255]);
  const image = imageLayer({
    _tag: "Image",
    bitmap: "0123456789abcdef",
    width: 4,
    height: 4,
    matrix: [20, 0, 0, 20, 0, 0],
    clip: "M0 0L80 0L80 80L0 80Z",
    smooth: true,
  });
  expect(pureBitmap([image])).toBe(image);
  expect(pureBitmap([image, fill(SQUARE)])).toBeUndefined();
  expect(pureBitmap([imageLayer({ ...image, clip: "M0 0L40 0L40 80L0 80Z" })])).toBeUndefined();
  const raster = rasterPicture(
    image,
    wholeView([0, 0, 80, 80], 1, 1),
    new Map([[image.bitmap, bitmap]]),
  );
  expect([raster.width, raster.height, ...raster.rgba.subarray(0, 4)]).toEqual([
    4, 4, 255, 0, 0, 255,
  ]);
});

test("an enlarged bitmap that fills its view is its own pixels, mirrored as drawn; otherwise none", () => {
  // Column x is red x * 60, so a mirror shows in the first pixel.
  const bitmap = bitmapOf(4, 4, (x) => [x * 60, 0, 0, 255]);
  const image = imageLayer({
    _tag: "Image",
    bitmap: "0123456789abcdef",
    width: 4,
    height: 4,
    matrix: [-20, 0, 0, 20, 80, 0],
    clip: "M0 0L80 0L80 80L0 80Z",
    smooth: true,
  });
  const pixels = new Map([[image.bitmap, bitmap]]);
  const view = (ratio: number) => wholeView([0, 0, 80, 80], 1, ratio);
  const native = nativeBitmap(image, view(2), pixels);
  expect([native?.width, native?.height, native?.rgba[0]]).toEqual([4, 4, 180]);
  // One to one is not enlarged: the device-sampled raster is the same pixels.
  expect(nativeBitmap(image, view(1), pixels)).toBeUndefined();
  // Rotated, or a quad that leaves more than 1 px of its view empty on any edge.
  const rotated = imageLayer({ ...image, matrix: [14.142, 14.142, -14.142, 14.142, 40, 0] });
  expect(nativeBitmap(rotated, view(2), pixels)).toBeUndefined();
  const partial = [
    [0, 0, 120, 80],
    [0, 0, 80, 120],
    [-40, 0, 120, 80],
    [0, -40, 80, 120],
  ] as const;
  expect(partial.map((box) => nativeBitmap(image, wholeView(box, 1, 2), pixels))).toEqual([
    undefined,
    undefined,
    undefined,
    undefined,
  ]);
  // The browser would scale a nearest-neighbour bitmap bilinearly.
  expect(nativeBitmap(imageLayer({ ...image, smooth: false }), view(2), pixels)).toBeUndefined();
});

test("a vertically mirrored bitmap is mirrored in its own pixels; one shrunk on an axis has none", () => {
  // Row y is red y * 60, so a vertical mirror shows in the first pixel.
  const rows = (height: number) => bitmapOf(4, height, (_, y) => [y * 60, 0, 0, 255]);
  const image = imageLayer({
    _tag: "Image",
    bitmap: "0123456789abcdef",
    width: 4,
    height: 4,
    matrix: [20, 0, 0, -20, 0, 80],
    clip: "M0 0L80 0L80 80L0 80Z",
    smooth: true,
  });
  const view = wholeView([0, 0, 80, 80], 1, 2);
  expect(nativeBitmap(image, view, new Map([[image.bitmap, rows(4)]]))?.rgba[0]).toBe(180);
  // 4 px across drawn on 8 device px, 16 px down on 8: enlarged across, shrunk down.
  const squashed = imageLayer({ ...image, height: 16, matrix: [20, 0, 0, 5, 0, 0] });
  expect(nativeBitmap(squashed, view, new Map([[image.bitmap, rows(16)]]))).toBeUndefined();
});

test("a frame is nine-sliced to whole px with its slice, each cell showing its part unscaled at the corners", () => {
  // 300.05 × 49.45 px: Chromium resamples a border image of a fractional size, moving its lines.
  const frame = { layers: [fill(RING)], viewBox: [0, 0, 6001, 989] as const, slice: 9 };
  const { svg, width, height } = frameDocument(frame, 1, new Map(), NO_IMAGES);
  expect([width, height, attributes(svg, "viewBox")[0]]).toEqual([300, 49, "0 0 300 49"]);
  const cells = [
    ...svg.matchAll(/<svg x="([^"]*)" y="([^"]*)" width="([^"]*)" height="([^"]*)">/g),
  ].map((cell) => cell.slice(1).map(Number));
  expect(cells).toEqual([
    [0, 0, 9, 9],
    [0, 9, 9, 31],
    [0, 40, 9, 9],
    [9, 0, 282, 9],
    [9, 9, 282, 31],
    [9, 40, 282, 9],
    [291, 0, 9, 9],
    [291, 9, 9, 31],
    [291, 40, 9, 9],
  ]);
  // The bottom right cell shows the drawing's own bottom right corner, unscaled.
  expect(attributes(svg, "transform").filter((value) => value.startsWith("matrix"))[8]).toBe(
    "matrix(1 0 0 1 -291.05 -40.45)",
  );
});

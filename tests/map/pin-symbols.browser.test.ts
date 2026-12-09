import { Schema } from "effect";
import { afterEach, expect, test } from "vitest";
import { PinSymbol } from "../../src/data/schema.ts";
import {
  LEGEND_SCALE,
  MAP_SCALE,
  type PinArt,
  boxBlurAlpha,
  cssPixels,
  drawPinSymbol,
  symbolAt,
  symbolSprite,
} from "../../src/map/pin-symbols.ts";
import { readMapTokens } from "../../src/map/tokens.ts";
import "../../src/index.css";
import { glowSymbol } from "../builders.ts";

const symbol = (value: unknown) => Schema.decodeUnknownSync(PinSymbol)(value);
const RING = symbol({
  id: "RoadSign",
  frame: 0,
  viewBox: [-100, -100, 200, 200],
  layers: [
    {
      _tag: "Fill",
      d: "M-100 -100L100 -100L100 100L-100 100L-100 -100ZM40 -40L-40 -40L-40 40L40 40L40 -40Z",
      paint: { colour: "#ffffff", role: "glyph" },
    },
  ],
});
const TWO = symbol({
  id: "Whetstone",
  frame: 2,
  viewBox: [-50, -50, 120, 60],
  layers: [
    {
      _tag: "Fill",
      d: "M10 -50L10 10L-50 10L-50 -50L10 -50Z",
      paint: { colour: "#ff9900", role: "quest" },
    },
    { _tag: "Fill", d: "M10 10L10 -50L70 -50L70 10L10 10Z", paint: { colour: "#123456" } },
  ],
});
const SHADOWED = symbol({
  id: "QuestReturn",
  frame: 5,
  viewBox: [-200, -200, 600, 600],
  layers: [
    {
      _tag: "Filter",
      filters: [
        {
          type: "dropShadow",
          colour: "#333333",
          alpha: 1,
          blurX: 2,
          blurY: 2,
          passes: 1,
          strength: 20,
          angle: 0.785385,
          distance: 0,
          knockout: false,
        },
      ],
      layers: [{ _tag: "Fill", d: "M0 0L200 0L200 200L0 200L0 0Z", paint: { colour: "#d9b495" } }],
    },
  ],
});
const ART: PinArt = {
  symbols: new Map([
    [RING.id, RING],
    [TWO.id, TWO],
  ]),
  images: new Map(),
  glow: undefined,
};
afterEach(() => document.documentElement.style.removeProperty("--w3-accent"));

const pixel = (canvas: HTMLCanvasElement, x: number, y: number) => [
  ...canvas.getContext("2d")!.getImageData(x, y, 1, 1).data,
];

test("the scales are the game's", () => {
  expect([MAP_SCALE.toFixed(4), LEGEND_SCALE.toFixed(4)]).toEqual(["1.9841", "1.8000"]);
});

test("a symbol is drawn at its view box times the scale, even-odd, with room for the glow", () => {
  const sprite = symbolSprite(RING, ART, readMapTokens(document.documentElement), 1, 2, false);
  // 200 twips are 10 stage px, times 2, plus 8 px each side
  expect([sprite.canvas.width, sprite.canvas.height, ...sprite.anchor]).toEqual([36, 36, 18, 18]);
  expect(pixel(sprite.canvas, 18, 18)).toEqual([0, 0, 0, 0]);
  expect(pixel(sprite.canvas, 25, 18)).toEqual([255, 255, 255, 255]);
});

test("a colour equal to a token's game value follows the token, any other colour stays", () => {
  // 120 × 60 twips are 6 × 3 stage px, times 2: the halves span 0 to 6 and 6 to 12 px across, 6 px down
  const before = symbolSprite(TWO, ART, readMapTokens(document.documentElement), 1, 2, false);
  expect([pixel(before.canvas, 8 + 2, 8 + 3), pixel(before.canvas, 8 + 9, 8 + 3)]).toEqual([
    [255, 153, 0, 255],
    [18, 52, 86, 255],
  ]);
  document.documentElement.style.setProperty("--w3-accent", "#00ff00");
  const after = symbolSprite(TWO, ART, readMapTokens(document.documentElement), 1, 2, false);
  expect([pixel(after.canvas, 8 + 2, 8 + 3), pixel(after.canvas, 8 + 9, 8 + 3)]).toEqual([
    [0, 255, 0, 255],
    [18, 52, 86, 255],
  ]);
});

test("a drop shadow is the box blur of the alpha, not the canvas blur filter", () => {
  const canvas = document.createElement("canvas");
  canvas.width = 600;
  canvas.height = 600;
  const context = canvas.getContext("2d")!;
  context.translate(200, 200);
  // one device pixel per twip: 20 device pixels per stage pixel, so the blur box is 40 px wide
  drawPinSymbol(context, SHADOWED.layers, 20, ART.images, readMapTokens(document.documentElement));
  expect(context.filter).toBe("none");
  expect(pixel(canvas, 200 + 210, 300)).toEqual([51, 51, 51, 255]);
  expect(pixel(canvas, 200 + 230, 300)[3]).toBe(0);
  expect(pixel(canvas, 300, 300)).toEqual([217, 180, 149, 255]);
});

test("a box blur spreads a column over its width and keeps the sum", () => {
  const alpha = new Float32Array(9);
  alpha[4] = 1;
  const blurred = boxBlurAlpha(alpha, 9, 1, 3, 1, 1);
  expect([...blurred].map((value) => Math.round(value * 1000) / 1000)).toEqual([
    0, 0, 0, 0.333, 0.333, 0.333, 0, 0, 0,
  ]);
});

test("a selected sprite grows until the whole glow fits, its anchor on a whole pixel", () => {
  // a glow 100 px across at scale 1: wider than the ring's view box plus the 8 px room
  const art: PinArt = { ...ART, glow: glowSymbol(1000) };
  const tokens = readMapTokens(document.documentElement);
  const rest = symbolSprite(RING, art, tokens, 1, 1, false);
  const selected = symbolSprite(RING, art, tokens, 1, 1, true);
  // the ring alone: 10 px plus 8 px each side; the glow reaches 50 px from the anchor each way
  expect([rest.canvas.width, rest.canvas.height]).toEqual([26, 26]);
  expect([selected.canvas.width, selected.canvas.height, ...selected.anchor]).toEqual([
    100, 100, 50, 50,
  ]);
  expect([pixel(selected.canvas, 1, 50), pixel(selected.canvas, 98, 50)]).toEqual([
    [18, 52, 86, 255],
    [18, 52, 86, 255],
  ]);
});

test("drawn at a whole-pixel origin, a symbol has the pixels of its sprite, selected or not", () => {
  const art: PinArt = { ...ART, glow: glowSymbol(1000) };
  const tokens = readMapTokens(document.documentElement);
  for (const selected of [false, true]) {
    const sprite = symbolSprite(RING, art, tokens, 2, 1, selected);
    const { width, height } = sprite.canvas;
    const placed = symbolAt(RING, art, tokens, 2, 1, selected, sprite.anchor, [width, height]);
    const pixels = (canvas: HTMLCanvasElement) =>
      canvas.getContext("2d")!.getImageData(0, 0, width, height).data;
    expect([placed.width, placed.height]).toEqual([width, height]);
    expect(pixels(placed)).toEqual(pixels(sprite.canvas));
  }
});

test("a symbol's origin may lie between pixels, so its edges fall where the origin puts them", () => {
  // the ring reaches 10 px each way at scale 2: from x 0.5 to 20.5 with the origin at 10.5
  const placed = symbolAt(
    RING,
    ART,
    readMapTokens(document.documentElement),
    1,
    2,
    false,
    [10.5, 10.5],
    [22, 22],
  );
  expect([placed.width, placed.height]).toEqual([22, 22]);
  // the first and last columns are half covered, the second wholly
  const half = (alpha: number | undefined) => Math.abs((alpha ?? 0) - 128) <= 8;
  expect([
    half(pixel(placed, 0, 5)[3]),
    pixel(placed, 1, 5),
    half(pixel(placed, 20, 5)[3]),
  ]).toEqual([true, [255, 255, 255, 255], true]);
});

test("at scale 2 a filter's reach is in stage pixels, which only the pixel ratio scales", () => {
  const glowing = symbol({
    id: "QuestAvailableBaW",
    frame: 0,
    viewBox: [-200, -200, 600, 600],
    layers: [
      {
        _tag: "Filter",
        filters: [
          {
            type: "glow",
            colour: "#00ff00",
            alpha: 1,
            blurX: 4,
            blurY: 4,
            passes: 1,
            strength: 100,
            angle: 0,
            distance: 0,
            knockout: false,
          },
        ],
        layers: [
          { _tag: "Fill", d: "M0 0L200 0L200 200L0 200L0 0Z", paint: { colour: "#ffffff" } },
        ],
      },
    ],
  });
  const sprite = symbolSprite(glowing, ART, readMapTokens(document.documentElement), 1, 2, false);
  // the square covers 28 to 47; a 4 px box reaches 2 px past it, a box scaled by 2 would reach 4
  expect(sprite.anchor).toEqual([28, 28]);
  expect(pixel(sprite.canvas, 49, 38)).toEqual([0, 255, 0, 255]);
  expect(pixel(sprite.canvas, 51, 38)[3]).toBe(0);
});

test("a canvas shown at a ratio is a whole number of CSS px, so Chromium shows it unresampled", () => {
  // 165 device px at ratio 2 would be 82.5 CSS px: Chromium resamples such a canvas.
  expect([cssPixels(165, 2), cssPixels(166, 2), cssPixels(248, 3), cssPixels(249, 3)]).toEqual([
    83, 83, 83, 83,
  ]);
  expect([cssPixels(32, 1), cssPixels(0, 3)]).toEqual([32, 0]);
});

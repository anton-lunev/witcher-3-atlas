import { Schema } from "effect";
import { Icon } from "ol/style";
import { expect, test } from "vitest";
import { PinSymbol } from "../../src/data/schema.ts";
import type { PinArt } from "../../src/map/pin-symbols.ts";
import { PinStyles } from "../../src/map/symbols.ts";
import { readMapTokens } from "../../src/map/tokens.ts";
import "../../src/index.css";

const RING = Schema.decodeSync(PinSymbol)({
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
const ART: PinArt = { symbols: new Map([[RING.id, RING]]), images: new Map(), glow: undefined };

/** Each style the class makes, once for the same arguments. */
const allOf = (styles: PinStyles) => [
  styles.pin("RoadSign", false),
  styles.cluster(3, "RoadSign", false),
  styles.cluster(12, undefined, true),
  styles.label("Novigrad", false),
];

test("the same arguments give the same Style, until the tokens, the art or the language change", () => {
  const tokens = readMapTokens(document.documentElement);
  let language = "en";
  const styles = new PinStyles(ART, tokens, 1, () => language);
  const first = allOf(styles);
  expect(allOf(styles).map((style, index) => style === first[index])).toEqual([
    true,
    true,
    true,
    true,
  ]);
  styles.setTokens(tokens);
  const afterTokens = allOf(styles);
  expect(afterTokens.map((style, index) => style === first[index])).toEqual([
    false,
    false,
    false,
    false,
  ]);
  styles.setArt(ART);
  const afterArt = allOf(styles);
  expect(afterArt.map((style, index) => style === afterTokens[index])).toEqual([
    false,
    false,
    false,
    false,
  ]);
  language = "de";
  expect(allOf(styles).map((style, index) => style === afterArt[index])).toEqual([
    false,
    false,
    false,
    false,
  ]);
});

test("a symbol is drawn once for its pin and its clusters, and again after the tokens or the art change", () => {
  const tokens = readMapTokens(document.documentElement);
  let language = "en";
  const styles = new PinStyles(ART, tokens, 1, () => language);
  const drawn = () => styles.pin("RoadSign", false).getImage()?.getImage(1);
  const first = drawn();
  styles.cluster(3, "RoadSign", false);
  styles.cluster(4, "RoadSign", false);
  // A new language makes new styles, but the symbol is the same drawing.
  language = "de";
  expect(drawn()).toBe(first);
  styles.setTokens(tokens);
  const afterTokens = drawn();
  expect(afterTokens).not.toBe(first);
  styles.setArt(ART);
  expect(drawn()).not.toBe(afterTokens);
});

/** The rows of a canvas's darkest-to-brightest column of white ink, each the share of full alpha. */
function inkColumn(canvas: HTMLCanvasElement): ReadonlyArray<number> {
  const context = canvas.getContext("2d");
  if (context === null) throw new Error("no 2d context");
  const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);
  const alpha = (x: number, y: number): number => (data[(y * width + x) * 4 + 3] ?? 0) / 255;
  const sums = Array.from({ length: width }, (_, x) =>
    Array.from({ length: height }, (_, y) => alpha(x, y)).reduce((sum, value) => sum + value, 0),
  );
  const stem = sums.indexOf(Math.max(...sums));
  return Array.from({ length: height }, (_, y) => alpha(stem, y));
}

test("a label is set as the game's tfLabel: 23 px with the DOM's cap height, centred 2 px left of the pin, its baseline 34.68 px down (section 7.2)", async () => {
  await document.fonts.load("23px 'Sofia Sans Condensed Variable'");
  const ratio = 4;
  const tokens = { ...readMapTokens(document.documentElement), shadow: "rgba(0, 0, 0, 0)" };
  const icon = new PinStyles(ART, tokens, ratio, () => "en").label("HHHH", false).getImage();
  if (!(icon instanceof Icon)) throw new Error("the label is not an icon");
  const canvas = icon.getImage(1);
  if (!(canvas instanceof HTMLCanvasElement)) throw new Error("the label is not a canvas");
  const anchor = icon.getAnchor();
  if (anchor === null) throw new Error("the label has no anchor");
  const [anchorX = 0, anchorY = 0] = anchor;
  const column = inkColumn(canvas);
  const first = column.findIndex((share) => share > 0.95);
  const last = column.findLastIndex((share) => share > 0.95);
  const capTop = first - (column[first - 1] ?? 0);
  const baseline = last + 1 + (column[last + 1] ?? 0);
  const context = canvas.getContext("2d");
  if (context === null) throw new Error("no 2d context");
  const { data, width } = context.getImageData(0, 0, canvas.width, canvas.height);
  const inked = Array.from({ length: width }, (_, x) =>
    column.some((_, y) => (data[(y * width + x) * 4 + 3] ?? 0) > 127),
  );
  const centre = (inked.indexOf(true) + inked.lastIndexOf(true) + 1) / 2;
  expect([
    (baseline - anchorY) / ratio,
    (baseline - capTop) / ratio,
    (centre - anchorX) / ratio,
  ]).toEqual([expect.closeTo(34.68, 1), expect.closeTo(0.707 * 23, 0), expect.closeTo(-2, 0)]);
});

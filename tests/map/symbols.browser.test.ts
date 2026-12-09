import { Schema } from "effect";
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
  styles.label("Novigrad", "RoadSign", false),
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

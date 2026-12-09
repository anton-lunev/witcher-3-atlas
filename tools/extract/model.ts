import { Schema } from "effect";
import { PinSymbolId, UiElementName, ViewBox } from "../../src/data/schema.ts";

// The extractor's model of the game's vector art, from which art.ts writes the art files; no file
// the app reads holds it. In twips of the 1920 × 1080 stage (20 per pixel), a pin's anchor at
// (0, 0). Path data holds only absolute M, L, Q and Z, and a number has at most one decimal.
const PATH_NUMBER = String.raw`-?\d+(?:\.\d)?`;
const POINT = `${PATH_NUMBER} ${PATH_NUMBER}`;
export const PinPath = Schema.String.check(
  Schema.isPattern(new RegExp(`^(?:M${POINT}(?:L${POINT}|Q${POINT} ${POINT}|M${POINT}|Z)*)+$`)),
).pipe(Schema.brand("PinPath"));
export type PinPath = typeof PinPath.Type;

const HexColour = Schema.String.check(Schema.isPattern(/^#[0-9a-f]{6}$/));

export const PinPaint = Schema.Struct({
  colour: HexColour,
  // Only below 1: the colour's alpha over 255, to 4 decimals. A pin symbol never has it.
  alpha: Schema.optionalKey(Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 }))),
});
export type PinPaint = typeof PinPaint.Type;

const fill = { d: PinPath, paint: PinPaint };
const stroke = {
  d: PinPath,
  paint: PinPaint,
  width: Schema.Int.check(Schema.isGreaterThan(0)),
  cap: Schema.Literals(["round", "butt", "square"]),
  join: Schema.Literals(["round", "bevel", "miter"]),
  miterLimit: Schema.optionalKey(Schema.Finite.check(Schema.isGreaterThan(0))),
};
export const PinPaintLayer = Schema.TaggedUnion({ Fill: fill, Stroke: stroke });
export type PinPaintLayer = typeof PinPaintLayer.Type;

const image = {
  // The `contentHash` of the bitmap's size and pixels, which the extractor keeps beside the layers.
  bitmap: Schema.String.check(Schema.isPattern(/^[0-9a-f]{16}$/)),
  width: Schema.Int.check(Schema.isGreaterThan(0)),
  height: Schema.Int.check(Schema.isGreaterThan(0)),
  matrix: Schema.Tuple([
    Schema.Finite,
    Schema.Finite,
    Schema.Finite,
    Schema.Finite,
    Schema.Finite,
    Schema.Finite,
  ]),
  clip: PinPath,
  smooth: Schema.Boolean,
};
export const PinFilter = Schema.Struct({
  type: Schema.Literals(["dropShadow", "glow"]),
  colour: HexColour,
  alpha: Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 })),
  blurX: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)),
  blurY: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)),
  passes: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 31 })),
  strength: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)),
  angle: Schema.Finite,
  distance: Schema.Finite,
  knockout: Schema.Boolean,
});
export type PinFilter = typeof PinFilter.Type;
export const PinFilteredLayer = Schema.TaggedUnion({ Fill: fill, Stroke: stroke, Image: image });
export type PinFilteredLayer = typeof PinFilteredLayer.Type;
export const PinLayer = Schema.TaggedUnion({
  Fill: fill,
  Stroke: stroke,
  Image: image,
  Clip: { clips: Schema.NonEmptyArray(PinPath), layers: Schema.NonEmptyArray(PinPaintLayer) },
  Filter: {
    filters: Schema.NonEmptyArray(PinFilter),
    layers: Schema.NonEmptyArray(PinFilteredLayer),
  },
});
export type PinLayer = typeof PinLayer.Type;

export const PinSymbol = Schema.Struct({
  id: PinSymbolId,
  frame: Schema.Natural,
  viewBox: ViewBox,
  layers: Schema.NonEmptyArray(PinLayer),
});
export type PinSymbol = typeof PinSymbol.Type;

// The interface elements of the game's menu movies, in the layer model of the pin symbols.
export const UiSymbol = Schema.Struct({
  name: UiElementName,
  viewBox: ViewBox,
  layers: Schema.NonEmptyArray(PinLayer),
});
export type UiSymbol = typeof UiSymbol.Type;

export const UiFrame = Schema.Struct({
  ...UiSymbol.fields,
  // Stage pixels from each edge.
  slice: Schema.Finite.check(Schema.isGreaterThan(0)),
  // The centre slice is drawn too.
  fill: Schema.Boolean,
});
export type UiFrame = typeof UiFrame.Type;

// Data builders shared by the unit and browser tests. No `node:` imports and no browser globals;
// app-free: it imports nothing but `effect` and the schemas.
import { Schema } from "effect";
import { Feature, PinSymbol, UiSymbol } from "../src/data/schema.ts";

interface PinOptions {
  readonly z?: number;
  readonly expansion?: Feature["expansion"];
  readonly nameStringId?: string;
}

/** A pin of the fixture region, encoded as the features file holds it. */
export const featureJson = (
  tag: string,
  pinType: string,
  x = 0,
  y = 0,
  { z = 0, expansion = "base", nameStringId }: PinOptions = {},
): typeof Feature.Encoded => ({
  id: `fixture-land/${pinType}/${tag}`,
  sourceTag: tag,
  kind: "pin",
  pinType,
  position: { x, y, z },
  ...(nameStringId === undefined ? {} : { nameStringId }),
  expansion,
  source: {
    bundle: "startup.bundle",
    depotPath: "game/hub_pins/fixture_land.w2em",
    recordIndex: 0,
    contentHash: "0123456789abcdef",
  },
});

/** The same pin, decoded. */
export const feature = (...args: Parameters<typeof featureJson>): Feature =>
  Schema.decodeSync(Feature)(featureJson(...args));

/** A synthetic pin symbol: an orange ring from 40 to 100 twips round its origin. */
export const ringSymbol = (id: string): PinSymbol =>
  Schema.decodeSync(PinSymbol)({
    id,
    frame: 0,
    viewBox: [-100, -100, 200, 200],
    layers: [
      {
        _tag: "Fill",
        d: "M-100 -100L100 -100L100 100L-100 100L-100 -100ZM40 -40L-40 -40L-40 40L40 40L40 -40Z",
        paint: { colour: "#ff9900", role: "quest" },
      },
    ],
  });

/** A synthetic selection glow: an opaque rectangle centred on the origin, in twips. */
export const glowSymbol = (halfWidth: number, halfHeight = halfWidth): UiSymbol =>
  Schema.decodeSync(UiSymbol)({
    name: "pinGlow",
    viewBox: [-halfWidth, -halfHeight, 2 * halfWidth, 2 * halfHeight],
    layers: [
      {
        _tag: "Fill",
        d: `M${-halfWidth} ${-halfHeight}L${halfWidth} ${-halfHeight}L${halfWidth} ${halfHeight}L${-halfWidth} ${halfHeight}L${-halfWidth} ${-halfHeight}Z`,
        paint: { colour: "#123456" },
      },
    ],
  });

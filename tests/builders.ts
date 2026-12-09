// Data builders shared by the unit and browser tests. No `node:` imports and no browser globals;
// app-free: it imports nothing but `effect` and the schemas.
import { Schema } from "effect";
import { Feature } from "../src/data/schema.ts";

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

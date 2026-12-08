import { Schema } from "effect";
import { type Expansion, type StringId, WorldPosition } from "../../src/data/schema.ts";
import type { RawFeature } from "./ids.ts";
import type { RawPin } from "./pins.ts";

const decodePosition = Schema.decodeSync(WorldPosition);

/**
 * The localisation key of a pin's own name, the rule of `docs/data-sources.md`,
 * section Display names: `map_location_` and the lower-cased `entityName`.
 */
export function pinNameKey(entityName: string): string {
  return `map_location_${entityName.toLowerCase()}`;
}

/**
 * `pin` as a feature without an ID: its tag is the stored `entityName`, its pin
 * type the `entityType`. A pin without a teleport has no `teleportPosition`
 * key, and one without a name no `nameStringId` key.
 */
export function pinFeature(
  pin: RawPin,
  expansion: Expansion,
  nameStringId: StringId | undefined,
): RawFeature {
  return {
    sourceTag: pin.entityName,
    kind: "pin",
    pinType: pin.entityType,
    position: decodePosition(pin.position),
    ...(pin.teleport === undefined
      ? {}
      : { teleportPosition: decodePosition(pin.teleport.position) }),
    ...(nameStringId === undefined ? {} : { nameStringId }),
    expansion,
    source: pin.source,
  };
}

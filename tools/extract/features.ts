import { Schema } from "effect";
import {
  type Expansion,
  type Feature,
  FeaturesFile,
  type StringId,
  WorldPosition,
} from "../../src/data/schema.ts";
import { writeHashed } from "../hash.ts";
import { type RawFeature, assignFeatureIds } from "./ids.ts";
import { stableJson } from "./json.ts";
import { type RawPin, readPinFile } from "./pins.ts";
import type { RegionSource } from "./regions.ts";
import type { ExtractContext } from "./run.ts";

const decodePosition = Schema.decodeSync(WorldPosition);
const encodeFeatures = Schema.encodeSync(FeaturesFile);

/**
 * The localisation key of a pin's own name, the rule of `docs/data-sources.md`,
 * section Display names: `map_location_` and the lower-cased `entityName`.
 */
export function pinNameKey(entityName: string): string {
  return `map_location_${entityName.toLowerCase()}`;
}

/** The key of a pin's own description: `pinNameKey` with `map_description_` in place of `map_location_`. */
export function pinDescriptionKey(entityName: string): string {
  return `map_description_${entityName.toLowerCase()}`;
}

/**
 * `pin` as a feature without an ID: its tag is the stored `entityName`, its pin
 * type the `entityType`. A pin without a teleport has no `teleportPosition`
 * key, one without a name no `nameStringId` key, and one without a description
 * of its own no `descriptionStringId` key.
 */
export function pinFeature(
  pin: RawPin,
  expansion: Expansion,
  nameStringId: StringId | undefined,
  descriptionStringId?: StringId,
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
    ...(descriptionStringId === undefined ? {} : { descriptionStringId }),
  };
}

/** What the features stage read for one region: its features by ID. */
export interface RegionFeatures {
  readonly features: ReadonlyArray<Feature>;
}

/**
 * Writes `features` of `region` as `features.<hash>.json` into `regionDir`,
 * once the interior stage has given the indoor ones their floor, and returns
 * the file name.
 */
export function writeFeatures(
  region: RegionSource,
  regionDir: string,
  features: ReadonlyArray<Feature>,
): string {
  return writeHashed(
    regionDir,
    "features",
    "json",
    stableJson(encodeFeatures({ region: region.id, features })),
  );
}

/**
 * The features stage: every record of `region`'s pin files as a feature with
 * the file's expansion, its stable ID and its name. A pin is named by its
 * stored `entityCustomNameId` when the English table has that ID, otherwise
 * by the key `pinNameKey(entityName)`; a custom name the table lacks is an
 * unresolved row naming the pin. A pin has the description of the key
 * `pinDescriptionKey(entityName)` when the English table has it. `placed` are
 * features read from the world layers (`collectibles.ts`), given IDs with the
 * pins. Adds the collisions and the region's `pins` row to the coverage and
 * returns the features; `writeFeatures` writes them.
 *
 * Throws what the readers throw, and a plain `Error` when two features get the
 * same ID.
 */
export function buildFeatures(
  context: ExtractContext,
  region: RegionSource,
  placed: ReadonlyArray<RawFeature> = [],
): RegionFeatures {
  const { game, english, coverage } = context;
  const pinName = (pin: RawPin): StringId | undefined => {
    const { customNameId, source } = pin;
    if (customNameId !== undefined) {
      if (english.strings.has(customNameId)) {
        return context.useString(customNameId);
      }
      coverage.unresolved({
        kind: "pin-custom-name",
        reference: `${source.depotPath}#${source.recordIndex}`,
        reason: `string ${customNameId} is not in the English table`,
      });
    }
    return context.useKey(pinNameKey(pin.entityName));
  };

  const records = region.pinFiles.flatMap(({ depotPath, expansion }) =>
    readPinFile(game, depotPath).map((pin) =>
      pinFeature(pin, expansion, pinName(pin), context.useKey(pinDescriptionKey(pin.entityName))),
    ),
  );

  const { features, collisions } = assignFeatureIds(region.id, [...records, ...placed]);
  for (const collision of collisions) {
    coverage.collision(collision);
  }
  coverage.source({
    family: "pins",
    region: region.id,
    found: records.length,
    emitted: features.length - placed.length,
  });
  return { features };
}

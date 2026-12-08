import type { SourceRef } from "../../src/data/schema.ts";
import { contentHash } from "../hash.ts";
import { type Resource, parseResource } from "./cr2w.ts";
import type { Game } from "./game.ts";
import { type Vector3, rootFields } from "./stored-fields.ts";

/** One record of a `.w2em` pin file, as stored. */
export interface RawPin {
  readonly source: SourceRef;
  readonly entityName: string;
  readonly entityType: string;
  readonly entityTags: ReadonlyArray<string>;
  readonly position: Vector3;
  readonly radius: number | undefined;
  readonly customNameId: number | undefined;
  readonly fastTravelSpotName: string | undefined;
  readonly fastTravelGroupName: string | undefined;
  /** Set when the record stores a waypoint position. */
  readonly teleport:
    | {
        readonly tag: string;
        readonly position: Vector3;
        readonly rotation: { readonly pitch: number; readonly yaw: number; readonly roll: number };
      }
    | undefined;
}

/** The class of a pin file's chunk; the fixture writers use it too. */
export const PINS_CLASS = "CEntityMapPinsResource";

/**
 * The records of a parsed `.w2em` pin file in stored order, the layout of
 * `docs/data-sources.md`, section Pin resources, part Entity pins.
 * `source.contentHash` is the caller's hash of the resource's bytes. A field
 * of the wrong type is corrupt input naming the record and the field.
 */
export function readHubPins(
  resource: Resource,
  source: Omit<SourceRef, "recordIndex">,
): ReadonlyArray<RawPin> {
  // A file with no pins stores no property at all, such as `island_of_mist.w2em`.
  const records = rootFields(resource, PINS_CLASS).records("mappinsInfo");
  return records.map((record, recordIndex) => {
    const entityName = record.required("entityName", record.string);
    const entityType = record.required("entityType", record.string);
    const position = record.required("entityPosition", record.vector);
    const teleportPosition = record.vector("fastTravelTeleportWayPointPosition");
    const tag = record.string("fastTravelTeleportWayPointTag") ?? "";
    // `EulerAngles` with the stored names `Pitch`, `Yaw` and `Roll`; one that is not stored is 0.
    const angles = record.struct("fastTravelTeleportWayPointRotation");
    const rotation = {
      pitch: angles?.number("Pitch") ?? 0,
      yaw: angles?.number("Yaw") ?? 0,
      roll: angles?.number("Roll") ?? 0,
    };
    return {
      source: { ...source, recordIndex },
      entityName,
      entityType,
      entityTags: record.strings("entityTags") ?? [],
      position,
      radius: record.number("entityRadius"),
      customNameId: record.number("entityCustomNameId"),
      fastTravelSpotName: record.string("fastTravelSpotName"),
      fastTravelGroupName: record.string("fastTravelGroupName"),
      teleport:
        teleportPosition === undefined ? undefined : { tag, position: teleportPosition, rotation },
    };
  });
}

/**
 * The records of the `.w2em` pin file at `depotPath`, read through `game`,
 * with the bundle that holds it and the hash of its bytes as their source.
 * Throws what `game.load`, `parseResource` and `readHubPins` throw.
 */
export function readPinFile(game: Game, depotPath: string): ReadonlyArray<RawPin> {
  const { bundle, bytes } = game.load(depotPath);
  return readHubPins(parseResource(bytes, depotPath), {
    bundle,
    depotPath,
    contentHash: contentHash(bytes),
  });
}

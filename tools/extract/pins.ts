import type { SourceRef } from "../../src/data/schema.ts";
import { type Resource, isRecord, vectorOf } from "./cr2w.ts";
import { CorruptInput } from "./errors.ts";

interface Vector {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** One record of a `.w2em` pin file, as stored. */
export interface RawPin {
  readonly source: SourceRef;
  readonly entityName: string;
  readonly entityType: string;
  readonly entityTags: ReadonlyArray<string>;
  readonly position: Vector;
  readonly radius: number | undefined;
  readonly customNameId: number | undefined;
  readonly fastTravelSpotName: string | undefined;
  readonly fastTravelGroupName: string | undefined;
  /** Set when the record stores a waypoint position. */
  readonly teleport:
    | {
        readonly tag: string;
        readonly position: Vector;
        readonly rotation: { readonly pitch: number; readonly yaw: number; readonly roll: number };
      }
    | undefined;
}

const PINS_CLASS = "CEntityMapPinsResource";

const isString = (value: unknown): value is string => typeof value === "string";
const isNumber = (value: unknown): value is number => typeof value === "number";
const isStrings = (value: unknown): value is ReadonlyArray<string> =>
  Array.isArray(value) && value.every(isString);

/**
 * The records of a parsed `.w2em` pin file in stored order, the layout of
 * `docs/data-sources.md`, section Pin resources, part Entity pins.
 * `source.contentHash` is the caller's hash of the resource's bytes. A field
 * of the wrong type is corrupt input naming the record and the field; the
 * values are already decoded, so the offset is 0.
 */
export function readHubPins(
  resource: Resource,
  source: { readonly bundle: string; readonly depotPath: string; readonly contentHash: string },
): ReadonlyArray<RawPin> {
  const corrupt = (reason: string): CorruptInput =>
    new CorruptInput({ file: resource.file, offset: 0, reason });
  const root = resource.chunks[0];
  if (root?.className !== PINS_CLASS) {
    throw corrupt(
      `${root === undefined ? "there is no chunk 0" : `chunk 0 is a ${root.className}`}, where a ${PINS_CLASS} belongs`,
    );
  }
  const list = root.properties["mappinsInfo"];
  // A file with no pins stores no property at all, such as `island_of_mist.w2em`.
  if (list === undefined) {
    return [];
  }
  if (!Array.isArray(list)) {
    throw corrupt("mappinsInfo is not an array");
  }
  return list.map((record: unknown, recordIndex) => {
    if (!isRecord(record)) {
      throw corrupt(`record ${recordIndex} is not a struct`);
    }
    const wrong = (field: string, problem: string): CorruptInput =>
      corrupt(`record ${recordIndex}: ${field} ${problem}`);
    const optional = <T>(
      field: string,
      is: (value: unknown) => value is T,
      what: string,
    ): T | undefined => {
      const value = record[field];
      if (value !== undefined && !is(value)) {
        throw wrong(field, `is not ${what}`);
      }
      return value;
    };
    const required = <T>(field: string, is: (value: unknown) => value is T, what: string): T => {
      const value = optional(field, is, what);
      if (value === undefined) {
        throw wrong(field, "is missing");
      }
      return value;
    };
    const vector = (field: string): Vector | undefined => {
      const value = record[field];
      if (value === undefined) {
        return undefined;
      }
      const stored = vectorOf(value);
      if (stored === undefined || ![stored.x, stored.y, stored.z].every(Number.isFinite)) {
        throw wrong(field, "is not a vector of finite numbers");
      }
      return stored;
    };

    const entityName = required("entityName", isString, "a name");
    const entityType = required("entityType", isString, "a name");
    const position = vector("entityPosition");
    if (position === undefined) {
      throw wrong("entityPosition", "is missing");
    }
    const teleportPosition = vector("fastTravelTeleportWayPointPosition");
    const tag = optional("fastTravelTeleportWayPointTag", isString, "a name") ?? "";
    // `EulerAngles` with the stored names `Pitch`, `Yaw` and `Roll`; one that is not stored is 0.
    const angles = optional("fastTravelTeleportWayPointRotation", isRecord, "a struct") ?? {};
    const angle = (name: string): number => {
      const value = angles[name] ?? 0;
      if (!isNumber(value)) {
        throw wrong("fastTravelTeleportWayPointRotation", `has a ${name} that is not a number`);
      }
      return value;
    };
    const rotation = { pitch: angle("Pitch"), yaw: angle("Yaw"), roll: angle("Roll") };

    return {
      source: { ...source, recordIndex },
      entityName,
      entityType,
      entityTags: optional("entityTags", isStrings, "a list of tags") ?? [],
      position,
      radius: optional("entityRadius", isNumber, "a number"),
      customNameId: optional("entityCustomNameId", isNumber, "a number"),
      fastTravelSpotName: optional("fastTravelSpotName", isString, "a name"),
      fastTravelGroupName: optional("fastTravelGroupName", isString, "a name"),
      teleport:
        teleportPosition === undefined ? undefined : { tag, position: teleportPosition, rotation },
    };
  });
}

import { PINS_CLASS } from "../extract/pins.ts";
import { AREAS_CLASS, PINS_MOUNTER_CLASS } from "../extract/regions.ts";
import { type FixtureValue, prop, writeResource } from "./write-resource.ts";

/** A resource of one chunk of class `className` with no properties, such as a world file that only has to exist. */
export const emptyResource = (className: string): Uint8Array =>
  writeResource({ chunks: [{ className, properties: [] }] });

/** One `SAreaMapPinInfo` record of `game/world.w2am`; `worldPath` is written as given, in backslashes like the game's. */
export const areaRecord = (
  areaType: number,
  areaName: string,
  worldPath: string,
  key?: string,
): FixtureValue => ({
  struct: [
    prop("areaType", "Int32", areaType),
    prop("areaName", "CName", areaName),
    prop("worldPath", "String", worldPath),
    ...(key === undefined ? [] : [prop("localisationName", "CName", key)]),
  ],
});

/** `game/world.w2am`: one `CAreaMapPinsResource` chunk holding `records`. */
export const areaFile = (records: ReadonlyArray<FixtureValue>): Uint8Array =>
  writeResource({
    chunks: [
      {
        className: AREAS_CLASS,
        properties: [prop("mappinsInfo", "array:2,0,SAreaMapPinInfo", records)],
      },
    ],
  });

/** A `.reddlc` whose `CDLCDefinition` mounts the pin files of `world` with one `CR4MappinsDLCMounter`. */
export const pinsMounter = (world: string, pins: string, questPins?: string): Uint8Array =>
  writeResource({
    imports: [
      { path: world, className: "CGameWorld", flags: 4 },
      { path: pins, className: PINS_CLASS, flags: 4 },
      ...(questPins === undefined
        ? []
        : [{ path: questPins, className: "CQuestMapPinsResource", flags: 4 }]),
    ],
    chunks: [
      {
        className: "CDLCDefinition",
        properties: [prop("mounters", "array:2,0,ptr:IGameplayDLCMounter", [{ chunk: 1 }])],
      },
      {
        className: PINS_MOUNTER_CLASS,
        parent: 0,
        properties: [
          prop("worldFilePath", "soft:CWorld", { import: 0 }),
          prop("mappinsFilePath", `soft:${PINS_CLASS}`, { import: 1 }),
          ...(questPins === undefined
            ? []
            : [prop("questMappinsFilePath", "soft:CQuestMapPinsResource", { import: 2 })]),
        ],
      },
    ],
  });

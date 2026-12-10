import { PINS_CLASS } from "../extract/pins.ts";
import { QUEST_PINS_CLASS } from "../extract/quests.ts";
import { AREAS_CLASS, PINS_MOUNTER_CLASS, WORLD_DESCRIPTION_CLASS } from "../extract/regions.ts";
import { type FixtureValue, optionalProp, prop, writeResource } from "./write-resource.ts";

/** Classes no reader checks; the fixtures write them as the game stores them. */
export const WORLD_CLASS = "CGameWorld";
export const DLC_DEFINITION_CLASS = "CDLCDefinition";

/** A resource of one chunk of class `className` with no properties, such as a world file that only has to exist. */
export const emptyResource = (className: string): Uint8Array =>
  writeResource({ chunks: [{ className, properties: [] }] });

/** One `SAreaMapPinInfo` record of `game/world.w2am`; `worldPath` is written as given, in backslashes like the game's. */
export const areaRecord = (
  areaType: number,
  areaName: string,
  worldPath: string,
  key?: string,
  flashAreaName?: string,
): FixtureValue => ({
  struct: [
    prop("areaType", "Int32", areaType),
    prop("areaName", "CName", areaName),
    prop("worldPath", "String", worldPath),
    ...optionalProp("flashAreaName", "String", flashAreaName),
    ...optionalProp("localisationName", "CName", key),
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

/** A `.w2em` pin file: one `CEntityMapPinsResource` chunk holding `records`, each an `SEntityMapPinInfo` struct. */
export const pinFile = (records: ReadonlyArray<FixtureValue>): Uint8Array =>
  writeResource({
    chunks: [
      {
        className: PINS_CLASS,
        properties: [prop("mappinsInfo", "array:2,0,SEntityMapPinInfo", records)],
      },
    ],
  });

/** A `.reddlc` whose `CDLCDefinition` mounts the pin files of `world` with one `CR4MappinsDLCMounter`. */
export const pinsMounter = (world: string, pins: string, questPins?: string): Uint8Array =>
  writeResource({
    imports: [
      { path: world, className: WORLD_CLASS, flags: 4 },
      { path: pins, className: PINS_CLASS, flags: 4 },
      ...(questPins === undefined
        ? []
        : [{ path: questPins, className: QUEST_PINS_CLASS, flags: 4 }]),
    ],
    chunks: [
      {
        className: DLC_DEFINITION_CLASS,
        properties: [prop("mounters", "array:2,0,ptr:IGameplayDLCMounter", [{ chunk: 1 }])],
      },
      {
        className: PINS_MOUNTER_CLASS,
        parent: 0,
        properties: [
          prop("worldFilePath", "soft:CWorld", { import: 0 }),
          prop("mappinsFilePath", `soft:${PINS_CLASS}`, { import: 1 }),
          ...optionalProp(
            "questMappinsFilePath",
            `soft:${QUEST_PINS_CLASS}`,
            questPins === undefined ? undefined : { import: 2 },
          ),
        ],
      },
    ],
  });

/**
 * A `.reddlc` like `dlc/bob/activation_bob.reddlc`: a `CDLCDefinition` and a
 * `CR4WorldDescriptionDLC` whose `mapPinInfo` names one area. Like the game's,
 * the record stores no `areaType`.
 */
export const worldDescription = (areaName: string, worldPath: string, key: string): Uint8Array =>
  writeResource({
    chunks: [
      { className: DLC_DEFINITION_CLASS, properties: [] },
      {
        className: WORLD_DESCRIPTION_CLASS,
        parent: 0,
        properties: [
          prop("mapPinInfo", "SAreaMapPinInfo", {
            struct: [
              prop("areaName", "CName", areaName),
              prop("worldPath", "String", worldPath),
              prop("localisationName", "CName", key),
            ],
          }),
        ],
      },
    ],
  });

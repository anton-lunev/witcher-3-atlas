import { posix } from "node:path";
import { Order, Schema } from "effect";
import { type Expansion, RegionId } from "../../src/data/schema.ts";
import { parseResource } from "./cr2w.ts";
import { MissingResource } from "./errors.ts";
import type { Game } from "./game.ts";
import { type StoredFields, chunkFields, rootFields } from "./stored-fields.ts";

/** A `.w2em` pin file of a region and the expansion it comes with. */
export interface PinFile {
  readonly depotPath: string;
  readonly expansion: Expansion;
}

/** One world of the game, the files that hold its pins and the areas that name it. */
export interface RegionSource {
  readonly id: RegionId;
  readonly gameWorld: string;
  readonly worldDirs: ReadonlyArray<string>;
  readonly areaNames: ReadonlyArray<string>;
  readonly nameKeys: ReadonlyArray<string>;
  readonly pinFiles: ReadonlyArray<PinFile>;
  readonly questPinFiles: ReadonlyArray<string>;
}

/** One `SAreaMapPinInfo` record, the layout of `docs/data-sources.md`, section Pin resources, part World areas. */
export interface AreaRecord {
  readonly areaName: string;
  /** A depot path in forward slashes. */
  readonly worldPath: string;
  readonly nameKey: string | undefined;
  /** The depot path of the file that holds the record. */
  readonly source: string;
  readonly worldFound: boolean;
}

/** The depot path of the base game's area list; the fixture writers use it too. */
export const AREAS_FILE = "game/world.w2am";
/** The classes the readers choose chunks by; the fixture writers use them too. */
export const AREAS_CLASS = "CAreaMapPinsResource";
export const WORLD_DESCRIPTION_CLASS = "CR4WorldDescriptionDLC";
export const PINS_MOUNTER_CLASS = "CR4MappinsDLCMounter";
const DLC_SUFFIX = ".reddlc";
const WORLD_SUFFIX = ".w2w";

/** Region IDs that are not the world name with `-` for `_`. */
const NAMED_REGIONS: ReadonlyMap<string, string> = new Map([
  ["novigrad", "velen-novigrad"],
  ["prolog_village", "white-orchard"],
  ["wyzima_castle", "vizima"],
  ["bob", "toussaint"],
]);

const EXPANSION_FOLDERS: ReadonlyArray<readonly [string, Expansion]> = [
  ["dlc/ep1/", "hearts-of-stone"],
  ["dlc/bob/", "blood-and-wine"],
];

/** The atlas's ID for the world whose file has the base name `gameWorld`: a fixed name for four worlds, otherwise `gameWorld` with each `_` replaced by `-`. */
export function regionIdFor(gameWorld: string): RegionId {
  return Schema.decodeSync(RegionId)(
    NAMED_REGIONS.get(gameWorld) ?? gameWorld.replaceAll("_", "-"),
  );
}

/** The expansion whose folder holds `depotPath`; `base` outside `dlc/ep1/` and `dlc/bob/`. */
export function expansionOf(depotPath: string): Expansion {
  return EXPANSION_FOLDERS.find(([folder]) => depotPath.startsWith(folder))?.[1] ?? "base";
}

/** The stored properties of every chunk of class `className` in the `.reddlc` files, files in depot path order, then chunks in chunk order. */
function dlcChunks(
  game: Game,
  className: string,
): ReadonlyArray<{ readonly file: string; readonly fields: StoredFields }> {
  return game.list(DLC_SUFFIX).flatMap(({ entry: { path } }) => {
    const resource = parseResource(game.read(path), path);
    return resource.chunks
      .filter((chunk) => chunk.className === className)
      .map((chunk) => ({ file: path, fields: chunkFields(resource, chunk) }));
  });
}

function areaRecord(game: Game, source: string, record: StoredFields): AreaRecord {
  const worldPath = record.required("worldPath", record.string).replaceAll("\\", "/");
  return {
    areaName: record.required("areaName", record.string),
    worldPath,
    nameKey: record.string("localisationName"),
    source,
    worldFound: game.find(worldPath) !== undefined,
  };
}

const byAreaType = Order.mapInput(
  Order.Number,
  (record: StoredFields) => record.number("areaType") ?? 0,
);

/**
 * Every area record of the game data: the `mappinsInfo` records of
 * `game/world.w2am` by `areaType`, a missing one counting as 0, then by record
 * index; then the `mapPinInfo` of each `CR4WorldDescriptionDLC` chunk of the
 * `.reddlc` files, files in depot path order, then chunks in chunk order.
 */
export function readAreas(game: Game): ReadonlyArray<AreaRecord> {
  const resource = parseResource(game.read(AREAS_FILE), AREAS_FILE);
  // `toSorted` is stable, so records of one area type stay in record order.
  const base = rootFields(resource, AREAS_CLASS)
    .records("mappinsInfo")
    .toSorted(byAreaType)
    .map((record) => areaRecord(game, AREAS_FILE, record));
  const expansions = dlcChunks(game, WORLD_DESCRIPTION_CLASS).map(({ file, fields }) =>
    areaRecord(game, file, fields.required("mapPinInfo", fields.struct)),
  );
  return [...base, ...expansions];
}

interface RegionDraft {
  readonly worldDirs: Set<string>;
  readonly areaNames: Array<string>;
  readonly nameKeys: Set<string>;
  readonly pinFiles: Set<string>;
  readonly questPinFiles: Set<string>;
}

const byId = Order.mapInput(Order.String, (region: RegionSource) => region.id);

/** `depotPath`, which the game data refers to; a missing resource when no bundle holds it. */
function stored(game: Game, depotPath: string): string {
  if (game.find(depotPath) === undefined) {
    throw new MissingResource({ depotPath });
  }
  return depotPath;
}

/**
 * The game's regions, one per world file base name (`gameWorld`), from the
 * areas whose world file is in the game and the `CR4MappinsDLCMounter` chunks
 * of the `.reddlc` files whose world file is in the game. A region's pin files
 * are `game/hub_pins/<gameWorld>.w2em` and `.w2qm` when the game has them and
 * the files its mounters name, which must be in the game. Folder names and pin
 * files are distinct and sorted, area names in `readAreas` order, name keys
 * distinct in that order; regions are sorted by ID. Strings are compared by
 * code unit.
 */
export function discoverRegions(game: Game): ReadonlyArray<RegionSource> {
  const drafts = new Map<string, RegionDraft>();
  const ifStored = (depotPath: string): ReadonlyArray<string> =>
    game.find(depotPath) === undefined ? [] : [depotPath];
  const regionOf = (worldPath: string): RegionDraft => {
    const gameWorld = posix.basename(worldPath, WORLD_SUFFIX);
    let draft = drafts.get(gameWorld);
    if (draft === undefined) {
      draft = {
        worldDirs: new Set(),
        areaNames: [],
        nameKeys: new Set(),
        pinFiles: new Set(ifStored(`game/hub_pins/${gameWorld}.w2em`)),
        questPinFiles: new Set(ifStored(`game/hub_pins/${gameWorld}.w2qm`)),
      };
      drafts.set(gameWorld, draft);
    }
    draft.worldDirs.add(posix.basename(posix.dirname(worldPath)));
    return draft;
  };

  for (const area of readAreas(game)) {
    if (area.worldFound) {
      const draft = regionOf(area.worldPath);
      draft.areaNames.push(area.areaName);
      if (area.nameKey !== undefined) {
        draft.nameKeys.add(area.nameKey);
      }
    }
  }
  for (const { fields } of dlcChunks(game, PINS_MOUNTER_CLASS)) {
    const worldPath = fields.required("worldFilePath", fields.importPath);
    if (game.find(worldPath) === undefined) {
      continue;
    }
    const draft = regionOf(worldPath);
    draft.pinFiles.add(stored(game, fields.required("mappinsFilePath", fields.importPath)));
    const questPins = fields.importPath("questMappinsFilePath");
    if (questPins !== undefined) {
      draft.questPinFiles.add(stored(game, questPins));
    }
  }

  return [...drafts]
    .map(([gameWorld, draft]): RegionSource => ({
      id: regionIdFor(gameWorld),
      gameWorld,
      worldDirs: [...draft.worldDirs].toSorted(Order.String),
      areaNames: draft.areaNames,
      nameKeys: [...draft.nameKeys],
      pinFiles: [...draft.pinFiles]
        .toSorted(Order.String)
        .map((depotPath) => ({ depotPath, expansion: expansionOf(depotPath) })),
      questPinFiles: [...draft.questPinFiles].toSorted(Order.String),
    }))
    .toSorted(byId);
}

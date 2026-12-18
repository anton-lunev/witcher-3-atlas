import { Schema } from "effect";
import {
  CorruptSave,
  ItemId,
  PlaythroughId,
  type SaveDecodeResult,
  SaveFromNewerGame,
  type SaveInventory,
  type SaveSnapshot,
  UnsupportedSaveVersion,
  WorldMetres,
} from "../data/schema.ts";
import { SaveReader } from "./formats/reader.ts";
import {
  SAVE_HEADER_SIZE,
  type SaveBody,
  type SaveRow,
  type SaveVersions,
  readBody,
  readContainer,
  readVersions,
} from "./formats/sav3.ts";

const decodePlaythrough = Schema.decodeSync(PlaythroughId);
const decodeMetres = Schema.decodeSync(WorldMetres);
const decodeItem = Schema.decodeSync(ItemId);

const items = (rows: ReadonlyArray<SaveRow>): SaveInventory["items"] =>
  rows.map(({ item, quantity }) => ({ item: decodeItem(item), quantity }));

const inventory = ({
  items: rows,
  equipped,
  stash,
}: NonNullable<SaveBody["inventory"]>): SaveInventory => ({
  items: items(rows),
  equipped: equipped.map(({ slot, item, seed, abilities }) => ({
    slot,
    item: decodeItem(item),
    seed,
    abilities,
  })),
  ...(stash === undefined ? {} : { stash: items(stash) }),
});

const supported = (version: number): version is SaveSnapshot["saveVersion"] =>
  version === 64 || version === 66 || version === 68;

// The newest game the decoder is known to read; moves when the decoder is updated for a new game version.
export const NEWEST_KNOWN: SaveVersions = {
  saveVersion: 68,
  gameVersion: 29,
  resourceVersion: 164,
};

const newer = (versions: SaveVersions): boolean =>
  versions.saveVersion > NEWEST_KNOWN.saveVersion ||
  versions.gameVersion > NEWEST_KNOWN.gameVersion ||
  versions.resourceVersion > NEWEST_KNOWN.resourceVersion;

const fromNewerGame = (versions: SaveVersions, error?: CorruptSave): SaveDecodeResult => ({
  _tag: "NewerGame",
  error: new SaveFromNewerGame({
    saveVersion: versions.saveVersion,
    gameVersion: versions.gameVersion,
    ...(error === undefined ? {} : { reason: error.reason, offset: error.offset }),
  }),
});

const unsupported = (versions: SaveVersions): SaveDecodeResult =>
  newer(versions)
    ? fromNewerGame(versions)
    : {
        _tag: "UnsupportedVersion",
        error: new UnsupportedSaveVersion({
          saveVersion: versions.saveVersion,
          gameVersion: versions.gameVersion,
        }),
      };

// A file still being written stays truncated, so it is read again whatever its versions.
const corrupt = (error: CorruptSave, versions: SaveVersions | undefined): SaveDecodeResult =>
  versions !== undefined && !error.truncated && newer(versions)
    ? fromNewerGame(versions, error)
    : { _tag: "Corrupt", error };

// A defect, such as a bug that throws something else, is rethrown and never reported as corrupt.
export function decodeSave(bytes: Uint8Array): SaveDecodeResult {
  let versions: SaveVersions | undefined;
  try {
    const body = readContainer(bytes);
    versions = readVersions(body);
    return readSnapshot(body, versions);
  } catch (error) {
    if (error instanceof CorruptSave) return corrupt(error, versions);
    throw error;
  }
}

function readSnapshot(body: Uint8Array, versions: SaveVersions): SaveDecodeResult {
  const { saveVersion } = versions;
  if (!supported(saveVersion)) return unsupported(versions);
  const save = readBody(body, saveVersion);
  if (save.playthrough === undefined) {
    // Version 64 from game version 18 has no playthrough ID, so a switch could not be detected.
    if (saveVersion === 64) return unsupported(versions);
    return new SaveReader(body, SAVE_HEADER_SIZE).fail("saveInfo has no playthroughId", 0);
  }
  if (!/^[0-9a-f]{16}$/.test(save.playthrough)) {
    return new SaveReader(body, SAVE_HEADER_SIZE).fail("the playthroughId is not 16 hex digits", 0);
  }
  const reason = versions.gameVersion > NEWEST_KNOWN.gameVersion ? "newerGame" : "damaged";
  const { player, journal, containers, gwent } = save;
  const snapshot: SaveSnapshot = {
    saveVersion,
    playthrough: decodePlaythrough(save.playthrough),
    world: save.world.replaceAll("\\", "/"),
    ...(save.failures.length === 0
      ? {}
      : { unread: save.failures.map(({ part }) => ({ part, reason })) }),
    ...(player === undefined
      ? {}
      : {
          player: {
            x: decodeMetres(player.x),
            y: decodeMetres(player.y),
            z: decodeMetres(player.z),
            yaw: player.yaw,
            ...(player.level === undefined ? {} : { level: player.level }),
          },
        }),
    ...save.mapPins,
    ...(journal === undefined
      ? {}
      : {
          journal: journal.map(({ guid, parent, status }) =>
            parent === undefined ? { guid, status } : { guid, parent, status },
          ),
        }),
    ...(containers === undefined
      ? {}
      : { opened: containers.flatMap((container) => (container.dynamic ? [] : [container.guid])) }),
    ...(gwent === undefined ? {} : { gwent }),
    ...(save.trackedQuest === undefined ? {} : { trackedQuest: save.trackedQuest }),
    ...(!save.knownRecipes?.length
      ? {}
      : { knownRecipes: save.knownRecipes.map((item) => decodeItem(item)) }),
    ...(save.inventory === undefined ? {} : { inventory: inventory(save.inventory) }),
    ...(save.facts === undefined ? {} : { facts: save.facts }),
  };
  return { _tag: "Decoded", snapshot };
}

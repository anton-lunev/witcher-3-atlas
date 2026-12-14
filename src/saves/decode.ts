import { Schema } from "effect";
import {
  CorruptSave,
  ItemId,
  PlaythroughId,
  type SaveDecodeResult,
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

const unsupported = (versions: SaveVersions): SaveDecodeResult => ({
  _tag: "UnsupportedVersion",
  error: new UnsupportedSaveVersion({
    saveVersion: versions.saveVersion,
    gameVersion: versions.gameVersion,
  }),
});

// A defect, such as a bug that throws something else, is rethrown and never reported as corrupt.
export function decodeSave(bytes: Uint8Array): SaveDecodeResult {
  try {
    const body = readContainer(bytes);
    const versions = readVersions(body);
    const { saveVersion } = versions;
    if (!supported(saveVersion)) return unsupported(versions);
    const save = readBody(body, saveVersion);
    if (save.playthrough === undefined) {
      // Version 64 from game version 18 has no playthrough ID, so a switch could not be detected.
      if (saveVersion === 64) return unsupported(versions);
      return new SaveReader(body, SAVE_HEADER_SIZE).fail("saveInfo has no playthroughId", 0);
    }
    if (!/^[0-9a-f]{16}$/.test(save.playthrough)) {
      return new SaveReader(body, SAVE_HEADER_SIZE).fail(
        "the playthroughId is not 16 hex digits",
        0,
      );
    }
    const { x, y, z, yaw, level } = save.player;
    const snapshot: SaveSnapshot = {
      saveVersion,
      playthrough: decodePlaythrough(save.playthrough),
      world: save.world.replaceAll("\\", "/"),
      player: {
        x: decodeMetres(x),
        y: decodeMetres(y),
        z: decodeMetres(z),
        yaw,
        ...(level === undefined ? {} : { level }),
      },
      known: save.known,
      discovered: save.discovered,
      disabled: save.disabled,
      journal: save.journal.map(({ guid, parent, status }) =>
        parent === undefined ? { guid, status } : { guid, parent, status },
      ),
      opened: save.containers.flatMap((container) => (container.dynamic ? [] : [container.guid])),
      gwent: save.gwent,
      ...(save.trackedQuest === undefined ? {} : { trackedQuest: save.trackedQuest }),
      ...(save.knownRecipes.length === 0
        ? {}
        : { knownRecipes: save.knownRecipes.map((item) => decodeItem(item)) }),
      ...(save.inventory === undefined ? {} : { inventory: inventory(save.inventory) }),
      ...(save.facts === undefined ? {} : { facts: save.facts }),
    };
    return { _tag: "Decoded", snapshot };
  } catch (error) {
    if (error instanceof CorruptSave) return { _tag: "Corrupt", error };
    throw error;
  }
}

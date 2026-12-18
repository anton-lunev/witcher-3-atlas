// No browser import: the unit tests run this module in Node.
import type { BestiaryFile, BestiaryId, SaveSnapshot } from "../data/schema.ts";

// What a save tells the bestiary (docs/data-sources.md, Bestiary, Saves): the journal GUIDs it
// has unlocked, entries' and paragraphs' alike, and the player's level for enemy upscaling.
export interface SaveBestiary {
  readonly unlocked: ReadonlySet<string> | undefined;
  readonly playerLevel: number | undefined;
}

// Undefined without a snapshot: a source made from a progress file has no journal.
export function saveBestiaryOf(snapshot: SaveSnapshot | undefined): SaveBestiary | undefined {
  if (snapshot === undefined) return undefined;
  return {
    unlocked:
      snapshot.journal === undefined
        ? undefined
        : new Set(
            snapshot.journal.flatMap(({ guid, status }) => (status === "inactive" ? [] : [guid])),
          ),
    playerLevel: snapshot.player?.level,
  };
}

// The shipped entries among the unlocked GUIDs; none until the bestiary file is read.
export const knownEntries = (
  unlocked: ReadonlySet<string>,
  file: BestiaryFile | undefined,
): ReadonlySet<BestiaryId> =>
  new Set((file?.entries ?? []).flatMap(({ id }) => (unlocked.has(id) ? [id] : [])));

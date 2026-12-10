import { utf8Text } from "./bytes.ts";
import { CorruptInput } from "./errors.ts";
import type { Game } from "./game.ts";
import { dlcChunks } from "./regions.ts";

/** The base game's table, which `r4Game.ws` loads first (line 716). */
export const QUEST_LEVELS_FILE = "gameplay/globals/quest_levels.csv";

/** The `.reddlc` chunk class whose `questLevelsFilePath` names an add-on's table (`dlcQuestMounter.ws`). */
export const QUEST_MOUNTER_CLASS = "CR4QuestDLCMounter";

/**
 * The rows of a `;`-separated quest level table: the quest's journal `baseName`, then its
 * level. The first line is the header. A blank line is skipped; a row whose level is not a
 * whole number is corrupt input at the offset of its line, in UTF-16 code units of `text`.
 */
export function parseQuestLevels(
  text: string,
  file: string,
): ReadonlyArray<readonly [string, number]> {
  const rows: Array<readonly [string, number]> = [];
  let offset = 0;
  for (const [index, line] of text.split("\n").entries()) {
    const at = offset;
    offset += line.length + 1;
    const row = line.replace(/\r$/, "");
    if (index === 0 || row.trim() === "") continue;
    const separator = row.lastIndexOf(";");
    const level = Number(row.slice(separator + 1).trim());
    if (separator === -1 || !Number.isInteger(level)) {
      throw new CorruptInput({
        file,
        offset: at,
        reason: `the row ${JSON.stringify(row)} has no whole level`,
      });
    }
    rows.push([row.slice(0, separator), level]);
  }
  return rows;
}

/**
 * The suggested level of each quest by its journal `baseName`, as the journal reads it
 * (`journalQuestMenu.ws` lines 567–586): the base table, then the table of each
 * `CR4QuestDLCMounter`, in `.reddlc` path order; a later row of the same name wins, as the
 * game's loop keeps the last match. A table the game lacks is passed over. Levels of 1 or
 * less are left out, as the journal shows none for them (line 617).
 */
export function readQuestLevels(game: Game): ReadonlyMap<string, number> {
  const files = [
    QUEST_LEVELS_FILE,
    ...dlcChunks(game, QUEST_MOUNTER_CLASS).flatMap(({ fields }) => {
      const path = fields.string("questLevelsFilePath");
      return path === undefined ? [] : [path.replaceAll("\\", "/").toLowerCase()];
    }),
  ];
  const levels = new Map<string, number>();
  for (const file of files) {
    if (game.find(file) === undefined) continue;
    for (const [name, level] of parseQuestLevels(utf8Text(game.read(file), file), file)) {
      if (level > 1) {
        levels.set(name, level);
      } else {
        levels.delete(name);
      }
    }
  }
  return levels;
}

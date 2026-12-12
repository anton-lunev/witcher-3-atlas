// Proposes game strings for atlas keys not yet in `src/i18n/game-ui.json` (locales plan, section 3).
// Prints candidate IDs with their English text and their neighbours' for context; a person or
// agent picks one and writes the ID. Never prints or writes any other language.
import { parseArgs } from "node:util";
import { gamePaths } from "../extract/game.ts";
import { readStringTable } from "../extract/locales.ts";
import {
  catalogueFile,
  catalogueLeaves,
  type GameUiMap,
  readGameUiMap,
  readJson,
} from "./catalogue.ts";

export interface Candidate {
  readonly id: number;
  readonly text: string;
  readonly keyed: boolean;
  readonly context: ReadonlyArray<string>;
}

export interface Proposal {
  readonly key: string;
  readonly english: string;
  readonly match: "exact" | "case";
  readonly candidates: ReadonlyArray<Candidate>;
}

const CONTEXT = 2;

export function proposeGameUi(
  english: ReadonlyMap<number, string>,
  keyedIds: ReadonlySet<number>,
  leaves: ReadonlyArray<readonly [string, string]>,
  map: GameUiMap,
): Array<Proposal> {
  const byLower = new Map<string, Array<number>>();
  for (const [id, text] of english) {
    const lower = text.toLowerCase();
    const ids = byLower.get(lower);
    if (ids === undefined) byLower.set(lower, [id]);
    else ids.push(id);
  }
  const candidate = (id: number): Candidate => ({
    id,
    text: english.get(id) ?? "",
    keyed: keyedIds.has(id),
    context: Array.from({ length: CONTEXT * 2 + 1 }, (_, at) => id - CONTEXT + at)
      .filter((near) => near !== id)
      .flatMap((near) => {
        const text = english.get(near);
        return text === undefined ? [] : [`${near}: ${text.slice(0, 60)}`];
      }),
  });
  return leaves.flatMap<Proposal>(([key, value]) => {
    if (key in map || value.includes("{{")) return [];
    const ids = byLower.get(value.toLowerCase()) ?? [];
    if (ids.length === 0) return [];
    const exact = ids.filter((id) => english.get(id) === value);
    return [
      {
        key,
        english: value,
        match: exact.length > 0 ? "exact" : "case",
        candidates: (exact.length > 0 ? exact : ids).map(candidate),
      },
    ];
  });
}

if (import.meta.main) {
  const { positionals } = parseArgs({ args: process.argv.slice(2), allowPositionals: true });
  const [gameRoot] = positionals;
  if (gameRoot === undefined) throw new Error("usage: node tools/i18n/game-ui.ts <game folder>");
  const table = readStringTable(gamePaths(gameRoot).stringTable("en"));
  const proposals = proposeGameUi(
    table.strings,
    new Set(table.keys.values()),
    catalogueLeaves(readJson(catalogueFile("en"))),
    readGameUiMap(),
  );
  process.stdout.write(`${JSON.stringify(proposals, null, 1)}\n`);
}

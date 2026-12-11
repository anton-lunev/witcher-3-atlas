// Lists a locale's drafted keys, every key of its catalogue that `src/i18n/game-ui.json` does not
// take from the game, for the release notes (D8).
import { existsSync } from "node:fs";
import { parseArgs } from "node:util";
import {
  catalogueFile,
  catalogueLeaves,
  type GameUiMap,
  readGameUiMap,
  readJson,
} from "./catalogue.ts";

// A plural form is drafted with its base key: `places_few` belongs to `places`.
const PLURAL = /_(?:zero|one|two|few|many|other)$/u;

export function draftedKeys(
  leaves: ReadonlyArray<readonly [string, string]>,
  map: GameUiMap,
): Array<string> {
  return leaves.flatMap(([key]) => (key.replace(PLURAL, "") in map ? [] : [key]));
}

if (import.meta.main) {
  const { positionals } = parseArgs({ args: process.argv.slice(2), allowPositionals: true });
  const [locale = "ru"] = positionals;
  const file = catalogueFile(locale);
  if (!existsSync(file)) throw new Error(`no catalogue for ${locale}: ${file}`);
  const leaves = catalogueLeaves(readJson(file));
  const drafted = draftedKeys(leaves, readGameUiMap());
  process.stdout.write(
    `${locale}: ${leaves.length - drafted.length} from the game, ${drafted.length} drafted\n${drafted.join("\n")}\n`,
  );
}

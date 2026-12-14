import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { readResource } from "./cr2w.ts";
import type { Game } from "./game.ts";
import { questFiles } from "./quest-graph.ts";
import { chunkFields } from "./stored-fields.ts";

export const FACT_SETTER = "CQuestFactsDBChangingBlock";

// Quoted text of a script, string or name: a fact named in code may be written there.
const QUOTED = /"((?:\\.|[^"\\\r\n])*)"|'((?:\\.|[^'\\\r\n])*)'/g;

// The facts some quest block sets, and every quoted word of the game's scripts.
export function readFactWriters(game: Game): ReadonlySet<string> {
  const facts = new Set<string>();
  for (const { entry } of questFiles(game)) {
    const resource = readResource(game, entry.path);
    for (const chunk of resource.chunks) {
      if (chunk.className !== FACT_SETTER) continue;
      const fact = chunkFields(resource, chunk).string("factID");
      if (fact !== undefined && fact !== "") facts.add(fact);
    }
  }
  const root = join(game.root, "content", "content0", "scripts");
  // A game without loose scripts has no script that writes a fact.
  if (!existsSync(root)) return facts;
  for (const file of readdirSync(root, { recursive: true, encoding: "utf8" })) {
    if (!file.endsWith(".ws")) continue;
    for (const [, text, name] of readFileSync(join(root, file), "latin1").matchAll(QUOTED)) {
      const word = text ?? name;
      if (word !== undefined && word !== "") facts.add(word);
    }
  }
  return facts;
}

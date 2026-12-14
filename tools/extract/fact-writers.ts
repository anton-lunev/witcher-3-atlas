import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { readResource } from "./cr2w.ts";
import type { Game } from "./game.ts";
import { questFiles } from "./quest-graph.ts";
import { chunkFields } from "./stored-fields.ts";

export const FACT_SETTER = "CQuestFactsDBChangingBlock";

// Read comments and literals together so an apostrophe in a comment cannot swallow a name.
const TOKEN = /\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|\w+|\S/g;
const literal = (token: string | undefined) =>
  token !== undefined && token.length >= 2 && (token[0] === '"' || token[0] === "'")
    ? token.slice(1, -1)
    : undefined;

type Pattern = readonly [prefix: string, suffix: string];

function scanScript(source: string, facts: Set<string>, patterns: Array<Pattern>): void {
  const tokens = (source.match(TOKEN) ?? []).filter(
    (token) => !token.startsWith("//") && !token.startsWith("/*"),
  );
  let joined = "";
  for (const [at, token] of tokens.entries()) {
    const word = literal(token);
    if (word !== undefined) {
      facts.add(word);
      joined =
        tokens[at - 1] === "+" && literal(tokens[at - 2]) !== undefined ? joined + word : word;
      facts.add(joined);
    }
    if (token !== "FactsAdd" || tokens[at + 1] !== "(") continue;
    // Only the outermost + operators of the first argument join parts of the fact name.
    let depth = 0;
    let first = at + 2;
    const parts: Array<string | undefined> = [];
    for (let i = first; i < tokens.length; i++) {
      const next = tokens[i];
      if (depth === 0 && (next === "+" || next === "," || next === ")")) {
        parts.push(i === first + 1 ? literal(tokens[first]) : undefined);
        if (next !== "+") break;
        first = i + 1;
      }
      if (next === "(") depth++;
      if (next === ")") depth--;
    }
    const unknown = parts.indexOf(undefined);
    if (unknown === -1) continue;
    const prefix = parts.slice(0, unknown).join("");
    const suffix = parts.slice(parts.lastIndexOf(undefined) + 1).join("");
    if (prefix || suffix) patterns.push([prefix, suffix]);
  }
}

// The facts some quest block sets, and every quoted word of the game's scripts.
export function readFactWriters(game: Game): Pick<ReadonlySet<string>, "has"> {
  const facts = new Set<string>();
  const patterns: Array<Pattern> = [];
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
    if (!file.toLowerCase().endsWith(".ws")) continue;
    scanScript(readFileSync(join(root, file), "latin1"), facts, patterns);
  }
  return {
    has: (fact) =>
      facts.has(fact) ||
      patterns.some(([prefix, suffix]) => fact.startsWith(prefix) && fact.endsWith(suffix)),
  };
}

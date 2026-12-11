// Item lists the game keeps outside its item and loot files (docs/data-sources.md, Item catalogue,
// Static lists): what Geralt knows from the start, the New Game+ diagram swap, account rewards.
// A script counts only where the list is a run of literal names in one function.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseResource } from "./cr2w.ts";
import type { Game } from "./game.ts";
import { chunkFields } from "./stored-fields.ts";

/** The player's template: its entity object holds the starting diagrams and formulae. */
export const PLAYER_TEMPLATE = "characters/player_entities/geralt/geralt_player.w2ent";
export const PLAYER_CLASS = "W3PlayerWitcher";
/** The script whose `AddStartingSchematics` adds the rest, the Blood and Wine ones included. */
export const PLAYER_SCRIPT = "game/player/playerWitcher.ws";
export const STARTING_FUNCTION = "AddStartingSchematics";
/** The script whose `AddWolfNewGamePlusSchematics` swaps in the New Game+ diagrams. */
export const CONTAINER_SCRIPT = "game/gameplay/containers/container.ws";
export const NEW_GAME_PLUS_FUNCTION = "AddWolfNewGamePlusSchematics";
/** The account and platform rewards, by `GameItemName`. */
export const ACCOUNT_REWARDS = /^(?:dlc\/[^/]+\/data\/)?gameplay\/rewards\/rewardsmap\.csv$/;
const ITEM_COLUMN = "GameItemName";

/** The text of a loose script under `content/content0/scripts`, `undefined` when the game has none. */
export function readScript(game: Pick<Game, "root">, path: string): string | undefined {
  try {
    return readFileSync(join(game.root, "content", "content0", "scripts", path), "latin1");
  } catch {
    return undefined;
  }
}

/** The body of the function `name` in `source`, from its opening brace to the matching one. */
export function functionBody(source: string, name: string): string | undefined {
  const head = new RegExp(String.raw`\bfunction\s+${name}\s*\(`).exec(source);
  if (head === null) return undefined;
  const open = source.indexOf("{", head.index);
  if (open < 0) return undefined;
  let depth = 0;
  for (let at = open; at < source.length; at++) {
    if (source[at] === "{") depth++;
    else if (source[at] === "}" && --depth === 0) return source.slice(open + 1, at);
  }
  return undefined;
}

/** The first literal name of each call of `callee` in `body`: `AddCraftingSchematic('X', …)`. */
export const calledWith = (body: string, callee: string): ReadonlyArray<string> =>
  [...body.matchAll(new RegExp(String.raw`\b${callee}\(\s*'([^']+)'`, "g"))].flatMap(
    (match) => match[1] ?? [],
  );

/**
 * The diagrams and formulae Geralt knows from the start: the player template's
 * `craftingSchematics` and `alchemyRecipes`, and the names `AddStartingSchematics` adds.
 */
export function readStartingKnowledge(game: Game): ReadonlySet<string> {
  const known = new Set<string>();
  if (game.find(PLAYER_TEMPLATE) !== undefined) {
    const resource = parseResource(game.read(PLAYER_TEMPLATE), PLAYER_TEMPLATE);
    for (const chunk of resource.chunks) {
      if (chunk.className !== PLAYER_CLASS) continue;
      const fields = chunkFields(resource, chunk);
      for (const name of fields.strings("craftingSchematics") ?? []) known.add(name);
      for (const name of fields.strings("alchemyRecipes") ?? []) known.add(name);
    }
  }
  const body = functionBody(readScript(game, PLAYER_SCRIPT) ?? "", STARTING_FUNCTION) ?? "";
  for (const name of calledWith(body, "AddCraftingSchematic")) known.add(name);
  for (const name of calledWith(body, "AddAlchemyRecipe")) known.add(name);
  return known;
}

/** The text after `open`, an opening bracket, up to its matching `close`. */
function balanced(source: string, open: number, close: string): string | undefined {
  const opener = source[open];
  let depth = 0;
  for (let at = open; at < source.length; at++) {
    if (source[at] === opener) depth++;
    else if (source[at] === close && --depth === 0) return source.slice(open + 1, at);
  }
  return undefined;
}

const SWAP_TEST = /\bitemName\s*==\s*'([^']+)'/g;

/**
 * Each New Game+ diagram and the base diagram it is swapped in for: every `if` of
 * `AddWolfNewGamePlusSchematics` whose condition tests `itemName == 'base'` and whose body, a
 * block or one statement, calls `AddAnItem('item'`. A shape this does not read, a test of two
 * names (`||`), an `if` that adds nothing or a test outside an `if`, throws, so a changed script
 * is never read by half.
 */
export function newGamePlusSwaps(body: string): ReadonlyMap<string, string> {
  const swaps = new Map<string, string>();
  let tests = 0;
  for (const match of body.matchAll(/\bif\s*\(/g)) {
    const open = match.index + match[0].length - 1;
    const condition = balanced(body, open, ")") ?? "";
    const bases = [...condition.matchAll(SWAP_TEST)].flatMap((test) => test[1] ?? []);
    if (bases.length === 0) continue;
    tests += bases.length;
    const [base] = bases;
    if (bases.length > 1 || condition.includes("||")) {
      throw new Error(`a New Game+ swap tests more than one name: if (${condition.trim()})`);
    }
    const after = open + condition.length + 2;
    const start = after + (/^\s*/.exec(body.slice(after))?.[0].length ?? 0);
    const block =
      body[start] === "{"
        ? balanced(body, start, "}")
        : body.slice(start, body.indexOf(";", start));
    const added = calledWith(block ?? "", "AddAnItem");
    if (base === undefined || added.length === 0) {
      throw new Error(`a New Game+ swap adds no item: if (${condition.trim()})`);
    }
    for (const item of added) if (!swaps.has(item)) swaps.set(item, base);
  }
  const all = [...body.matchAll(SWAP_TEST)].length;
  if (all !== tests) {
    throw new Error(`${all - tests} New Game+ tests of itemName stand outside an if's condition`);
  }
  return swaps;
}

/** `newGamePlusSwaps` of the game's container script; none when the game has no loose scripts. */
export function readNewGamePlusSwaps(game: Pick<Game, "root">): ReadonlyMap<string, string> {
  const body = functionBody(readScript(game, CONTAINER_SCRIPT) ?? "", NEW_GAME_PLUS_FUNCTION);
  return body === undefined ? new Map() : newGamePlusSwaps(body);
}

/** The `GameItemName` of every row of the account rewards files. */
export function readAccountRewards(game: Game): ReadonlySet<string> {
  const items = new Set<string>();
  for (const resource of game.list(".csv")) {
    if (!ACCOUNT_REWARDS.test(resource.entry.path)) continue;
    const [header = "", ...rows] = new TextDecoder()
      .decode(game.read(resource.entry.path))
      .split(/\r?\n/);
    const column = header
      .replace(/^\uFEFF/, "")
      .split(";")
      .indexOf(ITEM_COLUMN);
    if (column < 0) continue;
    for (const row of rows) {
      const name = row.split(";")[column]?.trim() ?? "";
      if (name !== "") items.add(name);
    }
  }
  return items;
}

// The abilities the scripts add to one copy of an item, which a save keeps with that copy
// (docs/data-sources.md, Item tooltip, Equipped items).
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Order } from "effect";
import type { Game } from "./game.ts";

export const PARAMS_SCRIPT = "game/gameParams.ws";
/** The `W3GameParams` constant naming the tag of the ability an oil adds to a sword (`r4Player.ws`). */
export const OIL_TAG_PARAM = "OIL_ABILITY_TAG";

export interface CraftedAbilities {
  /** Names an `AddItemCraftedAbility` call passes as a literal or a `theGame.params` constant. */
  readonly names: ReadonlySet<string>;
  /** Tags whose abilities a script adds by tag: the oil's. */
  readonly tags: ReadonlySet<string>;
}

const CALL =
  /\bAddItemCraftedAbility\(\s*[^,()]+(?:\([^()]*\))?\s*,\s*(?:'([^']+)'|theGame\.params\.(\w+)\s*[,)])/g;

export function readCraftedAbilities(game: Pick<Game, "root">): CraftedAbilities {
  const root = join(game.root, "content", "content0", "scripts");
  let files: ReadonlyArray<string>;
  try {
    files = readdirSync(root, { recursive: true, encoding: "utf8" })
      .filter((name) => name.endsWith(".ws"))
      .toSorted(Order.String);
  } catch {
    return { names: new Set(), tags: new Set() };
  }
  const read = (file: string) => readFileSync(join(root, file), "latin1");
  const params = files.some((file) => file.replaceAll("\\", "/") === PARAMS_SCRIPT)
    ? read(PARAMS_SCRIPT)
    : "";
  const param = (constant: string) =>
    new RegExp(String.raw`\bdefault\s+${constant}\s*=\s*'([^']+)'`).exec(params)?.[1];
  const names = new Set<string>();
  for (const file of files) {
    for (const [, literal, constant] of read(file).matchAll(CALL)) {
      const name = literal ?? (constant === undefined ? undefined : param(constant));
      if (name !== undefined) names.add(name);
    }
  }
  const oil = param(OIL_TAG_PARAM);
  return { names, tags: new Set(oil === undefined ? [] : [oil]) };
}

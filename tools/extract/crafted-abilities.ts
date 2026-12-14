import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Order } from "effect";
import { CorruptInput } from "./errors.ts";
import type { Game } from "./game.ts";

const PARAMS_SCRIPT = "game/gameParams.ws";
const OIL_TAG_PARAM = "OIL_ABILITY_TAG";
const CALL = "AddItemCraftedAbility";

export interface CraftedAbilities {
  readonly names: ReadonlySet<string>;
  readonly tags: ReadonlySet<string>;
}

// Keep quoted tokens whole so comments and commas inside a string have no syntax.
const TOKEN = /\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\w+|\S/g;
const tokensOf = (source: string) =>
  (source.match(TOKEN) ?? []).filter((token) => !token.startsWith("//") && !token.startsWith("/*"));

const literal = (token: string | undefined) => /^'([^'\\]+)'$/.exec(token ?? "")?.[1];

function argument(tokens: ReadonlyArray<string>, start: number, file: string): string[] {
  const stack = [")"];
  let first = start;
  let ability: string[] | undefined;
  for (let i = start; i < tokens.length; i++) {
    const token = tokens[i];
    if (token === ";") break;
    if (token === "(" || token === "[") stack.push(token === "(" ? ")" : "]");
    if (stack.length === 1 && (token === "," || token === ")")) {
      if (first === start && i === first) break;
      if (first !== start) ability ??= tokens.slice(first, i);
      first = i + 1;
    }
    if (token === ")" || token === "]") {
      if (stack.pop() !== token) break;
      if (!stack.length) {
        if (ability?.length) return ability;
        break;
      }
    }
  }
  throw new CorruptInput({ file, offset: 0, reason: "Malformed " + CALL + " call" });
}

export function readCraftedAbilities(game: Pick<Game, "root">): CraftedAbilities {
  const root = join(game.root, "content", "content0", "scripts");
  const files = readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(".ws"))
    .map((name) => name.replaceAll("\\", "/"))
    .toSorted(Order.String);
  const read = (file: string) => readFileSync(join(root, file), "latin1");
  const params = tokensOf(read(PARAMS_SCRIPT));
  const param = (constant: string) => {
    const defaults = params.flatMap((token, i) =>
      token === "default" && params[i + 1] === constant ? [i] : [],
    );
    const [at] = defaults;
    if (
      defaults.length === 1 &&
      at !== undefined &&
      params[at + 2] === "=" &&
      params[at + 4] === ";"
    ) {
      const value = literal(params[at + 3]);
      if (value) return value;
    }
    throw new CorruptInput({
      file: PARAMS_SCRIPT,
      offset: 0,
      reason: CALL + " needs a literal default for " + constant,
    });
  };
  const names = new Set<string>();
  for (const file of files) {
    const source = read(file);
    if (!source.includes(CALL)) continue;
    const tokens = tokensOf(source);
    for (const [i, token] of tokens.entries()) {
      if (token !== CALL || tokens[i - 1] === "function" || tokens[i + 1] !== "(") continue;
      const arg = argument(tokens, i + 2, file);
      const name = arg.length === 1 ? literal(arg[0]) : undefined;
      if (name) {
        names.add(name);
        continue;
      }
      const expression = arg.join("");
      const constant = /^theGame\.params\.(\w+)$/.exec(expression)?.[1];
      if (constant) names.add(param(constant));
      // Runtime variables and the params' GetRandom…Ability() rolls (their lists hold only MA_
      // abilities) are covered by the families in item-details.ts.
      else if (/^theGame\.params\.GetRandom(?:Masterwork|Magical)\w*Ability\(\)$/.test(expression))
        continue;
      else if (
        expression.startsWith("theGame.params") ||
        !/^[a-zA-Z_]\w*(?:\.\w+|\[\w+\])*$/.test(expression)
      )
        throw new CorruptInput({
          file,
          offset: 0,
          reason: "Unsupported " + CALL + " argument: " + expression,
        });
    }
  }
  return { names, tags: new Set([param(OIL_TAG_PARAM)]) };
}

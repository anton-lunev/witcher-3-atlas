// The character abilities of `gameplay/abilities/*.xml`: each ability's attribute sums, with those
// its `is_ability` children add (docs/data-sources.md, Monster traits). The first definition of a
// name wins; the `abilities_plus` copies are left out.
import type { Game } from "./game.ts";
import { elementsUnder, parseXml } from "./xml.ts";

export const ABILITY_FILE = /(?:^|\/)gameplay\/abilities\/[^/]+\.xml$/;

// An attribute's `type="base"`, `"mult"` and `"add"` entries, summed (their `min`).
export interface AttributeSum {
  readonly base: number;
  readonly mult: number;
  readonly add: number;
}

const NONE: AttributeSum = { base: 0, mult: 0, add: 0 };

interface OwnAbility {
  readonly attributes: ReadonlyMap<string, AttributeSum>;
  readonly children: ReadonlyArray<string>;
}

export interface Abilities {
  // The ability's attribute sums with its children's, each child counted once per mention.
  readonly sums: (ability: string) => ReadonlyMap<string, AttributeSum>;
  // `CalculateAttributeValue` (types.ws): `base · (1 + mult) + add` over the abilities, each taken
  // `count` times. The `1 +` is the engine's aggregation as far as the scripts show it.
  readonly value: (
    abilities: Iterable<readonly [ability: string, count: number]>,
    attribute: string,
  ) => number;
}

const plus = (one: AttributeSum, two: AttributeSum, times = 1): AttributeSum => ({
  base: one.base + two.base * times,
  mult: one.mult + two.mult * times,
  add: one.add + two.add * times,
});

export function readAbilities(game: Game): Abilities {
  const own = new Map<string, OwnAbility>();
  for (const { entry } of game.list(".xml").filter(({ entry }) => ABILITY_FILE.test(entry.path))) {
    const root = parseXml(game.read(entry.path), entry.path);
    for (const ability of elementsUnder(root, "abilities", "ability")) {
      const name = ability.attributes.get("name");
      if (name === undefined || own.has(name)) continue;
      const attributes = new Map<string, AttributeSum>();
      const children: Array<string> = [];
      for (const child of ability.children) {
        if (child.attributes.get("is_ability") === "true") {
          children.push(child.name);
          continue;
        }
        const type = child.attributes.get("type");
        if (type !== "base" && type !== "mult" && type !== "add") continue;
        const min = Number(child.attributes.get("min") ?? 0);
        if (!Number.isFinite(min)) continue;
        attributes.set(
          child.name,
          plus(attributes.get(child.name) ?? NONE, {
            base: type === "base" ? min : 0,
            mult: type === "mult" ? min : 0,
            add: type === "add" ? min : 0,
          }),
        );
      }
      own.set(name, { attributes, children });
    }
  }
  const memo = new Map<string, ReadonlyMap<string, AttributeSum>>();
  const sumsOf = (name: string, seen: ReadonlySet<string>): ReadonlyMap<string, AttributeSum> => {
    const known = memo.get(name);
    if (known !== undefined) return known;
    const ability = own.get(name);
    if (ability === undefined || seen.has(name)) return new Map();
    const inner = new Set([...seen, name]);
    const sums = new Map(ability.attributes);
    for (const child of ability.children) {
      for (const [attribute, sum] of sumsOf(child, inner)) {
        sums.set(attribute, plus(sums.get(attribute) ?? NONE, sum));
      }
    }
    memo.set(name, sums);
    return sums;
  };
  const sums = (ability: string) => sumsOf(ability, new Set());
  return {
    sums,
    value: (abilities, attribute) => {
      let total = NONE;
      for (const [ability, count] of abilities) {
        total = plus(total, sums(ability).get(attribute) ?? NONE, count);
      }
      return total.base * (1 + total.mult) + total.add;
    },
  };
}

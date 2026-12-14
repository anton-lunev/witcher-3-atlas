import {
  damageTypes,
  gearAt,
  type GearFacts,
  MAX_PLAYER_LEVEL,
  requiredLevel,
} from "../../src/data/gear.ts";
import type { AbilityAttribute, ItemDefinition } from "./loot.ts";

export const LEVELLED: ReadonlySet<string> = new Set([
  "steelsword",
  "silversword",
  "armor",
  "boots",
  "gloves",
  "pants",
  "crossbow",
  "bolt",
]);

export const PRIMARY: ReadonlyMap<string, GearFacts["stat"]> = new Map([
  ["steelsword", "SlashingDamage"],
  ["silversword", "SilverDamage"],
  ["armor", "armor"],
  ["boots", "armor"],
  ["gloves", "armor"],
  ["pants", "armor"],
]);

export interface Totals {
  readonly base: ReadonlyMap<string, { readonly min: number; readonly max: number }>;
  readonly mult: ReadonlyMap<string, { readonly min: number; readonly max: number }>;
}

export function totalsOf(
  abilities: ReadonlyArray<string>,
  attributes: ReadonlyMap<string, ReadonlyArray<AbilityAttribute>> | undefined,
): Totals {
  const base = new Map<string, { min: number; max: number }>();
  const mult = new Map<string, { min: number; max: number }>();
  for (const ability of abilities) {
    for (const attribute of attributes?.get(ability) ?? []) {
      const into =
        attribute.type === "base" || attribute.type === ""
          ? base
          : attribute.type === "mult"
            ? mult
            : undefined;
      if (into === undefined) continue;
      const sum = into.get(attribute.name) ?? { min: 0, max: 0 };
      into.set(attribute.name, {
        min: sum.min + attribute.min,
        max: sum.max + Math.max(attribute.min, attribute.max),
      });
    }
  }
  return { base, mult };
}

const additive = (
  abilities: ReadonlyArray<string>,
  attributes: ReadonlyMap<string, ReadonlyArray<AbilityAttribute>> | undefined,
  name: string,
): number =>
  abilities
    .flatMap((ability) => attributes?.get(ability) ?? [])
    .filter((attribute) => attribute.name === name && attribute.type === "add")
    .reduce((sum, attribute) => sum + attribute.min, 0);

function autogenKind(category: string, tags: ReadonlyArray<string>): string | undefined {
  if (tags.includes("PlayerSteelWeapon")) return "steel";
  if (tags.includes("PlayerSilverWeapon")) return "silver";
  if (category === "armor") return "armor";
  if (category === "boots" || category === "pants") return "pants";
  if (category === "gloves") return "gloves";
  return undefined;
}

const perLevel = (kind: string): string =>
  kind === "steel" || kind === "silver" ? `${kind}_dmg` : `${kind}_armor`;

export type LevelFacts =
  | {
      readonly kind: "fixed" | "range";
      readonly primary:
        | {
            readonly attribute: string;
            readonly added: { readonly min: number; readonly max: number };
          }
        | undefined;
      readonly level: { readonly min: number; readonly max: number };
      readonly merchant: boolean;
    }
  | { readonly kind: "player"; readonly merchant: true };

type Definition = Pick<ItemDefinition, "tags" | "abilities">;
type Attributes = ReadonlyMap<string, ReadonlyArray<AbilityAttribute>> | undefined;
const zero = { min: 0, max: 0 };

export function gearFacts(
  category: string,
  quality: number,
  { tags, abilities }: Definition,
  attributes: Attributes,
): GearFacts | undefined {
  const stat = category === "crossbow" ? "attack_power" : PRIMARY.get(category);
  if (stat === undefined) return undefined;
  const kind = autogenKind(category, tags);
  const totals = totalsOf(abilities, attributes);
  const fixed = stat === "attack_power" ? totals.mult.get(stat) : totals.base.get(stat);
  const ranged = tags.includes("AutogenUseLevelRange");
  const ep1 = tags.includes("EP1");
  const others = damageTypes(category).filter((attribute) => attribute !== stat);
  const other = (base: Totals["base"]) => {
    const sum = (end: "min" | "max") =>
      others.reduce((total, attribute) => total + (base.get(attribute)?.[end] ?? 0), 0);
    return { min: sum("min"), max: sum("max") };
  };
  const otherDamage = other(totals.base);
  const facts: GearFacts = {
    stat,
    ...(category === "boots" || category === "gloves" || category === "pants"
      ? { piece: category }
      : {}),
    ...(otherDamage.min || otherDamage.max ? { otherDamage } : {}),
    ...(ep1 ? { ep1: true } : {}),
    ...(tags.includes("OlgierdSabre") ? { sabre: true } : {}),
    ...(fixed === undefined ? {} : { fixed }),
  };
  if (
    kind === undefined ||
    !tags.includes("Autogen") ||
    abilities.includes(`autogen_${kind}_base`) ||
    abilities.includes(`autogen_fixed_${kind}_base`)
  )
    return facts;
  const base = totalsOf([`autogen_fixed_${kind}_base`], attributes).base;
  const step = totalsOf([`autogen_fixed_${perLevel(kind)}`], attributes).base;
  const extra = base.get(stat) ?? zero;
  const damage = { base: other(base), perLevel: other(step) };
  return {
    ...facts,
    autogen: {
      where: ranged ? "range" : "everywhere",
      ...(ranged
        ? {
            levelMin: Math.round(additive(abilities, attributes, "item_level_min")),
            levelMax: Math.round(additive(abilities, attributes, "item_level_max")),
          }
        : {}),
      levelBonus: ranged
        ? (quality === 5 ? 2 : quality === 4 ? 1 : 0) +
          ((quality === 4 || quality === 5) && ep1 ? 1 : 0)
        : 0,
      base: { min: (fixed?.min ?? 0) + extra.min, max: (fixed?.max ?? 0) + extra.max },
      perLevel: step.get(stat) ?? zero,
      ...(damage.base.min || damage.base.max || damage.perLevel.min || damage.perLevel.max
        ? { otherDamage: damage }
        : {}),
    },
  };
}

export function levelFacts(
  name: string,
  category: string,
  quality: number,
  definition: Definition,
  attributes: Attributes,
): LevelFacts | undefined {
  if (!LEVELLED.has(category)) return undefined;
  const facts = gearFacts(category, quality, definition, attributes);
  if (facts?.autogen?.where === "everywhere") return { kind: "player", merchant: true };
  const low = facts && gearAt(facts, quality, facts.autogen?.levelMin ?? 1, "found");
  const high =
    facts && gearAt(facts, quality, facts.autogen?.levelMax ?? MAX_PLAYER_LEVEL, "found");
  const fallback = (end: "min" | "max") =>
    requiredLevel(category, name, quality, definition.tags, facts?.otherDamage?.[end] ?? 0);
  const from = low?.required.min ?? fallback("min");
  const to = high?.required.max ?? fallback("max");
  const attribute = PRIMARY.get(category);
  return {
    kind: facts?.autogen ? "range" : "fixed",
    primary:
      attribute === undefined
        ? undefined
        : {
            attribute,
            added: facts?.autogen
              ? {
                  min: (low?.stat.min ?? 0) - (facts.fixed?.min ?? 0),
                  max: (high?.stat.max ?? 0) - (facts.fixed?.max ?? 0),
                }
              : zero,
          },
    level: { min: Math.min(from, to), max: Math.max(from, to) },
    merchant: facts?.autogen !== undefined,
  };
}

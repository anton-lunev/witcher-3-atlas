// The main stat and required level of weapons and armour (docs/data-sources.md, Item tooltip): the
// autogen abilities `GenerateItemLevel` adds when an item spawns, and the level the game derives
// from the main stat (`GetItemLevel` in inventoryComponent.ws and gameParams.ws).
import type { AbilityAttribute, ItemDefinition } from "./loot.ts";

const AUTOGEN = "Autogen";
const LEVEL_RANGE = "AutogenUseLevelRange";
const EP1 = "EP1";
const OLGIERD_SABRE = "OlgierdSabre";
/** `MAX_PLAYER_LEVEL` in gameParams.ws. */
export const MAX_PLAYER_LEVEL = 100;

/** The categories whose tooltip shows a required level (`IsItemAnyArmor`, `IsItemWeapon`, `IsItemBolt`). */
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

/** The main stat of a category (`GetItemPrimaryStatImpl`); a crossbow has none. */
export const PRIMARY: ReadonlyMap<string, string> = new Map([
  ["steelsword", "SlashingDamage"],
  ["silversword", "SilverDamage"],
  ["armor", "armor"],
  ["boots", "armor"],
  ["gloves", "armor"],
  ["pants", "armor"],
]);

const STEEL_DAMAGE = [
  "SlashingDamage",
  "BludgeoningDamage",
  "RendingDamage",
  "ElementalDamage",
  "FireDamage",
  "SilverDamage",
  "PiercingDamage",
];
const SILVER_DAMAGE = [
  "SilverDamage",
  "BludgeoningDamage",
  "RendingDamage",
  "ElementalDamage",
  "FireDamage",
  "PiercingDamage",
];
/** `GetItemLevel` of gameParams.ws for bolts, by item name. */
const BOLT_LEVELS: ReadonlyMap<string, number> = new Map([
  ["Tracking Bolt", 2],
  ["Bait Bolt", 2],
  ["Blunt Bolt", 2],
  ["Broadhead Bolt", 10],
  ["Target Point Bolt", 5],
  ["Split Bolt", 15],
  ["Explosive Bolt", 20],
  ["Blunt Bolt Legendary", 5],
  ["Broadhead Bolt Legendary", 20],
  ["Target Point Bolt Legendary", 15],
  ["Split Bolt Legendary", 24],
  ["Explosive Bolt Legendary", 26],
]);
const CROSSBOW_STEPS: ReadonlyArray<readonly [number, number]> = [
  [1.01, 2],
  [1.1, 4],
  [1.2, 8],
  [1.3, 11],
  [1.4, 15],
  [1.5, 19],
  [1.6, 22],
  [1.7, 25],
  [1.8, 27],
  [1.9, 32],
];

/** An attribute's summed `valueBase` and `valueMultiplicative`, at the low and the high end. */
export interface Totals {
  readonly base: ReadonlyMap<string, { readonly min: number; readonly max: number }>;
  readonly mult: ReadonlyMap<string, { readonly min: number; readonly max: number }>;
}

/** The base and multiplicative parts of `abilities`; an attribute without a type is a base value. */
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

/** `GetItemLevel` of gameParams.ws: the level the main stat's base value stands for. */
function statLevel(
  category: string,
  name: string,
  base: (attribute: string) => number,
  mult: (attribute: string) => number,
): number {
  const sum = (names: ReadonlyArray<string>) =>
    names.reduce((total, attribute) => total + (base(attribute) - 1), 0);
  let level = 0;
  if (category === "armor") level = Math.floor(1 + (base("armor") - 25) / 5);
  else if (category === "boots" || category === "pants")
    level = Math.floor(1 + (base("armor") - 5) / 2);
  else if (category === "gloves") level = Math.floor(1 + (base("armor") - 1) / 2);
  else if (category === "silversword") level = Math.ceil(1 + (1 + sum(SILVER_DAMAGE) - 90) / 10);
  else if (category === "steelsword") level = Math.ceil(1 + (1 + sum(STEEL_DAMAGE) - 25) / 8);
  else if (category === "bolt") level = BOLT_LEVELS.get(name) ?? 0;
  else if (category === "crossbow") {
    level = 1;
    for (const [above, step] of CROSSBOW_STEPS) if (mult("attack_power") > above) level = step;
  }
  return Math.min(Math.max(level - 1, 1), MAX_PLAYER_LEVEL);
}

/** `GetItemLevel` of inventoryComponent.ws: the stat's level less the rarity's allowance. */
function requiredLevel(
  category: string,
  name: string,
  quality: number,
  tags: ReadonlyArray<string>,
  base: (attribute: string) => number,
  mult: (attribute: string) => number,
): number {
  let level = statLevel(category, name, base, mult);
  if (category === "bolt") {
    level -= quality === 5 ? 14 : quality === 4 ? 10 : quality === 3 ? 6 : quality === 2 ? 4 : 0;
  } else if (quality === 5) level -= 2;
  else if (quality === 4) level -= 1;
  if (level < 1) level = 1;
  if (tags.includes(OLGIERD_SABRE)) level -= 3;
  if ((quality === 4 || quality === 5) && tags.includes(EP1)) level -= 1;
  return level;
}

/** The autogen ability family `GenerateItemLevel` picks for an item, by tag, then category. */
function autogenKind(category: string, tags: ReadonlyArray<string>): string | undefined {
  if (tags.includes("PlayerSteelWeapon")) return "steel";
  if (tags.includes("PlayerSilverWeapon")) return "silver";
  if (category === "armor") return "armor";
  if (category === "boots" || category === "pants") return "pants";
  if (category === "gloves") return "gloves";
  return undefined;
}

/** The per-level ability suffix of a family: damage for swords, armour for the rest. */
const perLevel = (kind: string): string =>
  kind === "steel" || kind === "silver" ? `${kind}_dmg` : `${kind}_armor`;

/**
 * How the main stat and required level of a weapon or armour piece are known:
 * - `fixed`: from its definition alone, the same wherever it is found;
 * - `range`: from the level range of `AutogenUseLevelRange`, wherever it lies in the world;
 * - `player`: from the player's level when it spawns, so no number is defensible.
 * `merchant` is true when a merchant's copy takes the player's level instead (`W3MerchantNPC`).
 */
export type LevelFacts =
  | {
      readonly kind: "fixed" | "range";
      /** The main stat and what the autogen abilities add to it, at the lowest and highest level. */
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

/** The main stat and required level of `name`, or undefined when its tooltip shows neither. */
export function levelFacts(
  name: string,
  category: string,
  quality: number,
  definition: Pick<ItemDefinition, "tags" | "abilities">,
  attributes: ReadonlyMap<string, ReadonlyArray<AbilityAttribute>> | undefined,
): LevelFacts | undefined {
  if (!LEVELLED.has(category)) return undefined;
  const { tags, abilities } = definition;
  const kind = autogenKind(category, tags);
  const own =
    kind !== undefined &&
    (abilities.includes(`autogen_${kind}_base`) ||
      abilities.includes(`autogen_fixed_${kind}_base`));
  const autogen = tags.includes(AUTOGEN) && kind !== undefined && !own;
  if (autogen && !tags.includes(LEVEL_RANGE)) return { kind: "player", merchant: true };
  let levels: readonly [number, number] = [0, 0];
  if (autogen) {
    const low = Math.round(additive(abilities, attributes, "item_level_min"));
    const high = Math.round(additive(abilities, attributes, "item_level_max"));
    const bonus =
      (quality === 5 ? 2 : quality === 4 ? 1 : 0) +
      ((quality === 4 || quality === 5) && tags.includes(EP1) ? 1 : 0);
    const bound = (level: number) => Math.min(Math.max(level + bonus, 1), MAX_PLAYER_LEVEL);
    // Clamped first to the low bound, then to the high one, as the script does.
    levels = [bound(Math.min(low, high)), bound(high)];
  }
  const generated = autogen
    ? [`autogen_fixed_${kind}_base`, `autogen_fixed_${perLevel(kind)}`]
    : undefined;
  const totals = totalsOf(abilities, attributes);
  const extra = generated === undefined ? undefined : totalsOf(generated.slice(0, 1), attributes);
  const step = generated === undefined ? undefined : totalsOf(generated.slice(1), attributes);
  const added = (end: "min" | "max", level: number) => (attribute: string) =>
    (extra?.base.get(attribute)?.[end] ?? 0) + level * (step?.base.get(attribute)?.[end] ?? 0);
  const at = (end: "min" | "max", level: number) => (attribute: string) =>
    (totals.base.get(attribute)?.[end] ?? 0) + added(end, level)(attribute);
  const multAt = (end: "min" | "max") => (attribute: string) =>
    totals.mult.get(attribute)?.[end] ?? 0;
  const primaryName = PRIMARY.get(category);
  const primary =
    primaryName === undefined
      ? undefined
      : {
          attribute: primaryName,
          added: {
            min: added("min", levels[0])(primaryName),
            max: added("max", levels[1])(primaryName),
          },
        };
  const low = requiredLevel(category, name, quality, tags, at("min", levels[0]), multAt("min"));
  const high = requiredLevel(category, name, quality, tags, at("max", levels[1]), multAt("max"));
  return {
    kind: autogen ? "range" : "fixed",
    primary,
    level: { min: Math.min(low, high), max: Math.max(low, high) },
    merchant: autogen,
  };
}

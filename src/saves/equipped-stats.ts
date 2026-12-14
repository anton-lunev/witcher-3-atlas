import { damageTypes, isSword, mainStat, requiredLevel } from "../data/gear.ts";
import { OTHER_METAL, itemStat, rounded, shownStat } from "../data/item-details.ts";
import type { AbilityStat, ItemFacts, ItemStat } from "../data/schema.ts";

export type AbilityTable = ReadonlyMap<string, ReadonlyArray<AbilityStat>>;

type Range = { readonly min: number; readonly max: number };

// docs/data-sources.md, Rolled values: Hugo Elias's integer noise of the copy's seed.
export function rollOf(seed: number): number {
  const n = (seed << 13) ^ seed;
  const cubic = (Math.imul(Math.imul(n, n), 15731) + 789221) | 0;
  return ((Math.imul(n, cubic) + 1376312589) & 0x7fffffff) / 2 ** 31;
}

const at = (range: Range, end: "min" | "max" | number) =>
  typeof end === "number" ? range.min + end * (range.max - range.min) : range[end];

// With `roll` (from `rollOf`) every rolled attribute takes the copy's value as the game shows it.
export function equippedStats(
  definition: ItemFacts,
  saved: ReadonlyMap<string, number>,
  table: AbilityTable,
  roll?: number,
): ReadonlyArray<ItemStat> | undefined {
  const { scaling, statParts } = definition;
  const stats = new Map(definition.stats.map((stat) => [stat.attribute, stat]));
  if (scaling !== undefined) {
    const { attribute } = scaling;
    if (attribute === undefined || statParts === undefined) return undefined;
    const suffix = attribute === "armor" ? "_armor" : "_dmg";
    const generated = [...saved.keys()].filter((name) => name.startsWith("autogen_"));
    const base = generated.find((name) => name.endsWith("_base"));
    if (base === undefined || saved.get(base) !== 1 || generated.length !== 2) return undefined;
    // Saves pair a base of one family with the other's increments (`autogen_steel_base` with
    // `autogen_fixed_steel_dmg`).
    const kind = base.replace(/^autogen_(fixed_)?/, "").replace(/_base$/, "");
    const step = generated.find(
      (name) => name === `autogen_${kind}${suffix}` || name === `autogen_fixed_${kind}${suffix}`,
    );
    if (step === undefined) return undefined;
    for (const name of [base, step]) {
      if (
        !saved.has(name) ||
        !table.get(name)?.some((part) => part.attribute === attribute && part.base !== undefined)
      )
        return undefined;
    }
    stats.delete(attribute);
  }
  const sources: Array<readonly [ReadonlyArray<AbilityStat>, number]> = [];
  if (statParts !== undefined) {
    for (const { attribute } of statParts) stats.delete(attribute);
    sources.push([statParts, 1]);
  }
  for (const [name, count] of saved) {
    const ability = table.get(name);
    if (ability === undefined) return undefined;
    sources.push([ability, count]);
  }
  const totals = new Map<string, Required<AbilityStat>>();
  for (const [ability, count] of sources) {
    for (const part of ability) {
      const { attribute, nameStringId } = part;
      if (OTHER_METAL.get(definition.category ?? "") === attribute) continue;
      const previous = totals.get(attribute);
      const id =
        previous?.nameStringId ??
        stats.get(attribute)?.nameStringId ??
        nameStringId ??
        (scaling?.attribute === attribute ? scaling.nameStringId : undefined);
      if (id === undefined) return undefined;
      const sum = (key: "base" | "mult" | "add") => ({
        min: (previous?.[key].min ?? 0) + count * (part[key]?.min ?? 0),
        max: (previous?.[key].max ?? 0) + count * (part[key]?.max ?? 0),
      });
      totals.set(attribute, {
        attribute,
        nameStringId: id,
        base: sum("base"),
        mult: sum("mult"),
        add: sum("add"),
      });
    }
  }
  const attackPower = (attribute: string) =>
    definition.category === "crossbow" && attribute === "attack_power";
  const rolled = new Map<string, number>();
  for (const { attribute, nameStringId, base, mult, add } of totals.values()) {
    const stat = stats.get(attribute);
    const value = (end: "min" | "max" | number) =>
      attackPower(attribute)
        ? at(mult, end)
        : ((stat === undefined ? 0 : at(stat, end)) + at(base, end)) * (1 + at(mult, end)) +
          at(add, end);
    const min = value("min");
    const max = value("max");
    if (min === 0 && max === 0) stats.delete(attribute);
    else {
      stats.set(attribute, itemStat(attribute, nameStringId, min, max));
      if (roll !== undefined) rolled.set(attribute, value(roll));
    }
  }
  if (roll === undefined) return [...stats.values()];
  return [...stats.values()].map((stat) => {
    const value = rolled.get(stat.attribute) ?? at(stat, roll);
    // The atlas compares crossbows by their fractional multiplier instead of bolt damage.
    const one = attackPower(stat.attribute) ? rounded(value) : shownStat(value, stat.percent);
    return { ...stat, min: one, max: one };
  });
}

// docs/data-sources.md, Copy quality and level: the copy's quality rolls with its other attributes;
// without a seed, the ability the game adds at quality 2 or 3 tells it.
export function copyQuality(
  definition: ItemFacts,
  saved: ReadonlyMap<string, number>,
  roll: number | undefined,
): number | undefined {
  const range = definition.rolledQuality;
  if (range === undefined) return undefined;
  if (roll !== undefined) return Math.max(1, shownStat(at(range, roll)));
  const names = [...saved.keys()];
  if (names.some((name) => name.startsWith("quality_magical_"))) return 3;
  if (names.some((name) => name.startsWith("quality_masterwork_"))) return 2;
  return undefined;
}

// `GetItemLevel` reads the base values of the copy's damage or armour; a crossbow, its multiplier.
export function copyLevel(
  definition: ItemFacts,
  saved: ReadonlyMap<string, number>,
  table: AbilityTable,
  roll: number,
  quality: number,
): number | undefined {
  const { category } = definition;
  if (category === undefined) return undefined;
  const part = category === "crossbow" ? "mult" : "base";
  const attributes =
    category === "crossbow"
      ? ["attack_power"]
      : isSword(category)
        ? damageTypes(category)
        : mainStat(category) === undefined
          ? []
          : ["armor"];
  if (attributes.length === 0) return undefined;
  let stat = 0;
  for (const attribute of attributes) {
    const parts = definition.statParts?.filter((each) => each.attribute === attribute) ?? [];
    for (const each of parts) stat += each[part] === undefined ? 0 : at(each[part], roll);
    // A scaling line already includes the catalogue estimate that the saved abilities replace.
    if (parts.length === 0 && part === "base" && attribute !== definition.scaling?.attribute) {
      const line =
        OTHER_METAL.get(category) === attribute
          ? definition.otherMetal
          : definition.stats.find((each) => each.attribute === attribute);
      if (line !== undefined) stat += at(line, roll);
    }
    for (const [name, count] of saved) {
      for (const each of table.get(name) ?? []) {
        const range = each.attribute === attribute ? each[part] : undefined;
        if (range !== undefined) stat += count * at(range, roll);
      }
    }
  }
  return requiredLevel(category, "", quality, definition.levelTags ?? [], stat);
}

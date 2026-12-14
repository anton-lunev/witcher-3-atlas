import { OTHER_METAL, itemStat } from "../data/item-details.ts";
import type { AbilityStat, ItemFacts, ItemStat } from "../data/schema.ts";

export type AbilityTable = ReadonlyMap<string, ReadonlyArray<AbilityStat>>;

export function equippedStats(
  definition: ItemFacts,
  saved: ReadonlyMap<string, number>,
  table: AbilityTable,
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
  for (const { attribute, nameStringId, base, mult, add } of totals.values()) {
    const stat = stats.get(attribute);
    const value = (end: "min" | "max") =>
      definition.category === "crossbow" && attribute === "attack_power"
        ? mult[end]
        : ((stat?.[end] ?? 0) + base[end]) * (1 + mult[end]) + add[end];
    const min = value("min");
    const max = value("max");
    if (min === 0 && max === 0) stats.delete(attribute);
    else stats.set(attribute, itemStat(attribute, nameStringId, min, max));
  }
  return [...stats.values()];
}

import { Schema } from "effect";

export const MAX_PLAYER_LEVEL = 100;
export type SourceKind = "found" | "sold" | "crafted";
export const armorClasses = ["light", "medium", "heavy"] as const;
const Range = Schema.Struct({ min: Schema.Finite, max: Schema.Finite });
export type StatRange = typeof Range.Type;
const Growth = Schema.Struct({ base: Range, perLevel: Range });
const Scale = Schema.Struct({
  where: Schema.Literals(["range", "everywhere", "merchants"]),
  levelMin: Schema.optionalKey(Schema.Int),
  levelMax: Schema.optionalKey(Schema.Int),
  levelBonus: Schema.Int,
  ...Growth.fields,
  otherDamage: Schema.optionalKey(Growth),
});
const Definition = Schema.Struct({
  stat: Schema.Literals(["SlashingDamage", "SilverDamage", "armor", "attack_power"]),
  piece: Schema.optionalKey(Schema.Literals(["gloves", "pants", "boots"])),
  fixed: Schema.optionalKey(Range),
  autogen: Schema.optionalKey(Scale),
  otherDamage: Schema.optionalKey(Range),
  ep1: Schema.optionalKey(Schema.Literal(true)),
  sabre: Schema.optionalKey(Schema.Literal(true)),
  quality: Schema.optionalKey(Schema.Int),
});
export const GearFacts = Schema.Struct({
  ...Definition.fields,
  class: Schema.optionalKey(Schema.Literals(armorClasses)),
  variants: Schema.optionalKey(Schema.Array(Definition)),
});
export type GearFacts = typeof GearFacts.Type;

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

function statLevel(category: string, name: string, stat: number): number {
  let level = 0;
  if (category === "armor") level = Math.floor(1 + (stat - 25) / 5);
  else if (category === "boots" || category === "pants") level = Math.floor(1 + (stat - 5) / 2);
  else if (category === "gloves") level = Math.floor(1 + (stat - 1) / 2);
  else if (category === "silversword")
    level = Math.ceil(1 + (1 + stat - SILVER_DAMAGE.length - 90) / 10);
  else if (category === "steelsword")
    level = Math.ceil(1 + (1 + stat - STEEL_DAMAGE.length - 25) / 8);
  else if (category === "bolt") level = BOLT_LEVELS.get(name) ?? 0;
  else if (category === "crossbow") {
    level = 1;
    for (const [above, step] of CROSSBOW_STEPS) if (stat > above) level = step;
  }
  return Math.min(Math.max(level - 1, 1), MAX_PLAYER_LEVEL);
}

export function requiredLevel(
  category: string,
  name: string,
  quality: number,
  tags: ReadonlyArray<string>,
  stat: number,
): number {
  let level = statLevel(category, name, stat);
  if (category === "bolt") {
    level -= quality === 5 ? 14 : quality === 4 ? 10 : quality === 3 ? 6 : quality === 2 ? 4 : 0;
  } else if (quality === 5) level -= 2;
  else if (quality === 4) level -= 1;
  if (level < 1) level = 1;
  if (tags.includes("OlgierdSabre")) level -= 3;
  if ((quality === 4 || quality === 5) && tags.includes("EP1")) level -= 1;
  return level;
}

export function generatedLevel(scale: typeof Scale.Type, level: number, sold: boolean) {
  const bounded =
    scale.where === "range" && !sold
      ? Math.min(Math.max(level, scale.levelMin ?? 0), scale.levelMax ?? 0) + scale.levelBonus
      : level;
  return Math.min(Math.max(bounded, 1), MAX_PLAYER_LEVEL);
}

function statAt(scale: typeof Growth.Type, level: number, end: "min" | "max") {
  return scale.base[end] + level * scale.perLevel[end];
}

export function span(ranges: ReadonlyArray<StatRange>): StatRange {
  return { min: Math.min(...ranges.map((r) => r.min)), max: Math.max(...ranges.map((r) => r.max)) };
}

function copyAt(facts: typeof Definition.Type, quality: number, level: number, source: SourceKind) {
  const { stat, autogen } = facts;
  const sold = source === "sold";
  const category =
    stat === "armor"
      ? (facts.piece ?? "armor")
      : stat === "SlashingDamage"
        ? "steelsword"
        : stat === "SilverDamage"
          ? "silversword"
          : "crossbow";
  const scale = sold || autogen?.where !== "merchants" ? autogen : undefined;
  const generated = (growth: typeof Growth.Type, end: "min" | "max") => {
    const at = level + (sold && end === "max" ? 2 : 0);
    return statAt(growth, scale ? generatedLevel(scale, at, sold) : at, end);
  };
  const value = scale
    ? { min: generated(scale, "min"), max: generated(scale, "max") }
    : facts.fixed;
  if (value === undefined) return undefined;
  const tags = [...(facts.ep1 ? ["EP1"] : []), ...(facts.sabre ? ["OlgierdSabre"] : [])];
  const required = (end: "min" | "max") =>
    requiredLevel(
      category,
      "",
      facts.quality ?? quality,
      tags,
      value[end] +
        (facts.otherDamage?.[end] ?? 0) +
        (scale?.otherDamage ? generated(scale.otherDamage, end) : 0),
    );
  return { stat: value, required: { min: required("min"), max: required("max") } };
}

export function gearAt(facts: GearFacts, quality: number, level: number, source: SourceKind) {
  if (!facts.variants) return copyAt(facts, quality, level, source);
  const copies = facts.variants.flatMap((variant) => copyAt(variant, quality, level, source) ?? []);
  if (copies.length !== facts.variants.length || !copies.length) return undefined;
  return { stat: span(copies.map((c) => c.stat)), required: span(copies.map((c) => c.required)) };
}

export function damageTypes(category: string) {
  return category === "steelsword" ? STEEL_DAMAGE : category === "silversword" ? SILVER_DAMAGE : [];
}

// The tooltip's main stat (`GetItemPrimaryStatImpl`): swords' damage and armour; a crossbow's is the
// bolt's damage, which the atlas does not show.
export function mainStat(category: string | undefined) {
  if (category === "steelsword") return "SlashingDamage";
  if (category === "silversword") return "SilverDamage";
  return category === "armor" ||
    category === "gloves" ||
    category === "pants" ||
    category === "boots"
    ? "armor"
    : undefined;
}

// The game shows and compares its main stat rounded (`RoundMath`, guiTooltipComponent.ws).
export const shownMainValue = (category: string | undefined, value: number) =>
  mainStat(category) ? Math.round(value) : value;

export const shownMain = (category: string | undefined, range: StatRange): StatRange => ({
  min: shownMainValue(category, range.min),
  max: shownMainValue(category, range.max),
});

// docs/ui.md 6.25.1, Weapon damage: the tooltip draws a sword's damage ±10 %, rounded at each end
// (`PrimaryStatDelta`, `TooltipPrimaryStat.setValue`).
export const WEAPON_DELTA = 0.1;
export function weaponHit(value: number): StatRange {
  const delta = value * WEAPON_DELTA;
  return { min: Math.round(value - delta), max: Math.round(value + delta) };
}

export const isSword = (category: string | undefined) =>
  category === "steelsword" || category === "silversword";

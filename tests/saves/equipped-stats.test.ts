import { Schema } from "effect";
import { expect, test } from "vitest";
import { StringId, type ItemFacts } from "../../src/data/schema.ts";
import {
  type AbilityTable,
  copyLevel,
  copyQuality,
  equippedStats,
  rollOf,
} from "../../src/saves/equipped-stats.ts";
import { extractItems } from "../extraction/fixture-atlas.ts";

const { loot, detail } = await extractItems();
const table: AbilityTable = new Map(loot.abilities);
const armor = Schema.decodeSync(StringId)("9000723");
const saved = new Map([
  ["autogen_armor_base", 1],
  ["autogen_armor_armor", 14],
]);

test("the saved level replaces the tooltip's generated range, including for a merchant's roll", () => {
  const definition = detail("Fixture Armor")!;
  expect(equippedStats(definition, saved, table)).toEqual([
    { attribute: "armor", nameStringId: armor, min: 95, max: 95 },
  ]);
  expect(copyLevel(definition, saved, table, 0.5, 3)).toBe(14);
});

test("only the generated part is replaced, and definition and saved modifiers combine", () => {
  const definition = detail("Fixture Gryphon Armor")!;
  const abilities = new Map(saved).set("MA_fixture", 1);
  // (2 + 25 + 14 × 5) × (1 + 0.1 + 0.1 to 0.2) + 3.
  expect(
    equippedStats(definition, abilities, table)?.find((stat) => stat.attribute === "armor"),
  ).toEqual({ attribute: "armor", nameStringId: armor, min: 119.4, max: 129.1 });
  expect(copyLevel(definition, abilities, table, 0.5, 5)).toBe(12);
});

test("a scaling item needs a complete roll, even when its tooltip has a range", () => {
  const definition = detail("Fixture Armor")!;
  expect(equippedStats(definition, new Map(), table)).toBeUndefined();
  expect(equippedStats(definition, new Map([["autogen_armor_armor", 14]]), table)).toBeUndefined();
  expect(equippedStats(definition, new Map([["autogen_armor_base", 1]]), table)).toBeUndefined();
});

test("a per-level base may pair with the fixed family's increments, as saves hold", () => {
  const mixed = new Map(table).set("autogen_fixed_armor_armor", table.get("autogen_armor_armor")!);
  const abilities = new Map([
    ["autogen_armor_base", 1],
    ["autogen_fixed_armor_armor", 14],
  ]);
  expect(equippedStats(detail("Fixture Armor")!, abilities, mixed)).toEqual([
    { attribute: "armor", nameStringId: armor, min: 95, max: 95 },
  ]);
});

test("an older tooltip cannot distinguish fixed armour from its generated estimate", () => {
  const { statParts: _, ...old } = detail("Fixture Gryphon Armor")!;
  expect(equippedStats(old, saved, table)).toBeUndefined();
});

test("a saved base and fourteen untyped increments supply a level-scaled stat", () => {
  const definition: ItemFacts = {
    scaling: { where: "everywhere", attribute: "armor", nameStringId: armor },
    statParts: [],
    stats: [],
  };
  expect(equippedStats(definition, saved, table)).toEqual([
    { attribute: "armor", nameStringId: armor, min: 95, max: 95 },
  ]);
});

test("a magical roll scales the sum, adds a named percentage and ignores weight and quality", () => {
  const definition = { stats: [{ attribute: "armor", nameStringId: armor, min: 5, max: 10 }] };
  const abilities = new Map(saved).set("MA_fixture", 1).set("quality_magical_armor", 1);
  expect(equippedStats(definition, abilities, table)).toEqual([
    { attribute: "armor", nameStringId: armor, min: 110, max: 126 },
    {
      attribute: "critical_hit_chance",
      nameStringId: "9000712",
      min: 0.05,
      max: 0.05,
      percent: true,
    },
  ]);
});

test("an unknown ability makes even a partial result unusable", () => {
  const definition = detail("Fixture Armor")!;
  expect(equippedStats(definition, new Map(saved).set("unknown", 1), table)).toBeUndefined();
});

test("without saved abilities a fixed item's own stats stand", () => {
  const sword = detail("Fixture Sword")!;
  expect(equippedStats(sword, new Map(), table)).toEqual(sword.stats);
});

// The noise in exact integer arithmetic, written independently of `rollOf`'s 32-bit tricks.
const noise = (seed: number) => {
  const n = BigInt.asIntN(32, BigInt(seed) << 13n) ^ BigInt(seed);
  const cubic = BigInt.asIntN(32, n * n * 15731n + 789221n);
  return Number(BigInt.asIntN(32, n * cubic + 1376312589n) & 0x7fffffffn) / 2 ** 31;
};

test("a seed's roll is the integer noise of the seed, in [0, 1) for every u16", () => {
  expect(rollOf(0)).toBe(1376312589 / 2 ** 31);
  expect(rollOf(1)).toBeCloseTo(0.613187, 6);
  for (let seed = 0; seed <= 0xffff; seed++) {
    const roll = rollOf(seed);
    if (roll !== noise(seed) || roll < 0 || roll >= 1) expect.fail(`seed ${seed} rolls ${roll}`);
  }
});

test("a roll picks one value in every rolled range and rounds it as the game's tooltip does", () => {
  const sword = detail("Fixture Sword")!;
  const at = (roll: number) => equippedStats(sword, new Map(), table, roll);
  // SlashingDamage 113 to 120; RoundMath takes a half up.
  expect(at(0)?.map(({ min, max }) => [min, max])).toEqual([
    [113, 113],
    [0.05, 0.05],
  ]);
  expect(at(0.5)?.[0]).toMatchObject({ attribute: "SlashingDamage", min: 117, max: 117 });
  expect(at(0.999)?.[0]).toMatchObject({ min: 120, max: 120 });
});

test("one roll drives the saved and the definition's ranges together", () => {
  const definition = detail("Fixture Gryphon Armor")!;
  const abilities = new Map(saved).set("MA_fixture", 1);
  const armorAt = (roll: number) =>
    equippedStats(definition, abilities, table, roll)?.find((stat) => stat.attribute === "armor");
  // (2 + 25 + 14 × 5) × (1 + 0.1 + 0.15) + 3 = 124.25.
  expect(armorAt(0.5)).toEqual({ attribute: "armor", nameStringId: armor, min: 124, max: 124 });
  expect(armorAt(0)).toMatchObject({ min: 119, max: 119 });
});

test("a percentage takes whole hundredths, as the tooltip shows it", () => {
  const definition: ItemFacts = {
    stats: [
      {
        attribute: "critical_hit_chance",
        nameStringId: armor,
        min: 0.01,
        max: 0.04,
        percent: true,
      },
    ],
  };
  // 0.01 + 0.5 × 0.03 = 0.025 shows as 3 %.
  expect(equippedStats(definition, new Map(), table, 0.5)).toEqual([
    { attribute: "critical_hit_chance", nameStringId: armor, min: 0.03, max: 0.03, percent: true },
  ]);
});

test("a seeded crossbow keeps its fractional attack power multiplier", () => {
  const definition = {
    category: "crossbow",
    stats: [],
    statParts: [{ attribute: "attack_power", nameStringId: armor, mult: { min: 2.25, max: 2.25 } }],
  };
  expect(equippedStats(definition, new Map(), table, rollOf(0))).toEqual(
    equippedStats(definition, new Map(), table),
  );
});

test("negative halves round away from zero and small penalties never show negative zero", () => {
  const stats = [{ attribute: "armor", nameStringId: armor, min: -1, max: 0 }];
  const at = (roll: number) => equippedStats({ stats }, new Map(), table, roll)?.[0]?.min;
  expect(at(0.5)).toBe(-1);
  expect(at(0.75)).toBe(0);
});

test("the same roll applies before multiplication and repeated steps round only in the total", () => {
  const part = { attribute: "armor", nameStringId: armor };
  const definition: ItemFacts = {
    scaling: { where: "everywhere", ...part },
    stats: [],
    statParts: [{ ...part, base: { min: 1, max: 3 } }],
  };
  const abilities: AbilityTable = new Map([
    ["autogen_armor_base", [{ ...part, base: { min: 10, max: 14 } }]],
    ["autogen_armor_armor", [{ ...part, base: { min: 2, max: 4 } }]],
    ["MA_fixture", [{ ...part, mult: { min: 0.1, max: 0.5 }, add: { min: 1, max: 5 } }]],
  ]);
  const counts = new Map(saved).set("autogen_armor_armor", 3).set("MA_fixture", 1);
  // (1.5 + 11 + 3 × 2.5) × 1.2 + 2 = 26. Interpolating the final endpoints would give 26.9.
  expect(equippedStats(definition, counts, abilities, 0.25)).toEqual([
    { ...part, min: 26, max: 26 },
  ]);
});

test("the extractor ships a rolled quality, the level tags and a steel sword's hidden silver", () => {
  expect(detail("Fixture Blade")).toMatchObject({
    rolledQuality: { min: 1, max: 3 },
    levelTags: ["EP1"],
    otherMetal: { min: 1, max: 1 },
  });
  const armour = detail("Fixture Armor")!;
  expect(armour.rolledQuality).toBeUndefined();
  expect(armour.otherMetal).toBeUndefined();
});

test("a copy's quality rolls with its stats, or follows the ability the game added", () => {
  const blade = detail("Fixture Blade")!;
  const none = new Map<string, number>();
  // 1 + t × 2, rounded: below a quarter is common, from three quarters magic.
  expect(copyQuality(blade, none, 0.2)).toBe(1);
  expect(copyQuality(blade, none, 0.25)).toBe(2);
  expect(copyQuality(blade, none, 0.74)).toBe(2);
  expect(copyQuality(blade, none, 0.75)).toBe(3);
  expect(copyQuality(blade, new Map([["quality_magical_steelsword", 1]]), undefined)).toBe(3);
  expect(copyQuality(blade, new Map([["quality_masterwork_steelsword", 1]]), undefined)).toBe(2);
  expect(copyQuality(blade, none, undefined)).toBeUndefined();
  expect(copyQuality(detail("Fixture Sword")!, none, 0.9)).toBeUndefined();
  const magic = new Map([["quality_magical_steelsword", 1]]);
  expect(copyQuality(blade, magic, 0.1)).toBe(1);
  expect(copyQuality(detail("Fixture Sword")!, magic, undefined)).toBeUndefined();
  expect(copyQuality(detail("Fixture Gloves")!, none, 0.9)).toBeUndefined();
});

test("a copy's required level reads its rolled damage, the hidden silver included", () => {
  const blade = detail("Fixture Blade")!;
  const none = new Map<string, number>();
  expect(equippedStats(blade, none, table, 0)).toMatchObject([
    { attribute: "SlashingDamage", min: 208, max: 208 },
  ]);
  // Slashing 200 + 40 t and silver 1: ceil(1 + (1 + 201 + 40 t − 7 − 25) / 8) − 1.
  expect(copyLevel(blade, none, table, 0, 1)).toBe(22);
  // At t = 0.1625 the sum is 207.5, a half over a step; without the silver it would be 22.
  expect(copyLevel(blade, none, table, 0.1625, 1)).toBe(23);
  expect(copyLevel(blade, none, table, 0.5, 3)).toBe(24);
});

test("only steel counts the hidden metal, and discounts cannot lower a level below one", () => {
  const silver = { attribute: "SilverDamage", nameStringId: armor, min: 295, max: 295 };
  const otherMetal = { min: 200, max: 200 };
  const none = new Map<string, number>();
  const sword = { category: "silversword", otherMetal, stats: [silver] };
  expect(copyLevel(sword, none, table, 0, 1)).toBe(20);
  const sabre: ItemFacts = {
    category: "steelsword",
    levelTags: ["EP1", "OlgierdSabre"],
    stats: [],
  };
  expect(copyLevel(sabre, none, table, 0, 4)).toBe(1);
  const strong = { ...sabre, otherMetal: { min: 900, max: 900 } };
  expect(copyLevel(strong, none, table, 0, 4)).toBe(95);
  expect(copyLevel({ ...strong, levelTags: [] }, none, table, 0, 1)).toBe(100);
});

test("a copy's generated damage, quality and tags set its level", () => {
  const silver = { attribute: "SilverDamage", nameStringId: armor };
  const definition: ItemFacts = {
    category: "silversword",
    scaling: { where: "everywhere", ...silver },
    statParts: [],
    stats: [],
  };
  const abilities: AbilityTable = new Map([
    ["autogen_silver_base", [{ ...silver, base: { min: 80, max: 90 } }]],
    ["autogen_silver_dmg", [{ ...silver, base: { min: 8, max: 10 } }]],
  ]);
  const copy = new Map([
    ["autogen_silver_base", 1],
    ["autogen_silver_dmg", 22],
  ]);
  // 85 + 22 × 9 = 283: ceil(1 + (1 + 283 − 6 − 90) / 10) − 1 = 19; a relic 1 less, from EP1 2.
  expect(copyLevel(definition, copy, abilities, 0.5, 3)).toBe(19);
  expect(copyLevel(definition, copy, abilities, 0.5, 4)).toBe(18);
  expect(copyLevel({ ...definition, levelTags: ["EP1"] }, copy, abilities, 0.5, 4)).toBe(17);
  expect(copyLevel({ ...definition, levelTags: ["EP1"] }, copy, abilities, 0.5, 3)).toBe(19);
});

test("armour reads its base armour and a crossbow its attack power multiplier", () => {
  const part = { attribute: "armor", nameStringId: armor };
  expect(
    copyLevel(
      { category: "armor", stats: [{ ...part, min: 90, max: 100 }] },
      new Map(),
      table,
      0.5,
      1,
    ),
  ).toBe(14);
  const crossbow: ItemFacts = {
    category: "crossbow",
    stats: [],
    statParts: [{ attribute: "attack_power", nameStringId: armor, mult: { min: 1.35, max: 1.35 } }],
  };
  expect(copyLevel(crossbow, new Map(), table, 0, 1)).toBe(10);
  expect(copyLevel({ category: "trophy", stats: [] }, new Map(), table, 0, 1)).toBeUndefined();
});

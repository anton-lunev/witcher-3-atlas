import { Schema } from "effect";
import { expect, test } from "vitest";
import { StringId, type ItemFacts } from "../../src/data/schema.ts";
import { type AbilityTable, equippedStats } from "../../src/saves/equipped-stats.ts";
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
});

test("only the generated part is replaced, and definition and saved modifiers combine", () => {
  const definition = detail("Fixture Gryphon Armor")!;
  const abilities = new Map(saved).set("MA_fixture", 1);
  // (2 + 25 + 14 × 5) × (1 + 0.1 + 0.1 to 0.2) + 3.
  expect(
    equippedStats(definition, abilities, table)?.find((stat) => stat.attribute === "armor"),
  ).toEqual({ attribute: "armor", nameStringId: armor, min: 119.4, max: 129.1 });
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

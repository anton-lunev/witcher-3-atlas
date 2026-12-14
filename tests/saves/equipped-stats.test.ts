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

test("a saved base and fourteen untyped increments supply a level-scaled stat", () => {
  const definition: ItemFacts = {
    scaling: { where: "everywhere", attribute: "armor", nameStringId: armor },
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

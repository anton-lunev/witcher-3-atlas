import { expect, test } from "vitest";
import { levelFacts } from "../../tools/extract/item-levels.ts";
import type { AbilityAttribute } from "../../tools/extract/loot.ts";

const attribute = (name: string, type: string, min: number, max = min): AbilityAttribute => ({
  name,
  type,
  min,
  max,
});
// The game's autogen abilities, and two invented item abilities.
const abilities = new Map<string, ReadonlyArray<AbilityAttribute>>([
  ["autogen_fixed_armor_base", [attribute("armor", "base", 25)]],
  ["autogen_fixed_armor_armor", [attribute("armor", "base", 5)]],
  ["autogen_armor_base", [attribute("armor", "base", 60)]],
  [
    "fixture_range",
    [attribute("item_level_min", "add", 30), attribute("item_level_max", "add", 34)],
  ],
  ["fixture_blade", [attribute("SlashingDamage", "base", 113, 120)]],
  ["fixture_crossbow", [attribute("attack_power", "mult", 1.25)]],
]);
const facts = (
  category: string,
  quality: number,
  tags: ReadonlyArray<string>,
  own: ReadonlyArray<string>,
  name = "Fixture Gear",
) => levelFacts(name, category, quality, { tags, abilities: own }, abilities);

test("an item with a level range gets the autogen abilities at both ends of it", () => {
  // Level 30 to 34: armour 25 + 5 per level, and the level the armour stands for, less one.
  expect(facts("armor", 3, ["Autogen", "AutogenUseLevelRange"], ["fixture_range"])).toEqual({
    kind: "range",
    primary: { attribute: "armor", added: { min: 175, max: 195 } },
    level: { min: 30, max: 34 },
    merchant: true,
  });
  // A relic of an add-on is generated 2 levels higher, and requires 2 levels less of the player.
  expect(facts("armor", 4, ["Autogen", "AutogenUseLevelRange", "EP1"], ["fixture_range"])).toEqual({
    kind: "range",
    primary: { attribute: "armor", added: { min: 185, max: 205 } },
    level: { min: 30, max: 34 },
    merchant: true,
  });
});

test("an item whose level the player's sets has no number; one with its own autogen base is fixed", () => {
  expect(facts("gloves", 3, ["Autogen"], [])).toEqual({ kind: "player", merchant: true });
  expect(facts("armor", 3, ["Autogen"], ["autogen_armor_base"])).toEqual({
    kind: "fixed",
    primary: { attribute: "armor", added: { min: 0, max: 0 } },
    // floor(1 + (60 − 25) / 5) − 1
    level: { min: 7, max: 7 },
    merchant: false,
  });
});

test("a fixed weapon's level follows its damage roll; crossbows, bolts and the rest by their own rules", () => {
  // ceil(1 + (1 + 112 − 25) / 8) − 1 and ceil(1 + (1 + 119 − 25) / 8) − 1, less one for a relic.
  expect(facts("steelsword", 4, [], ["fixture_blade"])).toMatchObject({
    level: { min: 10, max: 11 },
  });
  // An attack power above 1.2 stands for level 8.
  expect(facts("crossbow", 1, [], ["fixture_crossbow"])).toEqual({
    kind: "fixed",
    primary: undefined,
    level: { min: 7, max: 7 },
    merchant: false,
  });
  // A split bolt stands for level 15; a masterwork one requires 4 levels less.
  expect(facts("bolt", 2, [], [], "Split Bolt")).toMatchObject({ level: { min: 10, max: 10 } });
  expect(facts("misc", 1, [], [])).toBeUndefined();
});

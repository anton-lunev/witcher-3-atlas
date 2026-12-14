import { Schema } from "effect";
import { expect, test } from "vitest";
import { gearAt } from "../../src/data/gear.ts";
import { SearchItem } from "../../src/data/schema.ts";
import { gearFacts, levelFacts } from "../../tools/extract/item-levels.ts";
import { readLootIndex } from "../../tools/extract/loot.ts";
import { createCoverage } from "../../tools/extract/report.ts";
import { withGear } from "../../tools/extract/search.ts";
import { gameWith, text } from "./helpers.ts";

const armor = (name: string, tags: string, ability: string) =>
  `<item name="${name}" category="armor"><tags>${tags}</tags><base_abilities><a>${ability}</a></base_abilities></item>`;
const index = readLootIndex(
  gameWith({
    "gameplay/items/def_gear.xml": text(`<redxml><definitions>
  <abilities>
    <ability name="a"><armor type="base" min="100"/></ability>
    <ability name="b"><armor type="base" min="120"/></ability>
    <ability name="autogen_fixed_armor_base"><armor type="base" min="25"/></ability>
    <ability name="autogen_fixed_armor_armor"><armor type="base" min="5"/></ability>
    <ability name="range"><item_level_min type="add" min="10"/><item_level_max type="add" min="20"/><quality type="add" min="4"/></ability>
  </abilities>
  <items>
    ${armor("Medium", "MediumArmor", "a")}
    ${armor("Both", "HeavyArmor, LightArmor", "b")}
    ${armor("Plain", "", "a")}
    ${armor("Other", "MediumArmor", "b")}
    ${armor("Unknown", "MediumArmor", "unknown")}
    ${armor("Scaled", "Autogen, AutogenUseLevelRange, HeavyArmor", "range")}
    <item name="Junk" category="junk"/>
  </items></definitions></redxml>`),
  }),
);
const row = (names: string[]) => {
  const item = Schema.decodeSync(SearchItem)({
    nameStringId: "1",
    category: names[0] === "Junk" ? "junk" : "armor",
    quality: 4,
    found: [0],
    sold: [],
    picked: [],
  });
  return withGear(
    [item],
    new Map([[item.nameStringId, new Set(names)]]),
    index,
    createCoverage(),
  )[0]?.gear;
};

test("the first class in light, medium, heavy order wins, and junk has no gear", () => {
  expect(row(["Medium"])?.class).toBe("medium");
  expect(row(["Both"])?.class).toBe("light");
  expect(row(["Plain"])).toMatchObject({ fixed: { min: 100, max: 100 } });
  expect(row(["Plain"])).not.toHaveProperty("class");
  expect(row(["Junk"])).toBeUndefined();
});

test("namesakes span every definition and retain only a shared class", () => {
  expect(row(["Other", "Medium"])).toMatchObject({
    fixed: { min: 100, max: 120 },
    class: "medium",
  });
  expect(row(["Medium", "Both"])).toMatchObject({ fixed: { min: 100, max: 120 } });
  expect(row(["Medium", "Both"])).not.toHaveProperty("class");
  expect(row(["Medium", "Unknown"])).not.toHaveProperty("fixed");
  expect(row(["Unknown", "Medium"])).not.toHaveProperty("fixed");
});

test("a scaled definition keeps its bounds, bonus and abilities even beside a fixed namesake", () => {
  expect(row(["Scaled"])).toMatchObject({
    class: "heavy",
    autogen: {
      where: "range",
      levelMin: 10,
      levelMax: 20,
      levelBonus: 1,
      base: { min: 25, max: 25 },
      perLevel: { min: 5, max: 5 },
    },
  });
  const mixed = row(["Medium", "Scaled"]);
  expect(mixed?.variants?.[0]).not.toHaveProperty("quality");
  expect(mixed && gearAt(mixed, 4, 30, "found")?.stat).toEqual({ min: 100, max: 130 });
  expect(mixed && gearAt(mixed, 4, 30, "found")?.required).toEqual({ min: 14, max: 20 });
  expect(mixed && gearAt(mixed, 4, 5, "found")?.stat).toEqual({ min: 80, max: 100 });
});

test("generated armor adds its definition's own base exactly once", () => {
  const facts = gearFacts("armor", 4, { tags: ["Autogen"], abilities: ["a"] }, index.abilities);
  expect(facts && gearAt(facts, 4, 10, "found")).toEqual({
    stat: { min: 175, max: 175 },
    required: { min: 29, max: 29 },
  });
});

test("all sword damage contributes to the tooltip level even without a primary stat", () => {
  const attribute = (name: string, min: number, max = min, type = "base") => ({
    name,
    type,
    min,
    max,
  });
  const abilities = new Map([
    ["fire", [attribute("FireDamage", 199, 215)]],
    [
      "bounds",
      [attribute("item_level_min", 20, 20, "add"), attribute("item_level_max", 26, 26, "add")],
    ],
    ["autogen_fixed_steel_base", [attribute("SlashingDamage", 31), attribute("FireDamage", 8)]],
    [
      "autogen_fixed_steel_dmg",
      [attribute("SlashingDamage", 8), attribute("BludgeoningDamage", 1)],
    ],
  ]);
  const fixed = { tags: [], abilities: ["fire"] };
  expect(levelFacts("Fire", "steelsword", 4, fixed, abilities)).toMatchObject({
    level: { min: 20, max: 22 },
  });
  const scaled = {
    tags: ["PlayerSteelWeapon", "Autogen", "AutogenUseLevelRange"],
    abilities: ["bounds"],
  };
  expect(levelFacts("Scaled", "steelsword", 4, scaled, abilities)).toMatchObject({
    primary: { added: { min: 199, max: 247 } },
    level: { min: 24, max: 31 },
  });
  const facts = gearFacts("steelsword", 4, scaled, abilities);
  expect(facts && gearAt(facts, 4, 24, "found")).toEqual({
    stat: { min: 231, max: 231 },
    required: { min: 29, max: 29 },
  });
  expect(facts && gearAt(facts, 4, 24, "sold")).toEqual({
    stat: { min: 223, max: 239 },
    required: { min: 27, max: 30 },
  });
});

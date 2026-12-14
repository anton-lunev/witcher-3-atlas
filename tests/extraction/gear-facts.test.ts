import { Schema } from "effect";
import { expect, test } from "vitest";
import { gearAt } from "../../src/data/gear.ts";
import { SearchItem } from "../../src/data/schema.ts";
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
  expect(mixed && gearAt(mixed, 4, 30, "found")?.stat).toEqual({ min: 100, max: 130 });
  expect(mixed && gearAt(mixed, 4, 5, "found")?.stat).toEqual({ min: 80, max: 100 });
});

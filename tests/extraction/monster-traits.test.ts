import { Schema } from "effect";
import { expect, test } from "vitest";
import { StringId } from "../../src/data/schema.ts";
import { readAbilities } from "../../tools/extract/abilities.ts";
import { readTemplateFacts } from "../../tools/extract/bestiary-rule.ts";
import { openGame } from "../../tools/extract/game.ts";
import { readLootIndex } from "../../tools/extract/loot.ts";
import {
  baseOils,
  carriedItems,
  createTraits,
  readTraitRules,
  traitLabels,
} from "../../tools/extract/monster-traits.ts";
import { CATEGORY_INDEX, EFFECT_INDEX } from "../../tools/fixtures/bestiary.ts";
import { inventoryTemplate } from "../../tools/fixtures/inventories.ts";
import { fixtureGame, gameOf, gameWith } from "./helpers.ts";

const game = openGame(fixtureGame());

const xml = (abilities: ReadonlyArray<string>) =>
  new TextEncoder().encode(
    ["<redxml><definitions><abilities>", ...abilities, "</abilities></definitions></redxml>"].join(
      "\n",
    ),
  );
const abilityGame = gameOf([
  {
    bundle: "startup.bundle",
    path: "gameplay/abilities/test.xml",
    compression: 1,
    bytes: xml([
      '<ability name="a"><vitality type="base" min="100" /><vitality type="mult" min="0.5" /><vitality type="add" min="10" /><b is_ability="true" /></ability>',
      '<ability name="b"><vitality type="base" min="20" /><level type="add" min="2" /></ability>',
      // A later copy of a name is ignored; a cycle stops.
      '<ability name="a"><vitality type="base" min="999" /></ability>',
      '<ability name="loop"><level type="add" min="1" /><loop is_ability="true" /></ability>',
      '<ability name="left"><level type="add" min="1" /><right is_ability="true" /></ability>',
      '<ability name="right"><level type="add" min="2" /><left is_ability="true" /></ability>',
    ]),
  },
  {
    bundle: "startup.bundle",
    path: "gameplay/abilities_plus/test.xml",
    compression: 1,
    bytes: xml(['<ability name="plusOnly"><vitality type="base" min="5000" /></ability>']),
  },
]);

test("an ability's sums take its children's, and the value is base · (1 + mult) + add", () => {
  const abilities = readAbilities(abilityGame);
  expect(abilities.sums("a").get("vitality")).toEqual({ base: 120, mult: 0.5, add: 10 });
  expect(abilities.sums("a").get("level")).toEqual({ base: 0, mult: 0, add: 2 });
  expect(abilities.sums("loop").get("level")?.add).toBe(1);
  expect(abilities.sums("plusOnly").size).toBe(0);
  expect(abilities.value([["a", 1]], "vitality")).toBe(190);
  expect(
    abilities.value(
      [
        ["a", 1],
        ["b", 2],
      ],
      "vitality",
    ),
  ).toBe(160 * 1.5 + 10);
  expect(abilities.value([["missing", 3]], "vitality")).toBe(0);
});

test("a cycle stops at the repeated ability without caching a partial sum for the next root", () => {
  const abilities = readAbilities(abilityGame);
  expect(abilities.sums("left").get("level")?.add).toBe(3);
  expect(abilities.sums("right").get("level")?.add).toBe(3);
});

test("the effect and category enums come from the scripts, comments and blank lines skipped", () => {
  const rules = readTraitRules(game);
  expect(rules.effects[EFFECT_INDEX.Knockdown]).toBe("Knockdown");
  expect(rules.effects[EFFECT_INDEX.Frozen]).toBe("Frozen");
  expect(rules.oilBonus(CATEGORY_INDEX.Beast)).toBe("vsBeast_attack_power");
  expect(rules.oilBonus(CATEGORY_INDEX.Specter)).toBe("vsSpecter_attack_power");
  expect(rules.oilBonus(0)).toBeUndefined();
  expect(rules.oilBonus(99)).toBeUndefined();
});

test("traits: the health type, the bonus by level, player buffs dropped, the cap, regeneration", () => {
  const traitsOf = createTraits(readAbilities(game), readTraitRules(game));
  const inputs = {
    immunities: [EFFECT_INDEX.WellFed, EFFECT_INDEX.Burning, EFFECT_INDEX.Knockdown, 999],
    flies: false,
    group: false,
    category: CATEGORY_INDEX.Beast,
    carried: [],
  };
  const wolf = traitsOf({ ...inputs, abilities: new Set(["mon_fixture_wolf"]) }, 0);
  expect(wolf).toMatchObject({
    healthType: "Vitality",
    health: 900,
    regenerates: false,
    // In the schema's order, whatever the stored order.
    immunities: ["Knockdown", "Burning"],
    oilBonus: "vsBeast_attack_power",
  });
  expect(wolf.resistances(0)).toEqual([
    { type: "Fire", value: -0.2 },
    { type: "Poison", value: 0.15 },
  ]);
  expect(wolf.resistances(3)).toContainEqual({ type: "Force", value: 0.03 });
  // Without a level, only the resistances no level bonus changes.
  expect(wolf.resistances(undefined).map(({ type }) => type)).toEqual(["Fire", "Poison"]);
  expect([...wolf.levelled].toSorted()).toEqual(["Burning", "Force", "Shock", "Will"]);
  const bat = traitsOf({ ...inputs, abilities: new Set(["mon_fixture_bat"]), group: true }, 0);
  expect(bat.healthType).toBe("Essence");
  expect(bat.resistances(0)).toContainEqual({ type: "Bleeding", value: 1 });
  expect(bat.resistances(2)).toContainEqual({ type: "Will", value: 0.02 });
  // Health counts the template's own level bonuses: 500 and two group bonuses of 50.
  expect(
    traitsOf({ ...inputs, abilities: new Set(["mon_fixture_bat"]), group: true }, 2).health,
  ).toBe(600);
  // Regeneration is the health type's own regen attribute.
  const regen = new Set(["mon_fixture_regen"]);
  expect(
    traitsOf({ ...inputs, abilities: new Set([...regen, "mon_fixture_wolf"]) }, 0).regenerates,
  ).toBe(true);
  expect(
    traitsOf({ ...inputs, abilities: new Set([...regen, "mon_fixture_bat"]) }, 0).regenerates,
  ).toBe(false);
});

test("at an unknown level only the selected bonus's resistances are unknown", () => {
  const abilities = readAbilities(
    gameWith({
      "gameplay/abilities/bonus.xml": xml([
        '<ability name="bat"><essence type="base" min="10" /><armor type="add" min="1" /><fire_resistance_perc type="add" min="0.2" /><force_resistance_perc type="add" min="0.1" /></ability>',
        '<ability name="NPCLevelBonus"><fire_resistance_perc type="add" min="0.1" /></ability>',
        '<ability name="MonsterLevelBonusGroupArmored"><force_resistance_perc type="add" min="0.02" /></ability>',
      ]),
    }),
  );
  const bat = createTraits(abilities, readTraitRules(game))(
    {
      abilities: new Set(["bat"]),
      group: true,
      flies: true,
      carried: [],
      immunities: [],
      category: undefined,
    },
    1,
  );
  expect(bat.resistances(1)).toEqual([
    { type: "Fire", value: 0.2 },
    { type: "Force", value: 0.12 },
  ]);
  expect([...bat.levelled]).toEqual(["Force"]);
  expect(bat.resistances(undefined)).toEqual([{ type: "Fire", value: 0.2 }]);
});

test("only lootable inventory entries with guaranteed probability count as carried", () => {
  const path = "characters/monster.w2ent";
  const fixture = gameWith({
    [path]: inventoryTemplate("CNewNPC", [
      { item: "trophy", lootable: false },
      { item: "rare", probability: 99 },
      { item: "mutagen", probability: 100 },
      { item: "default" },
    ]),
  });
  expect(readTemplateFacts(fixture, path)?.carried).toEqual(["mutagen", "default"]);
});

test("a body gives its trophies and mutagens, never a NoDrop item; the level 1 oil is the base", () => {
  const index = readLootIndex(game);
  const carried = carriedItems(index);
  expect(carried("Fixture Wolf trophy")).toBe("Fixture Wolf trophy");
  expect(carried("Fixture Bat mutagen")).toBe("Fixture Bat mutagen");
  const claws = index.items.get("fixture_wolf_claws")!;
  const blocked = carriedItems({
    items: new Map([[claws.name, { ...claws, category: "trophy" }]]),
  });
  expect(blocked(claws.name)).toBeUndefined();
  expect(carried("Fixture Bread")).toBeUndefined();
  expect(carried("not an item")).toBeUndefined();
  const oil = baseOils(index);
  expect(oil("vsBeast_attack_power")).toBe("Fixture Beast Oil 1");
  expect(oil("vsVampire_attack_power")).toBe("Fixture Vampire Oil 1");
  expect(oil("vsSpecter_attack_power")).toBeUndefined();
});

test("the traits' game names are the keys the string table holds; the rest stay unnamed", () => {
  const ids = new Map([
    ["attribute_name_fire_resistance", "1"],
    ["effect_knockdown", "2"],
    ["attribute_name_essence", "3"],
  ]);
  const labels = traitLabels((key) => Schema.decodeSync(StringId)(ids.get(key) ?? "0"));
  expect(
    traitLabels((key) => (ids.has(key) ? Schema.decodeSync(StringId)(ids.get(key)!) : undefined)),
  ).toEqual({
    resistances: [{ type: "Fire", nameStringId: "1" }],
    effects: [{ effect: "Knockdown", nameStringId: "2" }],
    health: [{ type: "Essence", nameStringId: "3" }],
  });
  // Will and the effects the game never names have no key at all.
  expect(labels.resistances.map(({ type }) => type)).not.toContain("Will");
  expect(labels.effects.map(({ effect }) => effect)).not.toContain("Frozen");
});

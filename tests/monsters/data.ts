import { Schema } from "effect";
import { BestiaryFile, MonstersFile, StringsFile } from "../../src/data/schema.ts";

export const WOLF = "BE570000-00000000-00000000-00000001";
export const DROWNER = "BE570000-00000000-00000000-00000002";
export const WOLVES = "fixture-land/Encounter/fixture_wolves";
export const DROWNERS = "fixture-land/Encounter/fixture_drowners";
export const NEST = "fixture-land/MonsterNest/fixture_nest";
export const BESTIARY = "data/bestiary.4444444444444444.json";
export const BESTIARY_STRINGS = "data/strings/en-bestiary.5555555555555555.json";
export const MONSTERS = "monsters.6666666666666666.json";
export const WOLF_ICON = "data/bestiary/bestiary_fixture_wolf.0123456789abcdef.webp";
// Carried by every wolf: the card's "Always carries".
export const WOLF_TROPHY = "fixture_trophy";
export const DROWNER_ICON = "data/bestiary/bestiary_fixture_drowner.0123456789abcdef.webp";
const paragraph = (n: number) => ({
  stringId: String(9001110 + n),
  guid: `BE570000-00000000-00000000-0000001${n}`,
});
export const PARAGRAPH_GUIDS = [0, 1, 2].map((n) => paragraph(n).guid);

const source = (depotPath: string) => ({
  bundle: "startup.bundle",
  depotPath,
  recordIndex: 1,
  contentHash: "0123456789abcdef",
});
const encounter = (chunk: number) => ({
  _tag: "Encounter" as const,
  bundle: "startup.bundle",
  depotPath: "levels/fixture_land/living_world/fixture_wilds/encounter.w2l",
  chunk,
});

// Two entries of two families: the wolves the merchants fixture's wilds layer places, at night,
// and drowners from a nest, as the extractor writes them for the fixture game.
export const bestiaryJson = {
  families: [
    { id: "fixturebeasts", nameStringId: "9001100" },
    { id: "fixturenecrophages", nameStringId: "9001101" },
  ],
  entries: [
    {
      id: WOLF,
      tag: "FixtureWolf",
      nameStringId: "9001102",
      family: 0,
      icon: WOLF_ICON,
      picture: "data/bestiary/bestiary_fixture_wolf-picture.0123456789abcdef.webp",
      weaknesses: [
        { _tag: "Item", item: "fixture_oil" },
        { _tag: "Sign", sign: "Igni", labelStringId: "9001190" },
        { _tag: "Sign", sign: "Aard" },
      ],
      descriptions: [paragraph(0), paragraph(1), paragraph(2)],
      drops: ["_monster__Fixture wolf"],
      quests: ["A0000000-00000000-00000000-00000009"],
      expansion: "base",
      levels: { min: 5, max: 7 },
      // Two distinct effects share a name in the English game strings.
      healthTypes: [
        { type: "Vitality", kinds: 2 },
        { type: "Essence", kinds: 1 },
      ],
      regenerates: true,
      resistances: [
        { type: "Fire", min: -0.2, max: -0.2 },
        { type: "Force", min: 0.028, max: 0.042 },
      ],
      immunities: ["Knockdown", "HeavyKnockdown", "Burning"],
      oils: ["fixture_oil"],
      carries: [WOLF_TROPHY],
      regions: [{ region: "fixture-land", spawns: 1 }],
      source: source("gameplay/journal/bestiary/fixture_wolf.journal"),
    },
    {
      id: DROWNER,
      tag: "FixtureDrowner",
      family: 1,
      icon: DROWNER_ICON,
      weaknesses: [],
      descriptions: [],
      drops: [],
      quests: [],
      expansion: "base",
      levels: { min: 3, max: 3 },
      // A flier with essence, immune to poison and bleeding.
      healthTypes: [{ type: "Essence", kinds: 1 }],
      flies: true,
      resistances: [
        { type: "Poison", min: 1, max: 1 },
        { type: "Bleeding", min: 1, max: 1 },
        { type: "Force", min: 0.014, max: 0.014 },
      ],
      immunities: ["Poison", "Bleeding", "Burning"],
      regions: [{ region: "fixture-land", spawns: 1 }],
      source: source("gameplay/journal/bestiary/fixture_drowner.journal"),
    },
  ],
  quests: [{ id: "A0000000-00000000-00000000-00000009", titleStringId: "9001180" }],
  labels: {
    resistances: [{ type: "Fire", nameStringId: "9001191" }],
    effects: [
      { effect: "Knockdown", nameStringId: "9001192" },
      { effect: "HeavyKnockdown", nameStringId: "9001193" },
    ],
    health: [],
  },
} satisfies typeof BestiaryFile.Encoded;
export const bestiary = Schema.decodeSync(BestiaryFile)(bestiaryJson);

export const monstersJson = {
  region: "fixture-land",
  spawns: [
    {
      id: WOLVES,
      position: { x: 120, y: -40, z: 3 },
      across: 280,
      // No health type: the spawn's templates mix them.
      entries: [
        {
          entry: WOLF,
          level: 5,
          levelMax: 7,
          limit: 4,
          resistances: [
            { type: "Fire", value: -0.2 },
            { type: "Force", value: 0.028, valueMax: 0.042 },
          ],
          immunities: ["Knockdown", "HeavyKnockdown", "Burning"],
          carries: [WOLF_TROPHY],
        },
      ],
      conditions: [{ _tag: "TimeSlot", begin: 75600, end: 18000 }],
      availability: "new-game",
      expansion: "base",
      source: encounter(0),
    },
    {
      id: DROWNERS,
      position: { x: -40, y: 120, z: 0 },
      across: 0,
      entries: [
        {
          entry: DROWNER,
          level: 3,
          healthType: "Essence",
          flies: true,
          resistances: [
            { type: "Poison", value: 1 },
            { type: "Bleeding", value: 1 },
            { type: "Force", value: 0.014 },
          ],
          immunities: ["Poison", "Bleeding", "Burning"],
        },
      ],
      conditions: [],
      availability: "story",
      nest: NEST,
      expansion: "base",
      source: encounter(1),
    },
  ],
} satisfies typeof MonstersFile.Encoded;
export const monsters = Schema.decodeSync(MonstersFile)(monstersJson);

export const monsterStringsJson = {
  locale: "en",
  strings: {
    "9001100": "Beasts",
    "9001101": "Necrophages",
    "9001102": "Fixture Wolf",
    "9001180": "Contract: The Fixture Pack",
    "9001190": "Igni Sign",
    "9001191": "Fire resistance",
    "9001192": "Knock-down",
    "9001193": "Knock-down",
  },
};
export const monsterStrings = Schema.decodeSync(StringsFile)(monsterStringsJson);

export const bestiaryStringsJson = {
  locale: "en",
  strings: {
    "9001110": "Wolves hunt in packs.",
    "9001111": "They fear fire.",
    "9001112": "The pack's leader is the fixture's secret.",
  },
};
export const bestiaryStrings = Schema.decodeSync(StringsFile)(bestiaryStringsJson);

// The wolf always drops the fixture sword; the drowner may, as some of its templates name the
// table only by chance (`uncertainDrops`).
export const WOLF_DROPS = "_monster__Fixture wolf";
export const DROWNER_DROPS = "_monster__Fixture drowner";
const dropTable = (id: string, name: string, entry: string) => ({
  id,
  entries: [{ item: "fixture_sword", quantity: { min: 1, max: 1 }, odds: { _tag: "Guaranteed" } }],
  rolls: { min: 1, max: 1 },
  source: 0,
  giver: { _tag: "Creature", name, bestiary: [entry] },
});
export const dropTables = [
  dropTable(WOLF_DROPS, "Fixture wolf", WOLF),
  dropTable(DROWNER_DROPS, "Fixture drowner", DROWNER),
];
export const bestiaryWithDropsJson = {
  ...bestiaryJson,
  entries: [
    { ...bestiaryJson.entries[0]!, drops: [WOLF_DROPS] },
    { ...bestiaryJson.entries[1]!, drops: [DROWNER_DROPS], uncertainDrops: [DROWNER_DROPS] },
  ],
} satisfies typeof BestiaryFile.Encoded;

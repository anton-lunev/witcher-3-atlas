import { Schema } from "effect";
import { expect, test } from "vitest";
import type { GearFacts } from "../../src/data/gear.ts";
import { SearchItem } from "../../src/data/schema.ts";
import { gearGroups, gearWindow, statDifference } from "../../src/items/gear-for-level.ts";

const point = (value: number) => ({ min: value, max: value });
const sword = (id: number, patch: Partial<typeof SearchItem.Encoded> = {}) =>
  Schema.decodeSync(SearchItem)({
    nameStringId: String(id),
    category: "steelsword",
    quality: 4,
    found: [0],
    sold: [],
    picked: [],
    gear: { stat: "SlashingDamage", fixed: point(231) },
    ...patch,
  });
const rows = (items: SearchItem[], level = 24) =>
  gearGroups(items, level, "relic").flatMap((group) => group.rows);

test("only fixed places count, including a placed diagram, and magic is opt-in", () => {
  const items = [
    sword(1),
    sword(2, { found: [], sold: [2] }),
    sword(3, { found: [], crafted: [0] }),
    sword(4, { found: [], mayHold: [0] }),
    sword(5, { found: [], picked: [0] }),
    sword(6, { quality: 3 }),
    sword(7, { quality: 2 }),
    sword(8, { found: [], crafted: [3] }),
  ];
  expect(rows(items).map((row) => row.index)).toEqual([0, 1, 2]);
  expect(gearGroups(items, 24, "magic")[0]?.rows.map((row) => row.index)).toEqual([0, 1, 2, 5]);
});

test("required levels overlap the inclusive, bounded window", () => {
  const levels = [21, 22, 26, 27].map((level) => sword(level, { level }));
  expect(rows([...levels, sword(5, { level: 20, levelMax: 22 })]).map((row) => row.index)).toEqual([
    2, 1, 4,
  ]);
  expect(gearWindow(1)).toEqual({ min: 1, max: 3 });
  expect(gearWindow(100)).toEqual({ min: 98, max: 100 });
  const edges = [0, 1, 3, 4, 97, 98, 100, 101].map((level) => sword(level, { level }));
  expect(rows(edges, 1).map((row) => row.required.min)).toEqual([3, 1]);
  expect(rows(edges, 100).map((row) => row.required.min)).toEqual([100, 98]);
});

const scaled: GearFacts = {
  stat: "SlashingDamage",
  autogen: { base: point(31), perLevel: point(8), where: "everywhere", levelBonus: 0 },
};

test("quality and EP1 reductions set both the displayed level and eligibility", () => {
  const witcher = sword(1, { quality: 5, gear: scaled });
  const relic = sword(2, { gear: { ...scaled, ep1: true } });
  const sabre = sword(3, { gear: { ...scaled, sabre: true } });
  expect(rows([witcher, relic, sabre]).map((row) => row.required)).toEqual([point(22), point(22)]);
  const ranged = sword(4, {
    gear: {
      ...scaled,
      autogen: {
        base: point(31),
        perLevel: point(8),
        where: "range",
        levelMin: 10,
        levelMax: 20,
        levelBonus: 1,
      },
    },
  });
  expect(rows([ranged], 9)[0]?.required).toEqual(point(10));
  expect(rows([ranged], 15)[0]?.required).toEqual(point(15));
  expect(rows([ranged], 22)[0]?.required).toEqual(point(20));
  expect(rows([ranged], 23)).toHaveLength(0);
});

test("best guaranteed source ranks ahead of a high roll, then quality, level and localized name", () => {
  const mixed = sword(1, {
    sold: [0],
    gear: {
      stat: "SlashingDamage",
      fixed: point(215),
      autogen: { where: "merchants", levelBonus: 0, base: point(39), perLevel: point(8) },
    },
  });
  const items = [
    mixed,
    sword(2, { gear: { stat: "SlashingDamage", fixed: { min: 220, max: 350 } } }),
    sword(3, { quality: 5 }),
    sword(4, { level: 25 }),
    sword(5),
    sword(6),
  ];
  const ranked = gearGroups(items, 24, "relic", (id) => (id === "6" ? "A" : "Z"))[0]?.rows;
  expect(ranked?.map((row) => row.index)).toEqual([2, 3, 5, 4, 0, 1]);
  expect(ranked?.[4]).toMatchObject({
    key: 231,
    stat: { min: 215, max: 247 },
    required: { min: 22, max: 26 },
  });
});

test("only eligible namesakes contribute their rarity, levels and guaranteed stats", () => {
  const variant = (value: number) => ({ stat: "SlashingDamage" as const, fixed: point(value) });
  const item = sword(1, {
    level: 9,
    levelMax: 39,
    gear: {
      stat: "SlashingDamage",
      variants: [
        variant(111),
        { ...variant(223), quality: 5 },
        { ...variant(239), quality: 3 },
        variant(351),
      ],
    },
  });
  expect(rows([item], 16)).toEqual([]);
  expect(rows([item], 10)[0]).toMatchObject({ stat: point(111), required: point(9) });
  expect(rows([item])[0]).toMatchObject({
    stat: point(223),
    required: point(22),
    key: 223,
    item: { quality: 5 },
  });
  expect(gearGroups([item], 24, "magic")[0]?.rows[0]).toMatchObject({
    stat: { min: 223, max: 239 },
    required: { min: 22, max: 26 },
    key: 239,
  });
  expect(rows([{ ...item, quality: 3 }])[0]?.key).toBe(223);
  expect(rows([item], 27)).toEqual([]);
});

test("a school crossbow above the last threshold requires 32 less one and its quality bonus", () => {
  const bow = sword(1, {
    category: "crossbow",
    quality: 5,
    gear: { stat: "attack_power", fixed: point(2.25) },
  });
  expect(rows([bow], 29)[0]).toMatchObject({ required: point(29), key: 2.25 });
  expect(rows([bow], 26)).toEqual([]);
});

test("a gap between two sources is not itself an obtainable level", () => {
  const mixed = sword(1, {
    sold: [0],
    gear: {
      stat: "SlashingDamage",
      fixed: point(111),
      autogen: { where: "merchants", levelBonus: 0, base: point(111), perLevel: point(8) },
    },
  });
  expect(rows([mixed])).toEqual([]);
});

test("crossbows without attack power use required level then quality and show no invented stat", () => {
  const bow = (level: number, quality: number) =>
    sword(level + quality, {
      category: "crossbow",
      quality,
      level,
      gear: { stat: "attack_power" },
    });
  const ranked = rows([bow(23, 5), bow(24, 4), bow(24, 5)]);
  expect(ranked.map((row) => row.index)).toEqual([2, 1, 0]);
  expect(ranked[0]?.stat).toBeUndefined();
});

test("a crossbow variant without power still qualifies by its own required level", () => {
  const bow = sword(1, {
    category: "crossbow",
    level: 1,
    levelMax: 29,
    gear: {
      stat: "attack_power",
      variants: [
        { stat: "attack_power", quality: 4 },
        { stat: "attack_power", fixed: point(2.25), quality: 5 },
      ],
    },
  });
  expect(rows([bow], 1)[0]).toMatchObject({ required: point(1), stat: undefined, key: 1 });
  expect(rows([bow], 15)).toEqual([]);
  expect(rows([bow], 29)[0]).toMatchObject({ required: point(29), stat: point(2.25) });
});

test("stat differences use both ends and never compare missing values or level keys", () => {
  const row = rows([
    sword(1, { gear: { stat: "SlashingDamage", fixed: { min: 223, max: 251 } } }),
  ])[0]!;
  expect(statDifference(row, { min: 203, max: 203 })).toEqual({ min: 20, max: 48 });
  expect(statDifference(row, { min: 201, max: 206 })).toEqual({ min: 17, max: 50 });
  expect(statDifference(row, undefined)).toBeUndefined();
  expect(statDifference({ ...row, stat: point(375.4) }, point(308.5))).toEqual(point(66));
  expect(statDifference({ ...row, stat: point(308.5) }, point(375.4))).toEqual(point(-66));
  expect(statDifference({ ...row, stat: undefined }, { min: 203, max: 203 })).toBeUndefined();
});

test("armor classes follow each slot, with a classless group only where needed", () => {
  const chest = (id: number, gear: GearFacts) => sword(id, { category: "armor", gear });
  const armor = { stat: "armor", fixed: point(150) } as const;
  const groups = gearGroups([chest(1, armor), chest(2, { ...armor, class: "heavy" })], 24, "relic");
  expect(groups.map((g) => [g.slot, g.class, g.rows.length])).toEqual([
    ["steelsword", undefined, 0],
    ["silversword", undefined, 0],
    ["crossbow", undefined, 0],
    ["armor", "light", 0],
    ["armor", "medium", 0],
    ["armor", "heavy", 1],
    ["armor", undefined, 1],
    ...["gloves", "pants", "boots"].flatMap((slot) =>
      ["light", "medium", "heavy"].map((c) => [slot, c, 0]),
    ),
  ]);
});

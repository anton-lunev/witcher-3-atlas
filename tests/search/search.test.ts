import { Schema } from "effect";
import { beforeAll, expect, test } from "vitest";
import { AtlasEntry, RegionId, SearchFile, StringsFile } from "../../src/data/schema.ts";
import { i18nReady } from "../../src/i18n/i18n.ts";
import { type SearchGroup, type SearchIndex, buildIndex, labelOf } from "../../src/search/index.ts";
import { fold, tokenize } from "../../src/search/normalize.ts";

const VELEN = Schema.decodeSync(RegionId)("velen");
const SKELLIGE = Schema.decodeSync(RegionId)("skellige");

const strings = Schema.decodeSync(StringsFile)({
  locale: "en",
  strings: {
    "1": "Velen",
    "2": "Skellige",
    "10": "Crow's Perch",
    "11": "Kaer Trolde",
    "12": "Crach an Craite",
    "13": "Oxenfurt",
    "20": "Blacksmith",
    "21": "Armorer",
    "30": "Contract: The Griffin from the Highlands",
    "31": "Gwent: Skellige Style",
    "32": "Griffin School Gear",
    "40": "Griffin silver sword",
    "41": "Griffin steel sword",
    "50": "Crach an Craite",
  },
});

const entry = Schema.decodeSync(AtlasEntry)({
  schemaVersion: 1,
  gameBuild: "test",
  regions: [
    { id: "velen", manifest: "velen.json", nameStringIds: ["1"] },
    { id: "skellige", manifest: "skellige.json", nameStringIds: ["2"] },
  ],
  locales: [],
  coverage: "coverage.json",
  legend: "legend.json",
});

const file = Schema.decodeSync(SearchFile)({
  regions: ["velen", "skellige"],
  kinds: [
    { pinType: "Armorer", nameStringId: "21" },
    { pinType: "Blacksmith", nameStringId: "20" },
  ],
  spots: [
    { _tag: "Pin", region: 0, sel: "velen/RoadSign/crows_perch", pinType: "RoadSign", name: "10" },
    {
      _tag: "Pin",
      region: 1,
      sel: "skellige/RoadSign/kaer_trolde",
      pinType: "RoadSign",
      name: "11",
    },
    {
      _tag: "Merchant",
      region: 0,
      sel: "velen/Blacksmith/smith_a",
      pinType: "Blacksmith",
      kinds: ["Blacksmith"],
      x: 1,
      y: 2,
      near: "10",
    },
    {
      _tag: "Merchant",
      region: 0,
      sel: "velen/Blacksmith/smith_b",
      pinType: "Blacksmith",
      kinds: ["Blacksmith"],
      near: "10",
    },
    {
      _tag: "Pin",
      region: 1,
      sel: "skellige/GwentPlayer/crach",
      pinType: "GwentPlayer",
      name: "12",
      near: "11",
    },
    { _tag: "Container", region: 1, sel: "skellige/Container/chest", kind: "chest", near: "11" },
    { _tag: "Pin", region: 0, sel: "velen/RoadSign/oxenfurt", pinType: "RoadSign", name: "13" },
    {
      _tag: "Merchant",
      region: 1,
      sel: "skellige/Blacksmith/smith_c",
      pinType: "Blacksmith",
      kinds: ["Blacksmith", "Armorer"],
      near: "11",
    },
  ],
  quests: [
    {
      region: 0,
      id: "q_griffin",
      titleStringId: "30",
      type: "contract",
      expansion: "base",
      near: "10",
    },
    {
      region: 1,
      id: "q_gwent",
      titleStringId: "31",
      type: "secondary",
      expansion: "base",
      near: "11",
    },
    {
      region: 1,
      id: "q_gear",
      titleStringId: "32",
      type: "treasure-hunt",
      expansion: "base",
      part: 2,
    },
  ],
  items: [
    { nameStringId: "40", spots: [2, 5] },
    { nameStringId: "41", spots: [5] },
  ],
  cards: [{ nameStringId: "50", won: [4], sold: [], found: [5], quests: [1] }],
});

let index: SearchIndex;
beforeAll(async () => {
  await i18nReady;
  index = buildIndex({ file, strings, legend: undefined, entry });
});

const groups = (query: string, current?: RegionId) =>
  [...index.search(query, current)].map(([group, rows]) => [group, rows.map(labelOf)] as const);
const names = (query: string, group: SearchGroup, current?: RegionId) =>
  index
    .search(query, current)
    .get(group)
    ?.map((row) => row.name) ?? [];

test("fold removes marks, lower-cases and maps the letters NFKD leaves alone", () => {
  expect(fold("Żółw")).toBe("zolw");
  expect(fold("Straße")).toBe("strasse");
  expect(fold("ガード")).toBe("ガード".normalize("NFKD"));
  expect(fold("ﺍﻟﻌﺮﺑﻴﺔ")).toBe("العربية");
});

test("tokenize splits on punctuation and splits CJK words into characters", () => {
  expect(tokenize("Raven's Perch")).toEqual(["Raven", "s", "Perch"]);
  expect(tokenize("古い砦")).toEqual(["古", "い", "砦"]);
  expect(tokenize(" - ' ")).toEqual([]);
});

test.each([
  ["a full name", "Kaer Trolde", "Kaer Trolde"],
  ["a half-typed name", "kaer tro", "Kaer Trolde"],
  ["the wrong case", "kAER tROLDE", "Kaer Trolde"],
  ["two adjacent letters swapped", "Oxenfrut", "Oxenfurt"],
  ["an apostrophe left out", "crows perch", "Crow's Perch"],
])("%s finds the place first", (_label, query, expected) => {
  expect(names(query, "places")[0]).toBe(expected);
});

test("a region is a place that opens its map", () => {
  const [region] = index.search("skellige").get("places") ?? [];
  expect(region).toMatchObject({
    name: "Skellige",
    detail: "Map",
    target: { kind: "region", region: SKELLIGE },
  });
});

test("groups come in a fixed order, places and quests before the items in containers", () => {
  expect(groups("griffin").map(([group]) => group)).toEqual(["quests", "items"]);
  expect(names("griffin", "quests")).toEqual([
    "Griffin School Gear",
    "Contract: The Griffin from the Highlands",
  ]);
  expect(groups("crach")).toEqual([
    ["people", ["Crach an Craite, Gwent Player · near Kaer Trolde · Skellige"]],
    [
      "cards",
      [
        "Crach an Craite, Won from Crach an Craite · near Kaer Trolde · Skellige",
        "Crach an Craite, In: Chest · near Kaer Trolde · Skellige",
        "Crach an Craite, Reward in Gwent: Skellige Style · near Kaer Trolde · Skellige",
      ],
    ],
  ]);
});

test("every row says where it is: its region, its nearest named place, and what it is", () => {
  expect(groups("blacksmith")).toEqual([
    [
      "people",
      [
        "Blacksmith (1), near Crow's Perch · Velen",
        "Blacksmith (2), near Crow's Perch · Velen",
        "Blacksmith, Armorer · near Kaer Trolde · Skellige",
      ],
    ],
  ]);
  expect(names("armorer", "people")).toEqual(["Blacksmith"]);
  expect(labelOf(index.search("gear").get("quests")?.[0] ?? fail())).toBe(
    "Griffin School Gear, Treasure hunt, Part 2 · Skellige",
  );
});

test("an item is one row for each place that gives it, the current region's first", () => {
  expect(index.search("silver sword").get("items")?.map(labelOf)).toEqual([
    "Griffin silver sword, Sold by Blacksmith · near Crow's Perch · Velen",
    "Griffin silver sword, In: Chest · near Kaer Trolde · Skellige",
  ]);
  expect(index.search("silver sword", SKELLIGE).get("items")?.map(labelOf)).toEqual([
    "Griffin silver sword, In: Chest · near Kaer Trolde · Skellige",
    "Griffin silver sword, Sold by Blacksmith · near Crow's Perch · Velen",
  ]);
});

test("the current region's place comes first among equal matches", () => {
  expect(index.search("blacksmith", SKELLIGE).get("people")?.map(labelOf)).toEqual([
    "Blacksmith, Armorer · near Kaer Trolde · Skellige",
    "Blacksmith (1), near Crow's Perch · Velen",
    "Blacksmith (2), near Crow's Perch · Velen",
  ]);
});

test("a row is found again by its key, also one the list would number", () => {
  const rows = index.search("blacksmith").get("people") ?? [];
  const second = rows[1] ?? fail();
  expect(index.row(second.key)).toMatchObject({
    key: second.key,
    target: { kind: "spot", region: VELEN, spot: { sel: "velen/Blacksmith/smith_b" } },
  });
  const sword = index.search("steel sword").get("items")?.[0] ?? fail();
  expect(index.row(sword.key)).toEqual(sword);
  expect(index.row("item:99@0")).toBeUndefined();
  expect(index.row("nonsense")).toBeUndefined();
});

test("every key in a result is unique", () => {
  for (const query of ["crach", "griffin", "blacksmith", "sword"]) {
    const keys = [...index.search(query).values()].flat().map((row) => row.key);
    expect(new Set(keys).size).toBe(keys.length);
  }
});

test("no tokens and no match both return nothing", () => {
  expect(index.search("").size).toBe(0);
  expect(index.search("'-").size).toBe(0);
  expect(index.search("zzzz").size).toBe(0);
});

test("an index is reused for the same file and strings", () => {
  expect(buildIndex({ file, strings, legend: undefined, entry })).toBe(index);
  expect(buildIndex({ file, strings: undefined, legend: undefined, entry })).not.toBe(index);
  expect(index.size).toBe(2 + 7 + 3 + 2 + 1);
});

function fail(): never {
  throw new Error("missing row");
}

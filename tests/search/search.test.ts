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
    "14": "Hidden Treasure",
    "42": "Celandine",
    "50": "Crach an Craite",
    "15": "Honeycomb",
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
    {
      _tag: "Herb",
      region: 0,
      sel: "velen/W3Herb/celandine/900/900/0",
      item: "celandine",
      count: 12,
      x: 900,
      y: 900,
      near: "10",
    },
    {
      _tag: "Pin",
      region: 1,
      sel: "skellige/TreasureHuntMappin/hoard",
      pinType: "TreasureHuntMappin",
      name: "14",
      near: "11",
    },
    { _tag: "Pin", region: 0, sel: "velen/Beehive/hive", pinType: "Beehive", name: "15" },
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
    { nameStringId: "40", sold: [2], found: [5, 9], picked: [] },
    { nameStringId: "41", sold: [], found: [5], picked: [] },
    { nameStringId: "42", sold: [2, 3], found: [], picked: [8] },
  ],
  cards: [{ nameStringId: "50", won: [4], sold: [], found: [5, 9], quests: [1] }],
});

const encoded = Schema.encodeSync(SearchFile)(file);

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

test.each(["hive", "beehive", "bee hive", "honeycomb"])(
  "%s finds the honeycomb pin, which shows under the game's name",
  (query) => {
    expect(names(query, "places")).toContain("Honeycomb");
  },
);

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
        "Crach an Craite, Found in Chest · near Kaer Trolde · Skellige",
        "Crach an Craite, Found in Hidden Treasure · near Kaer Trolde · Skellige",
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

test("an item is one row that sums up where it is had", () => {
  expect(index.search("sword").get("items")?.map(labelOf)).toEqual([
    "Griffin steel sword, Found in 1 place",
    "Griffin silver sword, Sold by 1 merchant · Found in 2 places",
  ]);
  expect(index.search("celandine").get("items")?.map(labelOf)).toEqual([
    "Celandine, Picked at 12 spots · Sold by 2 merchants",
  ]);
});

test("an item's places say how each gives it: sold by a merchant, found in a container or a pin, picked from a herb", () => {
  const sword = index.search("silver sword").get("items")?.[0] ?? fail();
  expect(index.places(sword.key, SKELLIGE)?.map(labelOf)).toEqual([
    "Griffin silver sword, Found in Chest · near Kaer Trolde · Skellige",
    "Griffin silver sword, Found in Hidden Treasure · near Kaer Trolde · Skellige",
    "Griffin silver sword, Sold by Blacksmith · near Crow's Perch · Velen",
  ]);
});

test("an item's places start in the current region, nearest the view, and a herb's spots never come after its sellers for being a herb", () => {
  const celandine = index.search("celandine").get("items")?.[0] ?? fail();
  const picked = "Celandine, Picked at 12 spots · near Crow's Perch · Velen";
  // A herb's spots spread over its region, so they are as near as any place in it.
  expect(index.places(celandine.key, VELEN, { x: 400, y: 400 })?.map(labelOf)).toEqual([
    picked,
    "Celandine (1), Sold by Blacksmith · near Crow's Perch · Velen",
    "Celandine (2), Sold by Blacksmith · near Crow's Perch · Velen",
  ]);
  expect(index.places(celandine.key, SKELLIGE)?.map(labelOf)[0]).toBe(picked);
  expect(index.places("quest:0", VELEN)).toBeUndefined();
});

test("the file never names a non-merchant as a seller, nor a merchant as a container, nor a pin as a herb", () => {
  const decode = Schema.decodeUnknownSync(SearchFile);
  const withItem = (item: object) => ({ ...encoded, items: [item] });
  expect(() =>
    decode(withItem({ nameStringId: "40", sold: [9], found: [], picked: [] })),
  ).toThrow();
  expect(() =>
    decode(withItem({ nameStringId: "40", sold: [], found: [2], picked: [] })),
  ).toThrow();
  expect(() =>
    decode(withItem({ nameStringId: "40", sold: [], found: [], picked: [5] })),
  ).toThrow();
  expect(() => decode(withItem({ nameStringId: "40", sold: [], found: [], picked: [] }))).toThrow();
  expect(() =>
    decode({
      ...encoded,
      cards: [{ nameStringId: "50", won: [5], sold: [], found: [], quests: [] }],
    }),
  ).toThrow();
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
  const chest = index.places(sword.key)?.[0] ?? fail();
  expect(index.row(chest.key)).toEqual(chest);
  expect(index.row("item:99@0")).toBeUndefined();
  expect(index.row("nonsense")).toBeUndefined();
});

test("every key in a result is unique", () => {
  for (const query of ["crach", "griffin", "blacksmith", "sword", "celandine"]) {
    const rows = [...index.search(query).values()].flat();
    const keys = [
      ...rows.map((row) => row.key),
      ...rows.flatMap((row) => index.places(row.key) ?? []).map((row) => row.key),
    ];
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
  expect(index.size).toBe(2 + 9 + 3 + 3 + 1);
});

function fail(): never {
  throw new Error("missing row");
}

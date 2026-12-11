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
  random: [],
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
    ["people", ["Crach an Craite, Gwent Player · near Kaer Trolde · in Skellige"]],
    ["cards", ["Crach an Craite, Won from 1 player · Found in 2 places · Reward in 1 quest"]],
  ]);
});

test("every row says where it is: its region, its nearest named place, and what it is", () => {
  expect(groups("blacksmith")).toEqual([
    [
      "people",
      [
        "Blacksmith (1), near Crow's Perch · in Velen",
        "Blacksmith (2), near Crow's Perch · in Velen",
        "Blacksmith, Armorer · near Kaer Trolde · in Skellige",
      ],
    ],
  ]);
  expect(names("armorer", "people")).toEqual(["Blacksmith"]);
  expect(labelOf(index.search("gear").get("quests")?.[0] ?? fail())).toBe(
    "Griffin School Gear, Treasure hunt, Part 2 · in Skellige",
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

test("an item row opens the item by its name's string ID, not by a place", () => {
  const sword = index.search("silver sword").get("items")?.[0] ?? fail();
  expect(sword.target).toEqual({ kind: "item", item: 0, name: "40" });
  expect(
    index
      .search("griffin")
      .get("items")
      ?.map((row) => row.target.kind),
  ).toEqual(["item", "item"]);
});

test("a crafted item counts its diagrams, and an item only crafted still needs a diagram", () => {
  const decode = Schema.decodeUnknownSync(SearchFile);
  const crafted = buildIndex({
    file: decode({
      ...encoded,
      items: [
        ...encoded.items,
        { nameStringId: "43", sold: [], found: [], picked: [], crafted: [0] },
      ],
    }),
    strings: Schema.decodeSync(StringsFile)({
      locale: "en",
      strings: { ...strings.strings, "43": "Griffin armour" },
    }),
    legend: undefined,
    entry,
  });
  expect(crafted.search("armour").get("items")?.map(labelOf)).toEqual([
    "Griffin armour, Crafted from 1 diagram or formula",
  ]);
  expect(() =>
    decode({
      ...encoded,
      items: [{ nameStringId: "43", sold: [], found: [], picked: [], crafted: [7] }],
    }),
  ).toThrow();
});

test("a card only a random win gives has its row, counting the random-reward players", () => {
  const withRandom = buildIndex({
    file: Schema.decodeSync(SearchFile)({
      ...encoded,
      cards: [
        ...encoded.cards,
        { nameStringId: "51", won: [], sold: [], found: [], quests: [], random: true },
        { nameStringId: "52", won: [], sold: [], found: [], quests: [] },
      ],
      random: [4],
    }),
    strings: Schema.decodeSync(StringsFile)({
      locale: "en",
      strings: { ...strings.strings, "51": "Impenetrable Fog", "52": "Unseen Fog" },
    }),
    legend: undefined,
    entry,
  });
  // The card no one gives has no row; the random one opens its item view.
  expect(withRandom.search("fog").get("cards")?.map(labelOf)).toEqual([
    "Impenetrable Fog, Maybe won as a random card at 1 place",
  ]);
  expect(withRandom.search("fog").get("cards")?.[0]?.target).toMatchObject({
    kind: "item",
    name: "51",
  });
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
  // The random-reward players are players: a container spot there is refused.
  expect(() => decode({ ...encoded, random: [5] })).toThrow();
  expect(() => decode({ ...encoded, random: [4] })).not.toThrow();
});

test("the current region's place comes first among equal matches", () => {
  expect(index.search("blacksmith", SKELLIGE).get("people")?.map(labelOf)).toEqual([
    "Blacksmith, Armorer · near Kaer Trolde · in Skellige",
    "Blacksmith (1), near Crow's Perch · in Velen",
    "Blacksmith (2), near Crow's Perch · in Velen",
  ]);
});

test("a row's own number does not stop it being found: Blacksmith (2) lists the blacksmiths", () => {
  expect(names("Blacksmith (2)", "people")).toEqual(names("blacksmith", "people"));
  expect(names("blacksmith(2)", "people")).toHaveLength(3);
  expect(index.find("Blacksmith (2)")?.key).toBe(
    index.search("blacksmith").get("people")?.[1]?.key,
  );
  // A bare number is still a query of its own.
  expect(index.search("(2)").size).toBe(0);
});

test("a row's number names the same row whatever is typed and wherever the page is", () => {
  const numbers = (query: string, current?: typeof VELEN) =>
    (index.search(query, current).get("people") ?? [])
      .filter(({ name }) => name.endsWith(")"))
      .map(({ key, name }) => `${key} ${name}`)
      .sort();
  const reference = numbers("blacksmith");
  expect(reference).toHaveLength(2);
  for (const query of ["blacksm", "Blacksmith (2)", "blacksmiht"]) {
    for (const current of [undefined, VELEN, SKELLIGE]) {
      expect(numbers(query, current), `${query} on ${current}`).toEqual(reference);
    }
  }
});

// An index of pins that carry only these names, in one region.
function pinsNamed(names: ReadonlyArray<string>): SearchIndex {
  const ids = names.map((_name, at) => String(700 + at));
  return buildIndex({
    file: Schema.decodeSync(SearchFile)({
      regions: ["velen"],
      kinds: [],
      spots: ids.map((name, at) => ({
        _tag: "Pin",
        region: 0,
        sel: `velen/RoadSign/pin_${at}`,
        pinType: "RoadSign",
        name,
      })),
      quests: [],
      items: [],
      cards: [],
      random: [],
    }),
    strings: Schema.decodeSync(StringsFile)({
      locale: "en",
      strings: Object.fromEntries(ids.map((id, at) => [id, names[at] ?? ""])),
    }),
    legend: undefined,
    entry,
  });
}
const placeNames = (found: SearchIndex, query: string) =>
  found
    .search(query)
    .get("places")
    ?.map((row) => row.name) ?? [];

test("a name that matches exactly or by prefix is not padded with look-alikes", () => {
  expect(placeNames(pinsNamed(["Keira Metz", "Deira"]), "keira")).toEqual(["Keira Metz"]);
  expect(placeNames(pinsNamed(["Potion of Swallow", "Cotton", "Onion"]), "potion")).toEqual([
    "Potion of Swallow",
  ]);
});

test("a misspelling is forgiven when nothing matches without it", () => {
  const found = pinsNamed(["Keira Metz", "Deira"]);
  expect(placeNames(found, "keirra")).toContain("Keira Metz");
  expect(placeNames(found, "keira metzz")).toEqual(["Keira Metz"]);
});

test("a card is one row that counts its places, and opens like an item", () => {
  const [crach] = index.search("crach").get("cards") ?? [];
  expect(crach).toMatchObject({
    key: "card:0",
    name: "Crach an Craite",
    detail: "Won from 1 player · Found in 2 places · Reward in 1 quest",
    target: { kind: "item", item: 0, name: "50" },
  });
  expect(index.row("card:0")).toEqual(crach);
});

test("a card no one gives has no row, since choosing it would land on nothing", () => {
  const unsourced = buildIndex({
    file: Schema.decodeSync(SearchFile)({
      ...encoded,
      cards: [...encoded.cards, { nameStringId: "51", won: [], sold: [], found: [], quests: [] }],
    }),
    strings: Schema.decodeSync(StringsFile)({
      locale: "en",
      strings: { ...strings.strings, "51": "Crach's Shadow" },
    }),
    legend: undefined,
    entry,
  });
  expect(
    unsourced
      .search("crach")
      .get("cards")
      ?.map((row) => row.name),
  ).toEqual(["Crach an Craite"]);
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
  expect(index.row("item:99")).toBeUndefined();
  expect(index.row("nonsense")).toBeUndefined();
});

test("every key in a result is unique", () => {
  for (const query of ["crach", "griffin", "blacksmith", "sword", "celandine"]) {
    const rows = [...index.search(query).values()].flat();
    const keys = rows.map((row) => row.key);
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

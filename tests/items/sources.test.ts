import { Schema } from "effect";
import { beforeAll, expect, test } from "vitest";
import { catalogFeature, featureId, herbRows } from "../../src/data/catalog.ts";
import {
  FeaturesFile,
  HerbsFile,
  SearchFile,
  StringId,
  StringsFile,
  WorldPosition,
} from "../../src/data/schema.ts";
import { i18nReady } from "../../src/i18n/i18n.ts";
import {
  busiestRegion,
  findSources,
  itemHome,
  regionSourcePins,
  regionTotals,
  sourcePins,
  spotName,
  totalOf,
} from "../../src/items/sources.ts";

const name = Schema.decodeSync(StringId);
const strings = Schema.decodeSync(StringsFile)({
  locale: "en",
  strings: { "20": "Hattori", "42": "Celandine" },
});

// Celandine: picked in Velen (12 plants), sold by two Velen merchants, one of them at a later place,
// and by one in Skellige; held by a Skellige chest. A Gwent card is won from a Skellige player.
const file = Schema.decodeSync(SearchFile)({
  regions: ["velen", "skellige"],
  kinds: [],
  spots: [
    {
      _tag: "Merchant",
      region: 0,
      sel: "velen/Herbalist/a",
      pinType: "Herbalist",
      kinds: ["Herbalist"],
      x: 1,
      y: 2,
      name: "20",
    },
    {
      _tag: "Merchant",
      region: 0,
      sel: "velen/Herbalist/b/phase/1",
      pinType: "Herbalist",
      kinds: ["Herbalist"],
      x: 30,
      y: 40,
      floor: "house.1",
    },
    {
      _tag: "Herb",
      region: 0,
      sel: "velen/W3Herb/celandine/10/10/0",
      item: "celandine",
      count: 12,
      x: 10,
      y: 10,
      name: "42",
    },
    {
      _tag: "Merchant",
      region: 1,
      sel: "skellige/Herbalist/c",
      pinType: "Herbalist",
      kinds: ["Herbalist"],
    },
    { _tag: "Container", region: 1, sel: "skellige/Container/chest", kind: "chest", x: 5, y: 5 },
    { _tag: "Pin", region: 1, sel: "skellige/GwentPlayer/crach", pinType: "GwentPlayer" },
  ],
  quests: [{ region: 1, id: "q_gwent", titleStringId: "31", type: "secondary", expansion: "base" }],
  items: [
    { nameStringId: "42", sold: [0, 1, 3], found: [4], picked: [2] },
    { nameStringId: "43", sold: [], found: [], picked: [], crafted: [0] },
  ],
  cards: [
    { nameStringId: "50", won: [5], sold: [], found: [], quests: [0] },
    { nameStringId: "51", won: [], sold: [], found: [], quests: [0] },
  ],
  random: [],
});

const herbs = herbRows(
  Schema.decodeSync(HerbsFile)({
    region: "velen",
    kinds: [{ item: "celandine", nameStringId: "42", tables: [], templates: [], count: 2 }],
    points: { x: [10, 20], y: [10, 20], z: [0, 0] },
    floors: [],
    inside: [],
  }),
);
const features = Schema.decodeSync(FeaturesFile)({
  region: "velen",
  features: [],
}).features;

beforeAll(() => i18nReady);

test("an item is found by its name's string ID, with each place's verb from its list", () => {
  const found = findSources(file, name("42"));
  expect(found?.kind).toBe("item");
  expect(found?.sources.map(({ at, how }) => [at, how])).toEqual([
    [2, "picked"],
    [4, "found"],
    [0, "sold"],
    [1, "sold"],
    [3, "sold"],
  ]);
  expect(findSources(file, name("42"))).toBe(found);
  expect(findSources(file, name("99"))).toBeUndefined();
});

test("a name no item has finds the Gwent card, its players and its quest rewards", () => {
  const card = findSources(file, name("50"));
  expect(card).toMatchObject({ kind: "card", crafted: [], quests: [0] });
  expect(card?.sources.map(({ how }) => how)).toEqual(["won"]);
});

test("a card only a quest gives lands in the region of that quest, an item of no source nowhere", () => {
  const rewarded = findSources(file, name("51"));
  expect(rewarded?.sources).toEqual([]);
  expect(rewarded === undefined ? undefined : itemHome(file, rewarded)).toBe(1);
  const won = findSources(file, name("50"));
  expect(won === undefined ? undefined : itemHome(file, won)).toBe(1);
});

test("a card that shares its name with an item is refused, as findSources would hide it", () => {
  expect(() =>
    Schema.decodeSync(SearchFile)({
      ...Schema.encodeSync(SearchFile)(file),
      cards: [{ nameStringId: "42", won: [], sold: [], found: [], quests: [0] }],
    }),
  ).toThrow(/card 42 shares its name with an item/);
});

test("a crafted item lists its diagrams and has no place of its own", () => {
  const armour = findSources(file, name("43"));
  expect(armour?.crafted).toEqual([0]);
  expect(armour === undefined ? undefined : regionTotals(armour)).toEqual([]);
});

test("each region's total counts a herb kind by its plants, and the busiest region wins", () => {
  const found = findSources(file, name("42"));
  const totals = found === undefined ? [] : regionTotals(found);
  expect(totals).toEqual([
    { region: 0, sold: 2, found: 0, picked: 12, won: 0, random: 0, may: 0 },
    { region: 1, sold: 1, found: 1, picked: 0, won: 0, random: 0, may: 0 },
  ]);
  expect(totals.map(totalOf)).toEqual([14, 2]);
  expect(busiestRegion(totals)).toBe(0);
  expect(busiestRegion([])).toBeUndefined();
  // A tie goes to the first region in the file's order.
  expect(
    busiestRegion([
      { region: 3, sold: 1, found: 0, picked: 0, won: 0, random: 0, may: 0 },
      { region: 5, sold: 0, found: 1, picked: 0, won: 0, random: 0, may: 0 },
    ]),
  ).toBe(3);
});

test("the region's sources become pins: every plant of the herb, the page's own pins, and pins made from spots", () => {
  const found = findSources(file, name("42"));
  if (found === undefined) throw new Error("no celandine");
  const own = catalogFeature(
    featureId("velen/Herbalist/a"),
    "Herbalist",
    "Hattori",
    Schema.decodeSync(WorldPosition)({ x: 1, y: 2, z: 0 }),
  );
  const pins = sourcePins(found, 0, {
    features: [],
    catalog: [own],
    herbs,
    spotName: (spot) => spotName(spot, strings, undefined),
  });
  expect(pins.map((pin) => pin.id)).toEqual([
    "velen/W3Herb/celandine/10/10/0",
    "velen/W3Herb/celandine/20/20/0",
    "velen/Herbalist/a",
    "velen/Herbalist/b/phase/1",
  ]);
  expect(pins[0]).toMatchObject({ pinType: "Herb", sourceTag: "Celandine" });
  expect(pins[2]).toBe(own);
  expect(pins[3]).toMatchObject({
    pinType: "Herbalist",
    floorId: "house.1",
    position: { x: 30, y: 40, z: 0 },
  });
  // A spot with no position gives no pin.
  const skellige = sourcePins(found, 1, {
    features: [],
    catalog: [],
    herbs,
    spotName: (spot) => spotName(spot, strings, undefined),
  });
  expect(skellige.map((pin) => [pin.id, pin.pinType])).toEqual([
    ["skellige/Container/chest", "Container"],
  ]);
});

test("the pins keep their identity while their inputs do", () => {
  const found = findSources(file, name("42"));
  if (found === undefined) throw new Error("no celandine");
  const catalog = features;
  const pins = regionSourcePins(found, 0, features, catalog, herbs, strings, undefined);
  expect(regionSourcePins(found, 0, features, catalog, herbs, strings, undefined)).toBe(pins);
  expect(regionSourcePins(found, 1, features, catalog, herbs, strings, undefined)).not.toBe(pins);
});

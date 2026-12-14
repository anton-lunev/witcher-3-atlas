import { Schema, Struct } from "effect";
import { expect, test } from "vitest";
import {
  FeatureId,
  GwentCard,
  GwentFile,
  RegionId,
  SearchFile,
  StringsFile,
} from "../../src/data/schema.ts";
import {
  cardLabels,
  cardName,
  cardRow,
  cardsByRow,
  cardStrength,
  checklistGroups,
  placeKinds,
  sourceKinds,
} from "../../src/gwent/checklist.ts";
import { findSources, regionTotals } from "../../src/items/sources.ts";
import { searchIndex } from "../../tools/extract/search-index.ts";
import { feature } from "../builders.ts";

const NAMES: Readonly<Record<string, string>> = {
  neutral_weather: "9001",
  nilf_hero: "9002",
  ballista2: "9003",
  ballista: "9004",
  nilf_leader: "9005",
};
const block = { bundle: "startup.bundle", depotPath: "quests/fixture.w2phase", chunk: 4 };
const card = (
  id: string,
  index: number,
  faction: GwentCard["faction"],
  sources: (typeof GwentCard.Encoded)["sources"] = [],
  origins: (typeof GwentCard.Encoded)["origins"] = [],
): typeof GwentCard.Encoded => ({
  id,
  index,
  nameStringId: NAMES[id] ?? "0",
  faction,
  power: 1,
  types: ["Creature"],
  origins,
  sources,
  source: 0,
});

const INN = "fixture-land/Innkeeper/fixture_innkeeper";
const PLAYER = "fixture-land/GwentPlayer/fixture_innkeeper";
const GUARD = "other-land/GwentPlayer/fixture_guard";
const GWENT = Schema.decodeSync(GwentFile)({
  files: [
    { bundle: "startup.bundle", depotPath: "gameplay/items/def_gwint.xml", contentHash: "0" },
  ],
  factions: [
    { faction: "Nilfgaard", nameStringId: "9101" },
    { faction: "NorthernRealms", nameStringId: "9102" },
  ],
  cards: [
    card("neutral_weather", 1, "Neutral", [], [{ area: "Random", copies: 1 }]),
    card("nilf_hero", 20, "Nilfgaard", [
      { _tag: "Won", player: "fixture_guard", deck: "FixtureDeck" },
      { _tag: "Stock", table: "inn_stock", merchants: [INN] },
    ]),
    card("ballista2", 12, "NorthernRealms"),
    card("ballista", 11, "NorthernRealms", [
      { _tag: "Quest", quest: "A0000000-00000000-00000000-00000001", graph: block },
      { _tag: "Container", table: "chest_table" },
    ]),
    card("nilf_leader", 2, "Nilfgaard"),
  ],
  decks: [{ id: "FixtureDeck", faction: "Nilfgaard", source: 0 }],
  players: [
    {
      id: "fixture_innkeeper",
      templates: ["fixtures/merchants/fixture_innkeeper.w2ent"],
      games: [{ deck: "FixtureDeck", rewards: [], randomReward: true, source: block }],
      features: [PLAYER],
      merchants: [{ feature: PLAYER, merchant: INN }],
    },
    {
      id: "fixture_guard",
      templates: ["fixtures/characters/fixture_guard.w2ent"],
      games: [{ deck: "FixtureDeck", rewards: ["nilf_hero"], randomReward: false, source: block }],
      features: [GUARD],
    },
  ],
  games: [],
});
const STRINGS = Schema.decodeSync(StringsFile)({
  locale: "en",
  strings: {
    "9004": "Ballista",
    "9003": "Ballista",
    "9005": "Emhyr var Emreis<br>His Imperial Majesty",
    "9002": "Fixture Hero",
    "9001": "Fixture Fog",
  },
});
const cardOf = (id: string) => GWENT.cards.find((each) => each.id === id)!;
const FIXTURE_LAND = Schema.decodeSync(RegionId)("fixture-land");
const OTHER_LAND = Schema.decodeSync(RegionId)("other-land");

// Spots: 0 the innkeeper's merchant phase 1, 1 the guard's pin elsewhere, 2 a chest, 3 the merchant
// at its default phase.
const SEARCH = Schema.decodeSync(SearchFile)({
  regions: ["fixture-land", "other-land"],
  kinds: [],
  spots: [
    {
      _tag: "Merchant",
      region: 0,
      sel: `${INN}/phase/1`,
      pinType: "Innkeeper",
      kinds: [],
      x: 60,
      y: -40,
    },
    { _tag: "Pin", region: 1, sel: GUARD, pinType: "GwentPlayer", x: 5, y: 6 },
    {
      _tag: "Container",
      region: 0,
      sel: "fixture-land/Container/chest",
      kind: "chest",
      x: 1,
      y: 2,
    },
    { _tag: "Merchant", region: 0, sel: INN, pinType: "Innkeeper", kinds: [], x: 60, y: -40 },
  ],
  quests: [
    {
      region: 1,
      id: "A0000000-00000000-00000000-00000001",
      titleStringId: "9201",
      type: "secondary",
      expansion: "base",
    },
  ],
  items: [],
  cards: [
    { nameStringId: "9002", won: [1], sold: [0], found: [], quests: [] },
    { nameStringId: "9004", won: [], sold: [], found: [2], quests: [0] },
    { nameStringId: "9001", won: [], sold: [], found: [], quests: [], random: true },
  ],
  random: [3],
});

test("the checklist lists every card by deck in the game's numbering and counts the owned ones", () => {
  const owned = new Set(["ballista", "nilf_hero"]);
  const groups = checklistGroups(GWENT, (id) => owned.has(id));
  expect(
    groups.map(({ faction, cards, owned: count }) => [faction, cards.map(({ id }) => id), count]),
  ).toEqual([
    ["NorthernRealms", ["ballista", "ballista2"], 1],
    ["Nilfgaard", ["nilf_leader", "nilf_hero"], 1],
    ["Neutral", ["neutral_weather"], 0],
  ]);
});

test("a leader's name loses its line break, and two cards of one name are numbered in game order", () => {
  expect(cardName(cardOf("nilf_leader"), STRINGS)).toBe("Emhyr var Emreis His Imperial Majesty");
  expect(cardName(cardOf("nilf_leader"), undefined)).toBe("nilf_leader");
  const labels = cardLabels(
    GWENT.cards,
    (each) => cardName(each, STRINGS),
    (name, number) => `${name} (${number})`,
  );
  expect(labels.get(cardOf("ballista").id)).toBe("Ballista (1)");
  expect(labels.get(cardOf("ballista2").id)).toBe("Ballista (2)");
  expect(labels.get(cardOf("nilf_hero").id)).toBe("Fixture Hero");
});

test("a row says how a card is had, a Random origin counting as a random reward", () => {
  expect(sourceKinds(cardOf("nilf_hero"))).toEqual(["won", "sold"]);
  expect(sourceKinds(cardOf("ballista"))).toEqual(["found", "quest"]);
  expect(sourceKinds(cardOf("neutral_weather"))).toEqual(["random"]);
  expect(sourceKinds(cardOf("ballista2"))).toEqual([]);
});

test("a random card's item view counts every player whose win may give one", () => {
  const fog = findSources(SEARCH, cardOf("neutral_weather").nameStringId!);
  expect(fog?.sources.map(({ spot, how }) => [spot.sel, how])).toEqual([[INN, "random"]]);
  expect(regionTotals(fog!)).toEqual([
    { region: 0, sold: 0, found: 0, picked: 0, won: 0, random: 1, may: 0 },
  ]);
  // A card off the random list has no random places.
  const hero = findSources(SEARCH, cardOf("nilf_hero").nameStringId!);
  expect(hero?.sources.map(({ how }) => how)).toEqual(["won", "sold"]);
});

test("a selected place says how it gives the card in view, for any phase and its Gwent pin", () => {
  const hero = findSources(SEARCH, cardOf("nilf_hero").nameStringId!);
  expect(placeKinds(hero, INN, GWENT)).toEqual(["sold"]);
  expect(placeKinds(hero, `${INN}/phase/2`, GWENT)).toEqual(["sold"]);
  expect(placeKinds(hero, PLAYER, GWENT)).toEqual(["sold"]);
  expect(placeKinds(hero, GUARD, GWENT)).toEqual(["won"]);
  expect(placeKinds(hero, "fixture-land/Container/chest", GWENT)).toEqual([]);
  expect(placeKinds(hero, undefined, GWENT)).toEqual([]);
  expect(placeKinds(undefined, INN, GWENT)).toEqual([]);
});

test("the search index marks a random card, keeps one only a random win gives, and lists its players", () => {
  const index = searchIndex({
    regions: [
      {
        id: FIXTURE_LAND,
        features: [feature("fixture_innkeeper", "GwentPlayer", 60, -40)],
      },
      {
        id: OTHER_LAND,
        features: [
          {
            ...feature("fixture_guard", "GwentPlayer", 5, 6),
            id: Schema.decodeSync(FeatureId)(GUARD),
          },
        ],
      },
    ],
    // Unpaired, the innkeeper plays at its own Gwent pin.
    gwent: { ...GWENT, players: GWENT.players.map(Struct.omit(["merchants"])) },
  });
  const at = (sel: string) => index.spots.findIndex((spot) => spot.sel === sel);
  expect(index.random).toEqual([at(PLAYER)]);
  expect(index.cards.map(({ nameStringId, won, random }) => [nameStringId, won, random])).toEqual([
    ["9001", [], true],
    ["9002", [at(GUARD)], undefined],
  ]);
});

const typed = (
  id: string,
  index: number,
  power: number,
  types: (typeof GwentCard.Encoded)["types"],
): GwentCard =>
  Schema.decodeSync(GwentCard)({
    id,
    index,
    faction: "Nilfgaard",
    power,
    types,
    origins: [],
    sources: [],
    source: 0,
  });

test("cards fall in the deck builder's rows: a hero or spy in its combat row, both rows agile", () => {
  expect(cardRow(typed("leader", 1, 0, ["Leader"]))).toBe("leader");
  expect(cardRow(typed("hero", 2, 10, ["Creature", "Hero", "Melee"]))).toBe("close");
  expect(cardRow(typed("spy", 3, 4, ["Creature", "Spy", "Siege"]))).toBe("siege");
  expect(cardRow(typed("archer", 4, 4, ["Creature", "Ranged"]))).toBe("ranged");
  expect(cardRow(typed("agile", 5, 4, ["Creature", "Melee", "Ranged"]))).toBe("agile");
  expect(cardRow(typed("horn", 6, 0, ["RowModifier", "Melee", "Ranged", "Siege"]))).toBe("special");
  expect(cardRow(typed("scorch", 7, 0, ["GlobalEffect"]))).toBe("special");
  expect(cardRow(typed("frost", 8, 0, ["Weather"]))).toBe("weather");
  expect(cardStrength(typed("frost", 8, 0, ["Weather"]))).toBeUndefined();
  expect(cardStrength(typed("hero", 2, 10, ["Creature", "Hero", "Melee"]))).toBe(10);
});

test("a deck's rows come in the deck builder's order, strongest first, then by name and number", () => {
  const cards = [
    typed("b", 1, 5, ["Creature", "Melee"]),
    typed("a2", 2, 5, ["Creature", "Melee"]),
    typed("frost", 3, 0, ["Weather"]),
    typed("c", 4, 8, ["Creature", "Melee"]),
    typed("a1", 5, 5, ["Creature", "Melee"]),
    typed("leader", 6, 0, ["Leader"]),
    typed("agile", 7, 9, ["Creature", "Melee", "Ranged"]),
  ];
  const names: Readonly<Record<string, string>> = { a1: "A", a2: "A", b: "B", c: "C" };
  const rows = cardsByRow(cards, (each) => names[each.id] ?? each.id, "en");
  expect(rows.map(({ row, cards: inRow }) => [row, inRow.map((each) => each.id)])).toEqual([
    ["leader", ["leader"]],
    ["close", ["c", "a2", "a1", "b"]],
    ["agile", ["agile"]],
    ["weather", ["frost"]],
  ]);
});

import { Schema, Struct } from "effect";
import { expect, test } from "vitest";
import {
  FeatureId,
  GwentCard,
  GwentCardId,
  GwentFile,
  RegionId,
  SearchFile,
  StringsFile,
} from "../../src/data/schema.ts";
import { chosenPlaces, pinsWithout, placesHere, sourcePins } from "../../src/gwent/card-map.ts";
import {
  cardLabels,
  cardName,
  cardPlaces,
  checklistGroups,
  otherRegions,
  placeOf,
  placePinIds,
  sourceKinds,
} from "../../src/gwent/checklist.ts";
import {
  gwentProgressKey,
  setFound,
  found,
  EMPTY_PROGRESS,
} from "../../src/state/progress-model.ts";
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
    { card: "nilf_hero", nameStringId: "9002", won: [1], sold: [0], found: [], quests: [] },
    { card: "ballista", nameStringId: "9004", won: [], sold: [], found: [2], quests: [0] },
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

test("a card's places come from the search index, each with every way it gives the card", () => {
  const hero = cardPlaces(cardOf("nilf_hero"), SEARCH);
  expect(hero.places.map(({ spot, region, kinds }) => [spot.sel, region, kinds])).toEqual([
    [GUARD, "other-land", ["won"]],
    [`${INN}/phase/1`, "fixture-land", ["sold"]],
  ]);
  const ballista = cardPlaces(cardOf("ballista"), SEARCH);
  expect(ballista.places.map(({ kinds }) => kinds)).toEqual([["found"]]);
  expect(ballista.quests.map(({ id, regionId }) => [id, regionId])).toEqual([
    ["A0000000-00000000-00000000-00000001", "other-land"],
  ]);
  expect(
    cardPlaces(cardOf("neutral_weather"), SEARCH).places.map(({ spot, kinds }) => [
      spot.sel,
      kinds,
    ]),
  ).toEqual([[INN, ["random"]]]);
  expect(cardPlaces(cardOf("ballista2"), SEARCH)).toEqual({ places: [], quests: [] });
  expect(cardPlaces(cardOf("ballista2"), undefined)).toEqual({ places: [], quests: [] });
  expect(otherRegions(hero.places, FIXTURE_LAND, [FIXTURE_LAND, OTHER_LAND])).toEqual([
    { region: OTHER_LAND, count: 1 },
  ]);
  expect(otherRegions(hero.places, OTHER_LAND, [FIXTURE_LAND, OTHER_LAND])).toEqual([
    { region: FIXTURE_LAND, count: 1 },
  ]);
});

test("a place stands for its merchant's every phase and the Gwent pin of a merchant who plays", () => {
  const { places } = cardPlaces(cardOf("nilf_hero"), SEARCH);
  const here = places.filter(({ region }) => region === FIXTURE_LAND);
  expect([...placePinIds(here, GWENT)].toSorted()).toEqual(
    [INN, PLAYER, `${INN}/phase/1`].toSorted(),
  );
  expect(placeOf(here, INN, GWENT)?.kinds).toEqual(["sold"]);
  expect(placeOf(here, `${INN}/phase/2`, GWENT)?.kinds).toEqual(["sold"]);
  expect(placeOf(here, PLAYER, GWENT)?.kinds).toEqual(["sold"]);
  expect(placeOf(here, GUARD, GWENT)).toBeUndefined();
  expect(placeOf(here, undefined, GWENT)).toBeUndefined();
});

test("the map's pin arrays keep their identity while nothing changes", () => {
  const hero = cardOf("nilf_hero");
  const places = chosenPlaces(hero, SEARCH);
  expect(chosenPlaces(hero, SEARCH)).toBe(places);
  expect(chosenPlaces(undefined, SEARCH)).toBeUndefined();
  const here = placesHere(places, GWENT, FIXTURE_LAND);
  expect(placesHere(places, GWENT, FIXTURE_LAND)).toBe(here);
  expect(here.points).toEqual([[60, -40]]);
  const own = feature("fixture_innkeeper", "Innkeeper", 60, -40);
  const other = feature("fixture_crossing", "RoadSign", 100, 50);
  const pins = [own, other];
  expect(pinsWithout(pins, here.ids)).toEqual([other]);
  expect(pinsWithout(pins, here.ids)).toBe(pinsWithout(pins, here.ids));
  // The phase-1 spot has no pin of its own here, so one is made from the spot.
  const drawn = sourcePins(here, pins);
  expect(drawn).toBe(sourcePins(here, pins));
  expect(drawn.map(({ id, pinType, position }) => [id, pinType, position.x, position.y])).toEqual([
    [`${INN}/phase/1`, "Innkeeper", 60, -40],
  ]);
  const random = placesHere(chosenPlaces(cardOf("neutral_weather"), SEARCH), GWENT, FIXTURE_LAND);
  expect(sourcePins(random, pins)).toEqual([own]);
});

test("a card's owned mark is a manual observation under gwent:", () => {
  const key = gwentProgressKey(Schema.decodeSync(GwentCardId)("nilf_hero"));
  expect(key).toBe("gwent:nilf_hero");
  const marked = setFound(EMPTY_PROGRESS, key, true);
  expect(found(marked, key)).toBe(true);
  expect(found(setFound(marked, key, false), key)).toBe(false);
});

test("the search index names each card and lists the players whose win may give a random card", () => {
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
  expect(index.cards.map(({ card: id, won }) => [id, won])).toEqual([["nilf_hero", [at(GUARD)]]]);
});

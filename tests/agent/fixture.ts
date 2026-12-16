// The fixture region with places, floor plans, quests and merchants together, for the agent and contrast tests.
import { Schema } from "effect";
import { clear } from "idb-keyval";
import { expect } from "vitest";
import { page } from "vitest/browser";
import {
  ContainersFile,
  FeaturesFile,
  GwentFile,
  HerbsFile,
  LootFile,
  MerchantsFile,
  QuestIndex,
  RegionId,
  SearchFile,
  StringsFile,
} from "../../src/data/schema.ts";
import { searchIndex, type SearchSources } from "../../tools/extract/search-index.ts";
import { layerOf, manifestOf, settled, recordImages, serve } from "../browser.ts";
import { featureJson, FIXTURE_INTERIORS } from "../builders.ts";
import { counted, openApp, saveUrl } from "../open-app.ts";
import { merchantStrings, merchants } from "../merchants/data.ts";
import {
  BESTIARY,
  BESTIARY_STRINGS,
  bestiary,
  bestiaryJson,
  bestiaryStringsJson,
  MONSTERS,
  monsterStringsJson,
  monsters,
  monstersJson,
} from "../monsters/data.ts";
import { Q1, index, strings } from "../quests/data.ts";

export const DOOR = "fixture-land/Entrance/fixture_house_door";
export const CROSSING = "fixture-land/RoadSign/fixture_crossing";

const manifest = manifestOf("fixture-land", [
  { ...layerOf("regional"), resolutions: [1, 0.5] },
  { ...layerOf("outdoor"), resolutions: [1, 0.5] },
]);

export const PLACES = [
  featureJson("fixture_crossing", "RoadSign", 100, 50, { nameStringId: "9000001" }),
  featureJson("fixture_cave_mouth", "Entrance", -108, -100),
  featureJson("fixture_house_door", "Entrance", -100, -152, { z: 21 }),
];

const worldArt = (stem: string) =>
  [1, 2, 3].map((ratio) => `data/ui/${stem}.${String(ratio).repeat(16)}.svg`);

const FIXTURE_LAND = Schema.decodeSync(RegionId)("fixture-land");
const fixtureFeatures = () =>
  Schema.decodeSync(FeaturesFile)({ region: "fixture-land", features: PLACES }).features;
// The search index the extractor would write for these files; `FILES` has the one `serve` makes.
const searchFile = (sources: SearchSources) => Schema.encodeSync(SearchFile)(searchIndex(sources));
const CATALOG_SEARCH = "data/search.2222222222222222.json";

export const FILES: Readonly<Record<string, unknown>> = {
  "/atlas.json": {
    schemaVersion: 1,
    gameBuild: "0.0.0.1",
    regions: [
      {
        id: "fixture-land",
        manifest: "data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json",
        nameStringIds: ["9000000"],
      },
    ],
    locales: [
      {
        tag: "en",
        table: "en",
        strings: "data/strings/en.cccccccccccccccc.json",
        bestiaryStrings: BESTIARY_STRINGS,
      },
    ],
    coverage: "data/coverage.dddddddddddddddd.json",
    legend: "data/legend.eeeeeeeeeeeeeeee.json",
    worldView: "data/world-view.ffffffffffffffff.json",
    bestiary: BESTIARY,
  },
  "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json": {
    ...manifest,
    files: {
      ...manifest.files,
      interiors: "interiors.9999999999999999.json",
      quests: "quests.0123456789abcdef.json",
      merchants: "merchants.fedcba9876543210.json",
      monsters: MONSTERS,
    },
  },
  "/data/regions/fixture-land/features.0000000000000000.json": {
    region: "fixture-land",
    features: PLACES,
  },
  "/data/regions/fixture-land/interiors.9999999999999999.json": {
    region: "fixture-land",
    interiors: FIXTURE_INTERIORS,
  },
  "/data/regions/fixture-land/quests.0123456789abcdef.json": Schema.encodeSync(QuestIndex)(index),
  "/data/regions/fixture-land/merchants.fedcba9876543210.json":
    Schema.encodeSync(MerchantsFile)(merchants),
  [`/data/regions/fixture-land/${MONSTERS}`]: monstersJson,
  [`/${BESTIARY}`]: bestiaryJson,
  [`/${BESTIARY_STRINGS}`]: bestiaryStringsJson,
  "/data/legend.eeeeeeeeeeeeeeee.json": {
    pinTypes: [
      { pinType: "Entrance", nameStringId: "9000200" },
      { pinType: "RoadSign", nameStringId: "9000201" },
    ],
    categories: [
      { id: "general" },
      { id: "exploration" },
      { id: "buffs" },
      { id: "other" },
      { id: "hidden" },
    ],
  },
  "/data/world-view.ffffffffffffffff.json": {
    source: {
      bundle: "startup.bundle",
      depotPath: "gameplay/gui_new/swf/worldmap/panel_worldmap.redswf",
      recordIndex: 0,
      contentHash: "0123456789abcdef",
    },
    view: [-100, -50, 200, 100],
    backdrop: { files: worldArt("world-backdrop"), box: [-400, -300, 800, 600] },
    edge: { files: worldArt("world-edge"), box: [-400, -300, 800, 600] },
    hubs: [
      {
        hub: "fixture_land",
        region: "fixture-land",
        nameStringId: "9000000",
        rest: { files: worldArt("world-fixture_land-rest"), box: [-100, -50, 200, 100] },
        label: { box: [100, -20, 300, 40], align: "left", size: 26 },
      },
    ],
  },
  "/data/strings/en.cccccccccccccccc.json": {
    locale: "en",
    strings: {
      "9000000": "Fixture Land",
      "9000001": "Fixture Crossing",
      "9000200": "Entrance",
      "9000201": "Signpost",
      ...Schema.encodeSync(StringsFile)(strings).strings,
      ...Schema.encodeSync(StringsFile)(merchantStrings).strings,
      ...monsterStringsJson.strings,
    },
  },
};

export const CHEST = "fixture-land/Container/W3AnimatedContainer/fixture_chest";
const BARREL = "fixture-land/W3AnimatedContainer/fixture_barrel";
const LOOT = "data/loot.aaaaaaaaaaaaaaaa.json";
const GWENT = "data/gwent.dddddddddddddddd.json";
export const SMITH = "fixture-land/Blacksmith/fixture_smith";
const FULL = "containers.bbbbbbbbbbbbbbbb.json";
const FLOORS = "container-floors.aaaaaaaaaaaaaaaa.json";
const FEATURED = "containers-featured.bbbbbbbbbbbbbbbb.json";
const HERBS = "herbs.aaaaaaaaaaaaaaaa.json";
const REGION = "/data/regions/fixture-land/";
const MANIFEST = `${REGION}manifest.aaaaaaaaaaaaaaaa.json`;
const STRINGS = "/data/strings/en.cccccccccccccccc.json";
const layer = { bundle: "fixture", depotPath: "fixture.w2l", contentHash: "0000000000000000" };
const placed = { className: "W3AnimatedContainer", source: { layer: 0, chunk: 0 }, template: 0 };
const barrel = {
  ...placed,
  id: BARREL,
  kind: "barrel",
  position: { x: -101, y: -150, z: 21 },
  floor: 0,
};
const chest = {
  ...placed,
  id: "fixture-land/W3AnimatedContainer/fixture_chest",
  kind: "chest",
  position: { x: 30, y: 30, z: 1 },
  badges: ["quest", "relic"],
  flags: ["hidden-at-start"],
  // The errand also leaves a map in it.
  placed: ["placed fixture_chest"],
  notable: [
    { _tag: "GuaranteedTreasure", entries: [{ table: "treasure", item: "fixture_sword" }] },
  ],
};
const containers = {
  region: "fixture-land",
  layers: [layer],
  templates: [
    {
      path: "fixture.w2ent",
      params: [
        {
          alwaysPresent: true,
          tables: [{ table: "treasure" }, { table: "fixture_odds" }, { table: "pool" }],
        },
      ],
    },
  ],
};
const item = (id: string, nameStringId: string, quality?: number) => ({
  id,
  nameStringId,
  category: "misc",
  quest: false,
  ...(quality === undefined ? {} : { quality }),
});
const questItem = (id: string, nameStringId: string) => ({
  ...item(id, nameStringId),
  quest: true,
  questId: Q1,
});
const block = { bundle: "content0.bundle", depotPath: "quests/fixture.w2phase", chunk: 3 };
// The smith also plays Gwent in the errand, and a card the errand gives links it too.
const gwent = {
  files: [
    { bundle: "content0.bundle", depotPath: "gameplay/items/def_gwint.xml", contentHash: "0" },
  ],
  factions: [],
  cards: [
    {
      id: "fixture_lute_card",
      index: 1,
      nameStringId: "9000901",
      faction: "Neutral",
      power: 4,
      types: ["Melee"],
      origins: [],
      sources: [
        { _tag: "Won", player: "smith", deck: "FixtureDeck" },
        { _tag: "Quest", quest: Q1, graph: block },
      ],
      source: 0,
    },
  ],
  decks: [{ id: "FixtureDeck", faction: "Neutral", source: 0 }],
  players: [
    {
      id: "smith",
      nameStringId: "9000902",
      templates: ["fixtures/merchants/fixture_smith.w2ent"],
      games: [
        {
          deck: "FixtureDeck",
          rewards: ["fixture_lute_card"],
          randomReward: false,
          quest: Q1,
          source: block,
        },
      ],
      features: [],
      merchants: [{ feature: "fixture-land/GwentPlayer/fixture_smith", merchant: SMITH }],
    },
  ],
  games: [],
  quests: [{ id: Q1, titleStringId: "9000400" }],
};
const qty = (min: number, max = min) => ({ min, max });
const entry = (item: string, tag: "Guaranteed" | "Unstated" | "Pool", min: number, max = min) => ({
  item,
  quantity: qty(min, max),
  odds: { _tag: tag },
});
const table = (id: string, entries: ReadonlyArray<object>) => ({
  id,
  entries,
  rolls: qty(1),
  source: 0,
});

const herbs = {
  region: "fixture-land",
  kinds: [
    { item: "fixture_moss", nameStringId: "9000701", tables: [], templates: [], count: 1 },
    { item: "fixture_root", nameStringId: "9000700", tables: [], templates: [], count: 1 },
  ],
  points: { x: [-100, -90], y: [-150, -100], z: [21, -3] },
  floors: [{ interior: "house", floor: "house.1" }],
  inside: [[0, 0]],
};
const loot = {
  files: [layer],
  items: [
    item("fixture_sword", "9000702", 4),
    item("fixture_map", "9000703"),
    item("fixture_coin", "9000704"),
    // Another coin of the same name, as the game's many same-named items are.
    item("fixture_coin_old", "9000704"),
    item("fixture_root", "9000700"),
    item("fixture_moss", "9000701"),
    questItem("fixture_letter", "9000705"),
    questItem("fixture_seal", "9000706"),
  ],
  tables: [
    table("treasure", [
      entry("fixture_sword", "Guaranteed", 1),
      entry("fixture_letter", "Guaranteed", 1),
      entry("fixture_seal", "Guaranteed", 1),
    ]),
    table("fixture_odds", [{ ...entry("fixture_map", "Unstated", 1), minLevel: 4 }]),
    table("pool", [entry("fixture_coin", "Pool", 2, 4), entry("fixture_coin_old", "Pool", 1)]),
    table("_store__fixture_trader", [
      entry("fixture_coin", "Guaranteed", 5),
      entry("fixture_coin_old", "Guaranteed", 1),
    ]),
    {
      ...table("placed fixture_chest", [entry("fixture_map", "Guaranteed", 1)]),
      placed: true,
      giver: { _tag: "Quest", quest: Q1 },
    },
    table("_herb__Fixture moss", [entry("fixture_moss", "Guaranteed", 1)]),
    table("_herb__Fixture root", [entry("fixture_root", "Guaranteed", 1)]),
  ],
  quests: [{ id: Q1, titleStringId: "9000400" }],
};

export const LOOT_REQUEST = `/${LOOT}`;
export const FULL_REQUEST = REGION + FULL;
export const FEATURED_REQUEST = REGION + FEATURED;

export const CATALOG_FILES: Readonly<Record<string, unknown>> = {
  ...FILES,
  "/atlas.json": {
    ...(FILES["/atlas.json"] as object),
    loot: LOOT,
    gwent: GWENT,
    search: CATALOG_SEARCH,
  },
  [`/${CATALOG_SEARCH}`]: searchFile({
    regions: [
      {
        id: FIXTURE_LAND,
        features: fixtureFeatures(),
        quests: index,
        merchants,
        featured: Schema.decodeUnknownSync(ContainersFile)({
          ...containers,
          containers: [chest],
          floors: [],
          total: 2,
        }),
        herbs: Schema.decodeUnknownSync(HerbsFile)(herbs),
        monsters,
      },
    ],
    loot: Schema.decodeUnknownSync(LootFile)(loot),
    gwent: Schema.decodeUnknownSync(GwentFile)(gwent),
    bestiary,
  }),
  [`/${GWENT}`]: gwent,
  [MANIFEST]: {
    ...(FILES[MANIFEST] as object),
    files: {
      ...manifest.files,
      interiors: "interiors.9999999999999999.json",
      quests: "quests.0123456789abcdef.json",
      merchants: "merchants.fedcba9876543210.json",
      monsters: MONSTERS,
      containers: FULL,
      containerFloors: FLOORS,
      featuredContainers: FEATURED,
      herbs: HERBS,
    },
    hasHerbs: true,
  },
  [STRINGS]: {
    locale: "en",
    strings: {
      ...(FILES[STRINGS] as { strings: object }).strings,
      "9000700": "Fixture Root",
      "9000701": "Fixture Moss",
      "9000702": "Fixture Sword",
      "9000703": "Fixture Map",
      "9000704": "Fixture Coin",
      "9000705": "Fixture Letter",
      "9000706": "Fixture Seal",
      "9000901": "Fixture Lute Card",
      "9000902": "Fixture Card Player",
    },
  },
  [FEATURED_REQUEST]: { ...containers, containers: [chest], floors: [], total: 2 },
  [FULL_REQUEST]: {
    ...containers,
    containers: [chest, barrel],
    floors: [{ interior: "house", floor: "house.1" }],
  },
  [REGION + FLOORS]: [
    { id: barrel.id, kind: barrel.kind, position: barrel.position, floorId: "house.1" },
  ],
  [REGION + HERBS]: herbs,
  [LOOT_REQUEST]: loot,
};

/** Serves the fixture at 1920 × 1080, the game's screen; call from `beforeEach`. */
export const prepare = async (): Promise<void> => {
  saveUrl();
  localStorage.clear();
  // A save source another test file left behind would decide found places and owned cards.
  await clear();
  // A floor in the URL opens its plan in the dialog while indoor maps are off.
  localStorage.setItem("atlas.interiorsOnMap", "false");
  await page.viewport(1920, 1080);
  serve(FILES);
  recordImages();
};

/** Opens the region at `url` and waits until the pins are counted and the map has settled. */
export const openRegion = async (url: string): Promise<void> => {
  await openApp(url);
  await expect.element(counted()).toBeVisible();
  await settled();
};

export const param = (name: string): string | null =>
  new URLSearchParams(location.search).get(name);

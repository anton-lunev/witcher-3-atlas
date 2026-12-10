import { Schema } from "effect";
import { Merchant, MerchantsFile, StringsFile } from "../../src/data/schema.ts";

const ENCOUNTER = "levels/fixture_land/living_world/fixture_market/encounter.w2l";
const COMMUNITY = "gameplay/community/fixture_merchants.w2comm";
const MARKET = "levels/fixture_land/living_world/fixture_market/actionpoints.w2l";
const CELLAR = "levels/fixture_land/living_world/fixture_market/cellar.w2l";

const merchant = (
  pinType: string,
  name: string,
  fields: Pick<typeof Merchant.Encoded, "location" | "source"> & Partial<typeof Merchant.Encoded>,
): typeof Merchant.Encoded => ({
  id: `fixture-land/${pinType}/${name}`,
  template: `fixtures/merchants/${name}.w2ent`,
  pinType,
  pinTypes: [pinType],
  craftsman: [],
  stock: [],
  funds: "Avg",
  expansion: "base",
  conditions: [],
  availability: "new-game",
  alternatives: [],
  ...fields,
});

// One merchant of each location kind, a craftsman with a level, one indoors and one with an
// alternative story phase, as the extractor writes them for the fixture game.
export const merchants = Schema.decodeSync(MerchantsFile)({
  region: "fixture-land",
  pinTypes: [
    { pinType: "Blacksmith", nameStringId: "9000812" },
    { pinType: "Enchanter", nameStringId: "9000816" },
    { pinType: "Herbalist", nameStringId: "9000814", descriptionStringId: "9000815" },
    { pinType: "Innkeeper", nameStringId: "175619", descriptionStringId: "9000811" },
    { pinType: "Shopkeeper", nameStringId: "9000810", descriptionStringId: "9000811" },
  ],
  merchants: [
    merchant("Blacksmith", "fixture_smith", {
      nameStringId: "9000800",
      craftsman: [
        { type: "Smith", level: "Master" },
        { type: "Armorer", level: "Master" },
        { type: "Enchanter", level: "Journeyman" },
      ],
      stock: ["_store__fixture_trader", "fixture_odds"],
      funds: "Rich",
      location: {
        _tag: "ActionPoint",
        position: { x: 31, y: -50, z: 2 },
        tag: "fixture_smith_ap",
        layer: MARKET,
        schedule: "day",
      },
      conditions: [{ _tag: "EncounterPhase", phase: "market", first: true }],
      availability: "story",
      source: {
        _tag: "Encounter",
        bundle: "startup.bundle",
        depotPath: ENCOUNTER,
        chunk: 1,
        definition: "smith",
      },
    }),
    merchant("Herbalist", "fixture_herbalist", {
      nameStringId: "9000802",
      stock: ["_herb__Fixture moss", "_herb__Fixture root"],
      location: {
        _tag: "ActionPoint",
        position: { x: -100, y: -150, z: 21 },
        tag: "fixture_herbalist_ap",
        layer: MARKET,
        schedule: "day",
      },
      interior: { instanceId: "house", floorId: "house.1" },
      conditions: [{ _tag: "StoryPhase", phase: "fixture_herbalist_default" }],
      availability: "story",
      alternatives: [
        {
          location: {
            _tag: "ActionPoint",
            position: { x: -60, y: -40, z: 0 },
            layer: CELLAR,
            schedule: "day",
          },
          conditions: [{ _tag: "StoryPhase", phase: "fixture_after_fire" }],
          availability: "story",
          source: {
            _tag: "Community",
            bundle: "startup.bundle",
            depotPath: COMMUNITY,
            entry: 0,
            entity: 0,
          },
        },
      ],
      source: {
        _tag: "Community",
        bundle: "startup.bundle",
        depotPath: COMMUNITY,
        entry: 0,
        entity: 0,
      },
    }),
    merchant("Innkeeper", "fixture_innkeeper", {
      nameStringId: "9000803",
      stock: ["fixture_coins"],
      location: { _tag: "Cached", position: { x: 60, y: -40, z: 2 }, phase: "fixture_inn_open" },
      conditions: [{ _tag: "StoryPhase", phase: "fixture_inn_open" }],
      availability: "story",
      source: {
        _tag: "Community",
        bundle: "startup.bundle",
        depotPath: COMMUNITY,
        entry: 1,
        entity: 0,
      },
    }),
    merchant("Shopkeeper", "fixture_lost_trader", {
      location: { _tag: "Unresolved", reason: "tag-not-placed", tag: "fixture_nowhere_ap" },
      conditions: [{ _tag: "StoryPhase", phase: "default" }],
      availability: "story",
      source: {
        _tag: "Community",
        bundle: "startup.bundle",
        depotPath: COMMUNITY,
        entry: 2,
        entity: 0,
      },
    }),
    merchant("Shopkeeper", "fixture_peddler", {
      funds: "Poor",
      stock: ["_store__fixture_trader"],
      conditions: [{ _tag: "Fact", fact: "fixture_peddler_gone", operator: "=", value: 0 }],
      location: { _tag: "EncounterArea", centre: { x: 20, y: -60, z: 2 } },
      source: {
        _tag: "Encounter",
        bundle: "startup.bundle",
        depotPath: ENCOUNTER,
        chunk: 14,
        definition: "peddler",
      },
    }),
  ],
});

export const merchantStrings = Schema.decodeSync(StringsFile)({
  locale: "en",
  strings: {
    "175619": "Innkeeper",
    "9000800": "Fixture Smith",
    "9000802": "Fixture Herbalist",
    "9000803": "Fixture Innkeeper",
    "9000810": "Shopkeeper",
    "9000811": "Buys and sells goods.",
    "9000812": "Blacksmith",
    "9000816": "Runewright",
    "9000814": "Herbalist",
    "9000815": "Sells herbs and potions.",
  },
});

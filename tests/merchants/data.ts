import { Schema } from "effect";
import { Merchant, MerchantsFile, StringsFile } from "../../src/data/schema.ts";

const ENCOUNTER = "levels/fixture_land/living_world/fixture_market/encounter.w2l";
const COMMUNITY = "gameplay/community/fixture_merchants.w2comm";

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
  alternatives: [],
  ...fields,
});

// One merchant of each location kind, a craftsman with a level, one indoors and one with an
// alternative story phase, as the extractor writes them for the fixture game.
export const merchants = Schema.decodeSync(MerchantsFile)({
  region: "fixture-land",
  pinTypes: [
    { pinType: "Blacksmith", nameStringId: "9000712" },
    { pinType: "Herbalist", nameStringId: "9000714", descriptionStringId: "9000715" },
    { pinType: "Innkeeper", nameStringId: "175619", descriptionStringId: "9000711" },
    { pinType: "Shopkeeper", nameStringId: "9000710", descriptionStringId: "9000711" },
  ],
  merchants: [
    merchant("Blacksmith", "fixture_smith", {
      nameStringId: "9000700",
      craftsman: [{ type: "Smith", level: "Master" }],
      stock: ["_store__Fixture_Smith"],
      funds: "Rich",
      location: {
        _tag: "ActionPoint",
        position: { x: 31, y: -50, z: 2 },
        tag: "fixture_smith_ap",
        schedule: "day",
      },
      conditions: [{ _tag: "EncounterPhase", phase: "market", atStart: true }],
      source: {
        _tag: "Encounter",
        bundle: "startup.bundle",
        depotPath: ENCOUNTER,
        chunk: 1,
        definition: "smith",
      },
    }),
    merchant("Herbalist", "fixture_herbalist", {
      nameStringId: "9000702",
      stock: ["_store__Fixture_Herbalist"],
      location: {
        _tag: "ActionPoint",
        position: { x: -100, y: -150, z: 21 },
        tag: "fixture_herbalist_ap",
        schedule: "day",
      },
      interior: { instanceId: "house", floorId: "house.1" },
      conditions: [{ _tag: "StoryPhase", phase: "fixture_herbalist_default", atStart: true }],
      alternatives: [
        {
          location: {
            _tag: "ActionPoint",
            position: { x: -60, y: -40, z: 0 },
            tag: "fixture_herbalist_cellar_ap",
            schedule: "day",
          },
          conditions: [{ _tag: "StoryPhase", phase: "fixture_after_fire", atStart: false }],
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
      nameStringId: "9000703",
      location: { _tag: "Cached", position: { x: 60, y: -40, z: 2 }, phase: "fixture_inn_open" },
      conditions: [{ _tag: "StoryPhase", phase: "fixture_inn_open", atStart: false }],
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
      conditions: [{ _tag: "StoryPhase", phase: "default", atStart: true }],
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
      location: { _tag: "EncounterArea", centre: { x: 20, y: -60, z: 2 } },
      source: {
        _tag: "Encounter",
        bundle: "startup.bundle",
        depotPath: ENCOUNTER,
        chunk: 1,
        definition: "peddler",
      },
    }),
  ],
});

export const merchantStrings = Schema.decodeSync(StringsFile)({
  locale: "en",
  strings: {
    "175619": "Innkeeper",
    "9000700": "Fixture Smith",
    "9000702": "Fixture Herbalist",
    "9000703": "Fixture Innkeeper",
    "9000710": "Shopkeeper",
    "9000711": "Buys and sells goods.",
    "9000712": "Blacksmith",
    "9000714": "Herbalist",
    "9000715": "Sells herbs and potions.",
  },
});

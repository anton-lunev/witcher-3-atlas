import { Schema } from "effect";
import { expect, test } from "vitest";
import { GwentFile, MerchantId, MerchantsFile } from "../../src/data/schema.ts";
import { mapSelection, withoutPairedPlayers } from "../../src/gwent/pairing.ts";
import { DEFAULT_FILTERS } from "../../src/state/preferences.ts";
import { feature } from "../builders.ts";

const PLAYER = feature("fixture_innkeeper", "GwentPlayer", 60, -40, { floorId: "inn.1" });
const MERCHANT = feature("fixture_innkeeper", "Innkeeper", 60, -40, { floorId: "inn.1" });
const SHOPKEEPER = feature("fixture_innkeeper", "Shopkeeper", 60, -40, { floorId: "inn.1" });
const OTHER = feature("fixture_crossing", "RoadSign", 100, 50);
const block = { bundle: "startup.bundle", depotPath: "quests/fixture.w2phase", chunk: 4 };
const GWENT = Schema.decodeSync(GwentFile)({
  files: [
    { bundle: "startup.bundle", depotPath: "gameplay/items/def_gwint.xml", contentHash: "0" },
  ],
  factions: [{ faction: "Nilfgaard", nameStringId: "9000201" }],
  cards: [],
  decks: [{ id: "FixtureDeck", faction: "Nilfgaard", source: 0 }],
  players: [
    {
      id: "fixture_innkeeper",
      templates: ["fixtures/merchants/fixture_innkeeper.w2ent"],
      games: [{ deck: "FixtureDeck", rewards: [], randomReward: true, source: block }],
      features: [PLAYER.id],
      merchants: [
        { feature: PLAYER.id, merchant: MERCHANT.id },
        { feature: PLAYER.id, merchant: SHOPKEEPER.id },
      ],
    },
  ],
  games: [],
});

test("a selected Gwent player whose pin the merchant's stands in for lights the merchant's pin", () => {
  // The player's own pin is off the map while the merchant's layer is on.
  expect(mapSelection(PLAYER.id, [MERCHANT, OTHER], GWENT, DEFAULT_FILTERS)).toBe(MERCHANT.id);
  // On the map, the player's own pin is the one.
  expect(mapSelection(PLAYER.id, [PLAYER, MERCHANT, OTHER], GWENT, DEFAULT_FILTERS)).toBe(
    PLAYER.id,
  );
  expect(mapSelection(OTHER.id, [MERCHANT, OTHER], GWENT, DEFAULT_FILTERS)).toBe(OTHER.id);
  expect(mapSelection(undefined, [MERCHANT], GWENT, DEFAULT_FILTERS)).toBeUndefined();
  // Without the merchant's pin the selection stays as it is.
  expect(mapSelection(PLAYER.id, [OTHER], GWENT, DEFAULT_FILTERS)).toBe(PLAYER.id);
  expect(
    mapSelection(PLAYER.id, [MERCHANT, SHOPKEEPER], GWENT, {
      ...DEFAULT_FILTERS,
      pinTypeOverrides: { Innkeeper: false },
    }),
  ).toBe(SHOPKEEPER.id);
});

test("pairedMerchants on a GwentPlayer feature deduplicates and lights the merchant before gwent.json loads", () => {
  const merchantId = Schema.decodeSync(MerchantId);
  const pairedPlayer = {
    ...PLAYER,
    pairedMerchants: [merchantId(MERCHANT.id), merchantId(SHOPKEEPER.id)],
  };
  const loner = feature("zoltan", "GwentPlayer", 10, 20);
  const merchants = Schema.decodeSync(MerchantsFile)({
    region: "fixture-land",
    pinTypes: [],
    merchants: [
      {
        id: MERCHANT.id,
        template: "fixtures/merchants/fixture_innkeeper.w2ent",
        pinType: "Innkeeper",
        pinTypes: ["Innkeeper"],
        craftsman: [],
        stock: [],
        funds: "Avg",
        expansion: "base",
        location: { _tag: "Cached", position: { x: 60, y: -40, z: 0 }, phase: "default" },
        conditions: [],
        availability: "new-game",
        source: { _tag: "Community", bundle: "b", depotPath: "p", entry: 0, entity: 0 },
        alternatives: [],
      },
    ],
  });
  const pins = [pairedPlayer, loner, OTHER];
  // Without gwent.json, pairedPlayer is still hidden while Innkeeper is visible.
  expect(withoutPairedPlayers(pins, undefined, merchants, DEFAULT_FILTERS)).toEqual([loner, OTHER]);
  // Turning Innkeeper off brings pairedPlayer back immediately.
  const innkeepersOff = { ...DEFAULT_FILTERS, pinTypeOverrides: { Innkeeper: false } };
  expect(withoutPairedPlayers(pins, undefined, merchants, innkeepersOff)).toBe(pins);
  // Selection still lights the merchant pin before gwent.json loads.
  expect(mapSelection(pairedPlayer.id, [MERCHANT, OTHER], undefined, DEFAULT_FILTERS, pins)).toBe(
    MERCHANT.id,
  );
});

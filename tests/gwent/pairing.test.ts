import { Schema } from "effect";
import { expect, test } from "vitest";
import { GwentFile, MerchantId } from "../../src/data/schema.ts";
import { mapSelection, withoutPairedPlayers } from "../../src/gwent/pairing.ts";
import { DEFAULT_FILTERS } from "../../src/state/preferences.ts";
import { feature } from "../builders.ts";
import { merchants } from "../merchants/data.ts";
import { gwent } from "./data.ts";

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

test("the merchant represents its Gwent player even before the card list loads", () => {
  const merchantId = Schema.decodeSync(MerchantId);
  const pairedPlayer = {
    ...PLAYER,
    pairedMerchants: [merchantId(MERCHANT.id), merchantId(SHOPKEEPER.id)],
  };
  const loner = feature("zoltan", "GwentPlayer", 10, 20);
  const pins = [pairedPlayer, loner, OTHER];
  // Without gwent.json, pairedPlayer is still hidden while Innkeeper is visible.
  expect(withoutPairedPlayers(pins, undefined, merchants, DEFAULT_FILTERS)).toEqual([loner, OTHER]);
  // Turning Innkeeper off brings pairedPlayer back immediately.
  const innkeepersOff = { ...DEFAULT_FILTERS, pinTypeOverrides: { Innkeeper: false } };
  expect(withoutPairedPlayers(pins, undefined, merchants, innkeepersOff)).toEqual([
    pairedPlayer,
    loner,
    OTHER,
  ]);
  // Selection still lights the merchant pin before gwent.json loads.
  expect(mapSelection(pairedPlayer.id, [MERCHANT, OTHER], undefined, DEFAULT_FILTERS, pins)).toBe(
    MERCHANT.id,
  );
});

test("a Gwent pin hides while its merchant's layer shows, and shows when that layer is off", () => {
  const pin = feature("fixture_innkeeper", "GwentPlayer", 60, -40);
  const loner = feature("zoltan", "GwentPlayer");
  const pins = [pin, loner];
  expect(withoutPairedPlayers(pins, gwent, merchants, DEFAULT_FILTERS)).toEqual([loner]);
  const innkeepersOff = { ...DEFAULT_FILTERS, pinTypeOverrides: { Innkeeper: false } };
  expect(withoutPairedPlayers(pins, gwent, merchants, innkeepersOff)).toEqual([pin, loner]);
  // Until the files load, every pin shows.
  expect(withoutPairedPlayers(pins, undefined, merchants, DEFAULT_FILTERS)).toEqual([pin, loner]);
});

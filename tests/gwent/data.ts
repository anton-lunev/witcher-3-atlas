import { Schema } from "effect";
import { GwentCard, GwentFile } from "../../src/data/schema.ts";
import { Q1, Q2 } from "../quests/data.ts";

const block = { bundle: "content0.bundle", depotPath: "quests/fixture.w2phase", chunk: 3 };
export const PIN = "fixture-land/GwentPlayer/fixture_innkeeper";
export const MERCHANT = "fixture-land/Innkeeper/fixture_innkeeper";
export const gwent = Schema.decodeSync(GwentFile)({
  files: [
    { bundle: "content0.bundle", depotPath: "gameplay/items/def_gwint.xml", contentHash: "0" },
  ],
  factions: [{ faction: "NorthernRealms", nameStringId: "9000900" }],
  cards: [
    {
      id: "fixture_hero",
      index: 1,
      nameStringId: "9000901",
      faction: "NorthernRealms",
      power: 10,
      types: ["Creature", "Hero", "Melee"],
      picture: {
        small: "data/gwent/fixture_hero-small.0000000000000000.webp",
        large: "data/gwent/fixture_hero.0000000000000000.webp",
      },
      descriptionStringId: "9000903",
      abilityStringId: "9000905",
      abilityTitleStringId: "9000904",
      origins: [],
      sources: [{ _tag: "Won", player: "innkeeper", deck: "FixtureDeck" }],
      source: 0,
    },
    {
      id: "fixture_lute_card",
      index: 2,
      nameStringId: "9000902",
      faction: "NorthernRealms",
      power: 4,
      types: ["Melee"],
      origins: [],
      sources: [{ _tag: "Stock", table: "fixture_coins", merchants: [MERCHANT] }],
      source: 0,
    },
  ],
  decks: [{ id: "FixtureDeck", faction: "NorthernRealms", source: 0 }],
  players: [
    {
      id: "innkeeper",
      templates: ["fixtures/merchants/fixture_innkeeper.w2ent"],
      games: [
        {
          deck: "FixtureDeck",
          rewards: ["fixture_hero"],
          randomReward: true,
          quest: Q1,
          opponentInferred: true,
          source: block,
        },
        { deck: "FixtureDeck", rewards: [], randomReward: false, quest: Q2, source: block },
      ],
      features: [PIN],
      merchants: [{ feature: PIN, merchant: MERCHANT }],
    },
  ],
  games: [],
  labels: { faction: "9000910", strength: "9000911", range: "9000912", close: "9000913" },
  // Q2 has no journal title, so the card says so.
  quests: [{ id: Q1, titleStringId: "9000400" }, { id: Q2 }],
});

export const cardOf = (fields: Partial<typeof GwentCard.Encoded>) =>
  Schema.decodeSync(GwentCard)({
    id: "fixture_card",
    index: 1,
    faction: "Nilfgaard",
    power: 7,
    types: ["Creature", "Melee"],
    origins: [],
    sources: [],
    source: 0,
    ...fields,
  });

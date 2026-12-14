import { Schema } from "effect";
import { expect, test } from "vitest";
import { GwentCard, GwentFile, type GwentCardType } from "../../src/data/schema.ts";
import { openGame } from "../../tools/extract/game.ts";
import {
  abilityKey,
  cardFace,
  groupPlayers,
  parseCardSources,
  readGwentCatalogue,
  readGwentGames,
  withCardItems,
} from "../../tools/extract/gwent.ts";
import { type LootIndex, readLootIndex } from "../../tools/extract/loot.ts";
import {
  GWENT_GUARD_TAG,
  GWENT_PHASE,
  GWENT_QUEST,
  GWENT_SHOP_PHASE,
  GWENT_SHOP_QUEST,
} from "../../tools/fixtures/gwent.ts";
import { INNKEEPER } from "../../tools/fixtures/merchants.ts";
import { extractFixture } from "./fixture-atlas.ts";
import { sourceRow } from "./helpers.ts";

const { gameRoot, data, read } = await extractFixture();
const gwent = read(data.atlas.gwent, GwentFile);

const card = (id: string) => gwent.cards.find((each) => each.id === id);

test("the almanac's table counts each copy of an item by area; the header and empty rows are skipped", () => {
  const origins = parseCardSources(
    "CardName;OriginArea;;\r\na;NML;;\r\na;NML\r\nb;Random\r\n;x\r\nc;\r\n",
  );
  expect([...origins].map(([item, areas]) => [item, [...areas]])).toEqual([
    ["a", [["NML", 2]]],
    ["b", [["Random", 1]]],
  ]);
});

test("cards and decks come from the gwint definition files; a card with an unknown faction is passed over", () => {
  const game = openGame(gameRoot);
  try {
    const catalogue = readGwentCatalogue(game);
    expect([...catalogue.cards.keys()].toSorted()).toEqual([
      "fixture_bolt_card",
      "fixture_hero",
      "fixture_king",
      "fixture_lute_card",
      "fixture_spy",
    ]);
    // An empty or absent `item` gives the gwint_card_ item; a stored one is kept.
    expect(catalogue.cards.get("fixture_hero")).toMatchObject({
      item: "gwint_card_fixture_hero",
      faction: "Nilfgaard",
      power: 10,
      types: ["Creature", "Hero", "Ranged"],
    });
    expect(catalogue.cards.get("fixture_spy")?.item).toBe("gwint_card_fixture_spy");
    expect(catalogue.cards.get("fixture_lute_card")?.item).toBe("Fixture Lute");
    expect(catalogue.cards.get("fixture_king")?.types).toEqual(["Leader"]);
    expect(catalogue.skipped).toEqual([
      {
        kind: "gwent-card",
        reference: "gameplay/items/def_gwint_cards_final.xml#fixture_broken",
        reason: "unknown faction_index F_FIXTURE",
      },
    ]);
    // A deck's `gwint_card_` prefix is dropped.
    expect(catalogue.decks.get("FixtureDeck")).toMatchObject({
      leader: "fixture_king",
      cards: ["fixture_hero", "fixture_spy"],
    });
    expect([...(catalogue.origins.get("Fixture Lute") ?? [])]).toEqual([
      ["NML", 2],
      ["Novigrad", 1],
    ]);
  } finally {
    game.close();
  }
});

test("a game's opponent is the scene's character, its rewards the cards after its win, its quest the graph's", () => {
  const game = openGame(gameRoot);
  try {
    const catalogue = readGwentCatalogue(game);
    const scan = readGwentGames(game, catalogue, new Set([GWENT_QUEST, GWENT_SHOP_QUEST]));
    expect(scan.found).toBe(5);
    expect(scan.skipped).toEqual([
      { bundle: "startup.bundle", depotPath: GWENT_PHASE, chunk: 15, reason: "no deck name" },
    ]);
    expect(scan.games).toEqual([
      {
        deck: "FixtureDeck",
        difficulty: "Hard",
        playerFaction: "Nilfgaard",
        // Neither the player's actor nor a prop is an opponent; the innkeeper's lines beat the guard's.
        opponent: [INNKEEPER],
        inferred: true,
        rewards: ["fixture_hero"],
        randomReward: true,
        quest: GWENT_QUEST,
        source: { bundle: "startup.bundle", depotPath: GWENT_PHASE, chunk: 4 },
      },
      {
        deck: "FixtureDeck",
        difficulty: undefined,
        playerFaction: undefined,
        opponent: [],
        inferred: false,
        rewards: [],
        randomReward: false,
        quest: GWENT_QUEST,
        source: { bundle: "startup.bundle", depotPath: GWENT_PHASE, chunk: 13 },
      },
      // Only the game in the inner phase that names quest 2 belongs to it.
      ...[
        [7, GWENT_SHOP_QUEST],
        [11, undefined],
      ].map(([chunk, quest]) => ({
        deck: "FixtureDeck",
        difficulty: undefined,
        playerFaction: undefined,
        opponent: [],
        inferred: false,
        rewards: [],
        randomReward: false,
        quest,
        source: { bundle: "startup.bundle", depotPath: GWENT_SHOP_PHASE, chunk },
      })),
    ]);
    // A block no win leads to is a quest reward when it gives the card to the player.
    expect(scan.rewards).toEqual([
      {
        cards: ["fixture_spy"],
        quest: GWENT_QUEST,
        source: { bundle: "startup.bundle", depotPath: GWENT_PHASE, chunk: 7 },
      },
    ]);
    expect(scan.carried).toEqual([
      {
        cards: ["fixture_bolt_card"],
        target: GWENT_GUARD_TAG,
        source: { bundle: "startup.bundle", depotPath: GWENT_PHASE, chunk: 16 },
      },
    ]);
    expect(groupPlayers(scan.games).map((player) => [player.id, player.templates])).toEqual([
      ["fixture_innkeeper", [INNKEEPER]],
    ]);
  } finally {
    game.close();
  }
});

test("games whose opponents share a template are one player's; a name two players share gets ~n", () => {
  const draft = (opponent: ReadonlyArray<string>, chunk: number) => ({
    deck: "D",
    difficulty: undefined,
    playerFaction: undefined,
    opponent,
    inferred: false,
    rewards: [],
    randomReward: false,
    quest: undefined,
    source: { bundle: "b", depotPath: "q.w2phase", chunk },
  });
  const players = groupPlayers([
    draft(["a/roche.w2ent"], 3),
    draft(["b/roche.w2ent", "c/vernon.w2ent"], 2),
    draft(["c/vernon.w2ent"], 1),
    draft([], 4),
  ]);
  expect(players.map((player) => [player.id, player.templates, player.games.length])).toEqual([
    ["roche", ["a/roche.w2ent"], 1],
    ["roche~2", ["b/roche.w2ent", "c/vernon.w2ent"], 2],
  ]);
});

test("a card item a loot table names and no item file defines becomes a gwint item", () => {
  const game = openGame(gameRoot);
  try {
    const catalogue = readGwentCatalogue(game);
    const loot = readLootIndex(game);
    const table = {
      name: "fixture_prize",
      file: 0,
      rolls: { min: 1, max: 1 },
      level: { min: 0, max: 0 },
      chance: undefined,
      entries: [
        {
          item: "gwint_card_fixture_hero",
          quantity: { min: 1, max: 1 },
          level: { min: 0, max: 0 },
          chance: undefined,
        },
        {
          item: "gwint_card_nobody",
          quantity: { min: 1, max: 1 },
          level: { min: 0, max: 0 },
          chance: undefined,
        },
      ],
    };
    const index: LootIndex = { ...loot, tables: new Map([...loot.tables, [table.name, table]]) };
    const { index: resolved, added } = withCardItems(index, catalogue);
    expect(added).toEqual(["gwint_card_fixture_hero"]);
    expect(resolved.items.get("gwint_card_fixture_hero")).toEqual({
      name: "gwint_card_fixture_hero",
      category: "gwint",
      nameKey: "gwint_name_fixture_hero",
      quality: undefined,
      quest: false,
    });
    expect(resolved.items.has("gwint_card_nobody")).toBe(false);
    expect(resolved.itemsRead).toBe(index.itemsRead + 1);
  } finally {
    game.close();
  }
});

test("the Gwent file lists each card with where it comes from", () => {
  expect(gwent.files.map((file) => file.depotPath)).toEqual([
    "gameplay/items/def_gwint_battle_king_cards.xml",
    "gameplay/items/def_gwint_cards_final.xml",
    "gameplay/items/def_gwint_decks.xml",
  ]);
  expect(gwent.cards.map((each) => each.id)).toEqual([
    "fixture_bolt_card",
    "fixture_hero",
    "fixture_king",
    "fixture_lute_card",
    "fixture_spy",
  ]);
  expect(card("fixture_lute_card")).toEqual({
    id: "fixture_lute_card",
    index: 0,
    nameStringId: "9000900",
    item: "Fixture Lute",
    faction: "NorthernRealms",
    power: 4,
    types: ["Creature", "Melee"],
    origins: [
      { area: "NML", copies: 2 },
      { area: "Novigrad", copies: 1 },
    ],
    sources: [
      { _tag: "Container", table: "fixture_quality" },
      {
        _tag: "Stock",
        table: "_store__fixture_trader",
        merchants: [
          "fixture-land/Blacksmith/fixture_smith",
          "fixture-land/Shopkeeper/fixture_peddler",
        ],
      },
    ],
    source: 1,
    face: { badge: "Default", row: "Melee" },
  });
  expect(card("fixture_bolt_card")?.sources).toEqual([
    { _tag: "Container", table: "fixture_odds" },
    { _tag: "Stock", table: "fixture_odds", merchants: ["fixture-land/Blacksmith/fixture_smith"] },
  ]);
  // No item file defines the won card's item, so the card names none.
  expect(card("fixture_hero")?.item).toBeUndefined();
  expect(card("fixture_hero")?.sources).toEqual([
    { _tag: "Won", player: "fixture_innkeeper", deck: "FixtureDeck" },
  ]);
  expect(card("fixture_spy")?.sources).toEqual([
    {
      _tag: "Quest",
      quest: GWENT_QUEST,
      graph: { bundle: "startup.bundle", depotPath: GWENT_PHASE, chunk: 7 },
    },
  ]);
  expect(card("fixture_king")?.sources).toEqual([]);
  expect(gwent.decks).toEqual([
    { id: "FixtureDeck", faction: "Nilfgaard", leader: "fixture_king", source: 2 },
  ]);
  expect(gwent.factions.find((each) => each.faction === "Nilfgaard")).toEqual({
    faction: "Nilfgaard",
    nameStringId: "9000905",
  });
});

test("a card carries its art, its quote and the ability the game's card view names", () => {
  expect(card("fixture_hero")).toMatchObject({
    picture: {
      small: expect.stringMatching(/^data\/gwent\/fixture_hero_art-small\.[0-9a-f]{16}\.webp$/),
      large: expect.stringMatching(/^data\/gwent\/fixture_hero_art\.[0-9a-f]{16}\.webp$/),
    },
    descriptionStringId: "9000908",
    abilityStringId: "9000910",
    abilityTitleStringId: "9000909",
  });
  // The spy draws two cards; its picture is not in the texture cache, so it has none.
  expect(card("fixture_spy")).toMatchObject({
    abilityStringId: "9000912",
    abilityTitleStringId: "9000911",
  });
  expect(card("fixture_spy")?.picture).toBeUndefined();
  // The frost and scorch keys have no string in the fixture table, so neither card names one.
  expect(card("fixture_bolt_card")?.abilityStringId).toBeUndefined();
  expect(card("fixture_king")?.abilityStringId).toBeUndefined();
  expect(gwent.labels).toEqual({
    agile: "9000917",
    faction: "9000913",
    hero: "9000909",
    ranged: "9000915",
    strength: "9000914",
    type: "9000916",
  });
});

test("the ability key follows the card view: row, weather, unit effects, agile, hero, leader", () => {
  const key = (
    types: ReadonlyArray<GwentCardType>,
    effects: ReadonlyArray<string> = [],
    index = 1,
  ) => abilityKey({ index, types, effects });
  expect(key(["RowModifier"])).toBe("gwint_card_tooltip_horn");
  expect(key(["RowModifier"], ["EFFECT_MUSHROOM"])).toBe("gwint_card_tooltip_mushroom");
  expect(key(["Weather"], ["EFFECT_MELEE"])).toBe("gwint_card_tooltip_frost");
  expect(key(["Weather"], ["EFFECT_RANGED", "EFFECT_SIEGE"])).toBe("gwint_card_tooltip_skel_rain");
  expect(key(["Weather"])).toBeUndefined();
  expect(key(["Creature", "Melee"], ["EFFECT_SUMMON_CLONES"], 502)).toBe(
    "gwint_card_tooltip_summon_sm",
  );
  expect(key(["Creature", "Melee"], ["EFFECT_SUMMON_CLONES"])).toBe(
    "gwint_card_tooltip_summon_clones",
  );
  expect(key(["Creature", "Siege"], ["EFFECT_DRAW_X2"])).toBe("gwint_card_tooltip_spy");
  expect(key(["Creature", "Melee", "Ranged"])).toBe("gwint_card_tooltip_agile");
  expect(key(["Creature", "Hero", "Ranged"])).toBe("gwint_card_tooltip_hero");
  expect(key(["Creature", "Melee"])).toBeUndefined();
  expect(key(["Leader"], ["CP_CLEAR_WEATHER"])).toBe("gwint_card_tooltip_ldr_clear_weather");
  expect(key(["Leader"])).toBeUndefined();
});

test("old Gwent files still decode, but unknown face frames do not", () => {
  const { face, ...unit } = Schema.encodeSync(GwentCard)(card("fixture_hero")!);
  const decode = Schema.decodeUnknownSync(GwentFile);
  const file = Schema.encodeSync(GwentFile)(gwent);
  expect(decode({ ...file, cards: [unit] }).cards[0]?.face).toBeUndefined();
  for (const field of ["badge", "row", "ability"]) {
    expect(() =>
      decode({ ...file, cards: [{ ...unit, face: { ...face, [field]: "unknown" } }] }),
    ).toThrow();
  }
});

test("each card's face names the deck builder's badge, row icon and ability icon", () => {
  expect(gwent.cards.map((each) => [each.id, each.face])).toEqual([
    ["fixture_bolt_card", { badge: "frost" }],
    ["fixture_hero", { badge: "Hero", row: "Ranged" }],
    ["fixture_king", {}],
    ["fixture_lute_card", { badge: "Default", row: "Melee" }],
    ["fixture_spy", { badge: "Default", row: "Siege", ability: "spy" }],
  ]);
});

test("the face follows the deck builder: special and weather badges, a leader's none, agile, the first effect", () => {
  const face = (
    types: ReadonlyArray<GwentCardType>,
    effects: ReadonlyArray<string> = [],
    index = 1,
  ) => cardFace({ index, types, effects });
  expect(face(["RowModifier"])).toEqual({ badge: "horn" });
  expect(face(["RowModifier"], ["EFFECT_MUSHROOM"])).toEqual({ badge: "mushroom" });
  expect(face(["Weather"], ["EFFECT_CLEAR_SKY"])).toEqual({ badge: "clearsky" });
  expect(face(["Weather"], ["EFFECT_RANGED", "EFFECT_SIEGE"])).toEqual({ badge: "storm" });
  expect(face(["Weather"], ["EFFECT_RANGED"])).toEqual({ badge: "fog" });
  expect(face(["Weather"], ["EFFECT_SIEGE"])).toEqual({ badge: "rain" });
  // A frame the power indicator lacks falls back to its default.
  expect(face(["Weather"])).toEqual({ badge: "Default" });
  expect(face(["Spell"], ["EFFECT_UNSUMMON_DUMMY"])).toEqual({ badge: "dummy" });
  expect(face(["GlobalEffect"], ["EFFECT_SCORCH"])).toEqual({ badge: "scorch" });
  expect(face(["Creature", "Melee", "Ranged"])).toEqual({
    badge: "Default",
    row: "RangedMelee",
    ability: "agile",
  });
  // The first effect in getEffectString's order wins over agile.
  expect(face(["Creature", "Melee", "Ranged"], ["EFFECT_IMPROVE_NEIGHBOURS"])).toEqual({
    badge: "Default",
    row: "RangedMelee",
    ability: "impNeighbours",
  });
  expect(face(["Creature", "Hero", "Siege"], ["EFFECT_NURSE"])).toEqual({
    badge: "Hero",
    row: "Siege",
    ability: "nurse",
  });
  expect(face(["Creature", "Melee"], ["EFFECT_HORN", "EFFECT_SUMMON_CLONES"])).toEqual({
    badge: "Default",
    row: "Melee",
    ability: "summonClones",
  });
  expect(face(["Creature", "Siege"], ["CP_SIEGE_SCORCH"])).toEqual({
    badge: "Default",
    row: "Siege",
    ability: "spe_scorch",
  });
  expect(face(["Leader"], ["CP_CLEAR_WEATHER"], 1001)).toEqual({});
});

test("the player stands where the merchants resolver places its template, as a feature of the region", () => {
  expect(gwent.players).toEqual([
    {
      id: "fixture_innkeeper",
      nameStringId: "9000803",
      templates: [INNKEEPER],
      games: [
        {
          deck: "FixtureDeck",
          difficulty: "Hard",
          playerFaction: "Nilfgaard",
          rewards: ["fixture_hero"],
          randomReward: true,
          quest: GWENT_QUEST,
          opponentInferred: true,
          source: { bundle: "startup.bundle", depotPath: GWENT_PHASE, chunk: 4 },
        },
      ],
      features: ["fixture-land/GwentPlayer/fixture_innkeeper"],
      // The innkeeper's merchant pin stands at the same point.
      merchants: [
        {
          feature: "fixture-land/GwentPlayer/fixture_innkeeper",
          merchant: "fixture-land/Innkeeper/fixture_innkeeper",
        },
      ],
    },
  ]);
  expect(gwent.games.map((game) => [game.deck, game.quest])).toEqual([
    ["FixtureDeck", GWENT_QUEST],
    ["FixtureDeck", GWENT_SHOP_QUEST],
    ["FixtureDeck", undefined],
  ]);
  // Every quest a game or source names keeps its journal title.
  expect(gwent.quests).toEqual([
    { id: GWENT_QUEST, titleStringId: expect.any(String) },
    { id: GWENT_SHOP_QUEST, titleStringId: expect.any(String) },
  ]);
  const pin = data.features.features.find((feature) => feature.pinType === "GwentPlayer");
  // The innkeeper's community phase with the most neutral name, at its cached position.
  expect(pin).toMatchObject({
    id: "fixture-land/GwentPlayer/fixture_innkeeper",
    sourceTag: "fixture_innkeeper",
    kind: "gwent-player",
    nameStringId: "9000803",
    position: { x: 60, y: -40, z: 2 },
    expansion: "base",
    source: { depotPath: "gameplay/community/fixture_merchants.w2comm", recordIndex: 1 },
  });
});

test("the coverage report counts cards, sources, games and players", () => {
  const { coverage } = data;
  expect(sourceRow(coverage, "gwent-cards", undefined)).toEqual({
    family: "gwent-cards",
    found: 6,
    emitted: 5,
    skipped: [{ reason: "not a usable definition", count: 1 }],
  });
  expect(sourceRow(coverage, "gwent-card-sources", undefined)).toMatchObject({
    found: 5,
    emitted: 4,
  });
  expect(
    ["won", "stock", "container", "quest"].map(
      (tag) => sourceRow(coverage, `gwent-cards-${tag}`, undefined)?.emitted,
    ),
  ).toEqual([1, 2, 2, 1]);
  expect(sourceRow(coverage, "gwent-games", undefined)).toEqual({
    family: "gwent-games",
    found: 5,
    emitted: 4,
    skipped: [{ reason: "no deck name", count: 1 }],
  });
  expect(sourceRow(coverage, "gwent-players", "fixture-land")).toEqual({
    family: "gwent-players",
    region: "fixture-land",
    found: 1,
    emitted: 1,
    skipped: [],
  });
  expect(coverage.unresolved.filter((row) => row.kind.startsWith("gwent"))).toEqual([
    {
      kind: "gwent-art",
      reference: "fixture_spy",
      reason: "gameplay/gui_new/icons/gwint/fixture_missing_art.png is not in the texture cache",
    },
    {
      kind: "gwent-card",
      reference: "gameplay/items/def_gwint_cards_final.xml#fixture_broken",
      reason: "unknown faction_index F_FIXTURE",
    },
    { kind: "gwent-deck", reference: "FixtureCopper", reason: "no card of the deck is defined" },
    {
      kind: "gwent-game",
      reference: `${GWENT_PHASE}#13`,
      reason: "no scene before the game names a character",
    },
    { kind: "gwent-game", reference: `${GWENT_PHASE}#15`, reason: "no deck name" },
    ...[11, 7].map((chunk) => ({
      kind: "gwent-game",
      reference: `${GWENT_SHOP_PHASE}#${chunk}`,
      reason: "no scene before the game names a character",
    })),
    {
      kind: "gwent-reward",
      reference: `${GWENT_PHASE}#16`,
      reason: `the quest gives fixture_bolt_card to ${GWENT_GUARD_TAG}, not the player`,
    },
  ]);
  expect(sourceRow(coverage, "gwent-opponents-inferred", undefined)).toMatchObject({
    found: 1,
    emitted: 1,
  });
  expect(sourceRow(coverage, "gwent-quest-rewards", undefined)).toEqual({
    family: "gwent-quest-rewards",
    found: 2,
    emitted: 1,
    skipped: [{ reason: "given to a character or container", count: 1 }],
  });
});

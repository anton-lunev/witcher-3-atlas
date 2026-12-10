import { TEXTURE_FORMAT_DXT5 } from "../extract/textures.ts";
import type { FixturePart } from "./build.ts";
import { drawRects } from "./draw.ts";
import { INNKEEPER } from "./merchants.ts";
import { param, scriptBlock } from "./quests.ts";
import {
  type FixtureChunk,
  type FixtureProperty,
  type FixtureValue,
  prop,
  writeResource,
} from "./write-resource.ts";

const BUNDLE = "startup.bundle";
export const GWENT_SCENE = "fixtures/scenes/fixture_gwent.w2scene";
export const GWENT_PHASE = "fixtures/quests/fixture_gwent.w2phase";
export const GWENT_SHOP_PHASE = "fixtures/quests/fixture_gwent_shops.w2phase";
const PLAYER = "characters/templates/witcher/player.w2ent";
const GUARD = "fixtures/characters/fixture_guard.w2ent";
const LUTE_PROP = "items/fixture_lute_prop.w2ent";
export const GWENT_GUARD_TAG = "fixture_guard";
// Quests 1 and 2 of tools/fixtures/quests.ts.
export const GWENT_QUEST = "A0000000-00000000-00000000-00000001";
export const GWENT_SHOP_QUEST = "A0000000-00000000-00000000-00000002";

/** An XML file as the game stores it: a byte order mark, CRLF line ends. */
const xml = (lines: ReadonlyArray<string>): Uint8Array =>
  new TextEncoder().encode(`﻿${lines.join("\r\n")}\r\n`);

const card = (
  index: number,
  name: string,
  attributes: string,
  flags: ReadonlyArray<string>,
  effects: ReadonlyArray<string> = ["EFFECT_NONE"],
): ReadonlyArray<string> => [
  `\t\t<card index="${index}" title="gwint_name_${name}" name="${name}" ${attributes}>`,
  "\t\t\t<type_flags>",
  ...flags.map((flag) => `\t\t\t\t<flag name="${flag}" />`),
  "\t\t\t</type_flags>",
  "\t\t\t<effect_flags>",
  ...effects.map((flag) => `\t\t\t\t<flag name="${flag}" />`),
  "\t\t\t</effect_flags>",
  "\t\t</card>",
];

/** The face art of Fixture Hero, drawn for the fixtures at the game's card size, 308 × 444. */
export const HERO_PICTURE = {
  path: "gameplay/gui_new/icons/gwint/fixture_hero_art.png",
  width: 308,
  height: 444,
  format: TEXTURE_FORMAT_DXT5,
  rgba: drawRects(
    308,
    444,
    [0, 0, 255, 255],
    [
      { rect: [100, 60, 108, 108], colour: [255, 255, 0, 255] },
      { rect: [60, 200, 188, 200], colour: [255, 0, 0, 255] },
    ],
  ),
};

// A card per source: a merchant's stock (Fixture Lute), a container and a stock table (Fixture
// Bolt), a win (fixture_hero) and a quest reward (fixture_spy); one card the reader passes over.
const CARDS_XML = xml([
  '<?xml version="1.0" encoding="UTF-8"?>',
  "<redxml><definitions><gwint_card_definitions_final>",
  "\t\t<!-- Fixture cards -->",
  ...card(
    0,
    "fixture_lute_card",
    'item="Fixture Lute" power="4" faction_index="F_NORTHERN_KINGDOM"',
    ["TYPE_CREATURE", "TYPE_MELEE"],
  ),
  ...card(
    1,
    "fixture_bolt_card",
    'item="Fixture Bolt" power="0" faction_index="F_NEUTRAL"',
    ["TYPE_WEATHER", "TYPE_SPELL"],
    ["EFFECT_MELEE"],
  ),
  ...card(
    2,
    "fixture_hero",
    'power="10" faction_index="F_NILFGAARD" picture="Fixture_Hero_Art" description="gwint_desc_fixture_hero"',
    ["TYPE_CREATURE", "TYPE_HERO", "TYPE_RANGED"],
  ),
  ...card(
    3,
    "fixture_spy",
    'item="" power="7" faction_index="F_SCOIATAEL" picture="fixture_missing_art"',
    ["TYPE_CREATURE", "TYPE_SPY", "TYPE_SIEGE"],
    ["EFFECT_DRAW_X2"],
  ),
  ...card(4, "fixture_broken", 'power="1" faction_index="F_FIXTURE"', ["TYPE_CREATURE"]),
  "</gwint_card_definitions_final></definitions></redxml>",
]);

const LEADERS_XML = xml([
  '<?xml version="1.0" encoding="UTF-8"?>',
  "<redxml><definitions><gwint_battle_king_card_definitions>",
  ...card(
    1001,
    "fixture_king",
    'item="" power="0" faction_index="F_NILFGAARD"',
    ["TYPE_KING"],
    ["CP_MELEE_SCORCH"],
  ),
  "</gwint_battle_king_card_definitions></definitions></redxml>",
]);

// The games deal FixtureDeck; FixtureCopper names no defined card, so it has no faction and is not shipped.
const DECKS_XML = xml([
  '<?xml version="1.0" encoding="UTF-8"?>',
  "<redxml><definitions><gwint_decks>",
  '\t<deck_collection name="FixtureDeck">',
  '\t\t<deck difficulty="1" leaderCard="fixture_king" specialCard="">',
  '\t\t\t<card name="fixture_hero" />',
  '\t\t\t<card name="gwint_card_fixture_spy" />',
  "\t\t</deck>",
  "\t</deck_collection>",
  '\t<deck_collection name="FixtureCopper">',
  '\t\t<deck difficulty="1" leaderCard="" specialCard="">',
  '\t\t\t<card name="fixture_nothing" />',
  "\t\t</deck>",
  "\t</deck_collection>",
  "</gwint_decks></definitions></redxml>",
]);

const CARD_SOURCES_CSV = new TextEncoder().encode(
  [
    "CardName;OriginArea;;;",
    "Fixture Lute;NML;;;",
    "Fixture Lute;Novigrad;;;",
    "Fixture Lute;NML;;;",
    "gwint_card_fixture_hero;Random;;;",
    "",
  ].join("\r\n"),
);

const struct = (properties: ReadonlyArray<FixtureProperty>): FixtureValue => ({
  struct: properties,
});

/** A block's `cachedConnections`: each output socket and the blocks it leads to. */
const connections = (sockets: ReadonlyArray<readonly [string, ReadonlyArray<number>]>) =>
  prop(
    "cachedConnections",
    "array:2,0,SCachedConnections",
    sockets.map(([socket, blocks]) =>
      struct([
        prop("socketId", "CName", socket),
        prop(
          "blocks",
          "array:2,0,SBlockDesc",
          blocks.map((chunk) =>
            struct([
              prop("ock", "handle:CQuestGraphBlock", { chunk }),
              prop("putName", "CName", "In"),
            ]),
          ),
        ),
      ]),
    ),
  );

const withConnections = (
  block: FixtureChunk,
  sockets: ReadonlyArray<readonly [string, ReadonlyArray<number>]>,
): FixtureChunk => ({ ...block, properties: [...block.properties, connections(sockets)] });

const actor = (voicetag: string, template: number): FixtureChunk => ({
  className: "CStorySceneActor",
  parent: 0,
  properties: [
    prop("id", "CName", voicetag),
    prop("entityTemplate", "soft:CEntityTemplate", { import: template }),
  ],
});

const line = (voicetag: string): FixtureChunk => ({
  className: "CStorySceneLine",
  parent: 0,
  properties: [prop("voicetag", "CName", voicetag)],
});

/**
 * The scene before the game: the player, a lute prop, the fixture innkeeper and a guard. Only the
 * innkeeper and the guard can deal the game; the innkeeper's two lines beat the guard's one.
 */
const scene = writeResource({
  imports: [
    { path: PLAYER, className: "CEntityTemplate", flags: 0 },
    { path: INNKEEPER, className: "CEntityTemplate", flags: 0 },
    { path: GUARD, className: "CEntityTemplate", flags: 0 },
    { path: LUTE_PROP, className: "CEntityTemplate", flags: 0 },
  ],
  chunks: [
    { className: "CStoryScene", properties: [] },
    actor("GERALT", 0),
    actor("FIXTURE INNKEEPER", 1),
    actor("FIXTURE GUARD", 2),
    actor("A LUTE", 3),
    ...["GERALT", "GERALT", "GERALT", "A LUTE", "A LUTE", "A LUTE"].map(line),
    ...["FIXTURE INNKEEPER", "FIXTURE GUARD", "FIXTURE INNKEEPER"].map(line),
  ],
});

/**
 * A phase of quest 1: the scene, then a game whose win gives fixture_hero and a random card from
 * the merchant's list; a block no game leads to gives fixture_spy, and one gives the guard
 * fixture_bolt_card. A game in a phase with no scene is kept without an opponent; a game without
 * a deck name is passed over.
 */
const phase = writeResource({
  imports: [{ path: GWENT_SCENE, className: "CStoryScene", flags: 0 }],
  chunks: [
    /* 0 */ {
      className: "CQuestPhase",
      properties: [prop("graph", "ptr:CQuestGraph", { chunk: 1 })],
    },
    /* 1 */ { className: "CQuestGraph", parent: 0, properties: [] },
    /* 2 */ withConnections(
      {
        className: "CQuestSceneBlock",
        parent: 1,
        properties: [prop("scene", "soft:CStoryScene", { import: 0 })],
      },
      [["Out", [3]]],
    ),
    /* 3 */ withConnections({ className: "CQuestGraphMinigameBlock", parent: 1, properties: [] }, [
      ["Success", [5]],
    ]),
    /* 4 */ {
      className: "CGwintMinigame",
      parent: 3,
      properties: [
        prop("deckName", "CName", "FixtureDeck"),
        prop("difficulty", "EGwintDifficultyMode", "EGDM_Hard"),
        prop("forceFaction", "eGwintFaction", "GwintFaction_Nilfgaard"),
      ],
    },
    /* 5 */ withConnections(
      scriptBlock(1, "AddItemQuestExt", [
        param("targetTag", "CName", "PLAYER"),
        param("items", "array:2,0,SItemExt", [
          struct([
            prop(
              "itemName",
              "SItemNameProperty",
              struct([prop("itemName", "CName", "gwint_card_fixture_hero")]),
            ),
          ]),
        ]),
      ]),
      [["Out", [6]]],
    ),
    /* 6 */ scriptBlock(1, "GiveMerchantRandomGwintCardToPlayerQuest", [
      param("merchantTag", "CName", "fixture_innkeeper"),
    ]),
    /* 7 */ scriptBlock(1, "AddItemQuest", [
      param("targetTag", "CName", "PLAYER"),
      param("itemName", "CName", "gwint_card_fixture_spy"),
    ]),
    /* 8 */ {
      className: "CJournalQuestBlock",
      parent: 1,
      properties: [prop("questEntry", "ptr:CJournalPath", { chunk: 10 })],
    },
    /* 9 */ { className: "CQuestPhaseBlock", parent: 1, properties: [] },
    /* 10 */ {
      className: "CJournalPath",
      parent: 8,
      properties: [prop("guid", "CGUID", GWENT_QUEST)],
    },
    /* 11 */ { className: "CQuestGraph", parent: 9, properties: [] },
    /* 12 */ { className: "CQuestGraphMinigameBlock", parent: 11, properties: [] },
    /* 13 */ {
      className: "CGwintMinigame",
      parent: 12,
      properties: [prop("deckName", "CName", "FixtureDeck")],
    },
    /* 14 */ { className: "CQuestGraphMinigameBlock", parent: 1, properties: [] },
    /* 15 */ { className: "CGwintMinigame", parent: 14, properties: [] },
    /* 16 */ scriptBlock(1, "AddItemQuest", [
      param("targetTag", "CName", GWENT_GUARD_TAG),
      param("itemName", "CName", "Fixture Bolt"),
    ]),
  ],
});

// A game block in graph `graph`, stored at chunk `at`, and its game.
const looseGame = (graph: number, at: number): ReadonlyArray<FixtureChunk> => [
  { className: "CQuestGraphMinigameBlock", parent: graph, properties: [] },
  {
    className: "CGwintMinigame",
    parent: at,
    properties: [prop("deckName", "CName", "FixtureDeck")],
  },
];

/**
 * A shops phase, as nml_shops_and_craftsmen: one inner phase names quest 2 and holds a game; the
 * other inner phase's game shares only the outer graph, so quest 2 does not reach it.
 */
const shopPhase = writeResource({
  imports: [],
  chunks: [
    /* 0 */ {
      className: "CQuestPhase",
      properties: [prop("graph", "ptr:CQuestGraph", { chunk: 1 })],
    },
    /* 1 */ { className: "CQuestGraph", parent: 0, properties: [] },
    /* 2 */ { className: "CQuestPhaseBlock", parent: 1, properties: [] },
    /* 3 */ { className: "CQuestGraph", parent: 2, properties: [] },
    /* 4 */ {
      className: "CJournalQuestBlock",
      parent: 3,
      properties: [prop("questEntry", "ptr:CJournalPath", { chunk: 5 })],
    },
    /* 5 */ {
      className: "CJournalPath",
      parent: 4,
      properties: [prop("guid", "CGUID", GWENT_SHOP_QUEST)],
    },
    /* 6, 7 */ ...looseGame(3, 6),
    /* 8 */ { className: "CQuestPhaseBlock", parent: 1, properties: [] },
    /* 9 */ { className: "CQuestGraph", parent: 8, properties: [] },
    /* 10, 11 */ ...looseGame(9, 10),
  ],
});

const resource = (path: string, bytes: Uint8Array) => ({
  bundle: BUNDLE,
  path,
  compression: 1 as const,
  bytes,
});

// Stand-ins for docs/data-sources.md, Gwent: cards with every source, a leader, a deck, the
// almanac's table, and the fixture innkeeper as the player the scene before a game names.
export const gwentPart: FixturePart = {
  resources: [
    resource("gameplay/items/def_gwint_cards_final.xml", CARDS_XML),
    resource("gameplay/items/def_gwint_battle_king_cards.xml", LEADERS_XML),
    resource("gameplay/items/def_gwint_decks.xml", DECKS_XML),
    resource("gameplay/globals/card_sources.csv", CARD_SOURCES_CSV),
    resource(GWENT_SCENE, scene),
    resource(GWENT_PHASE, phase),
    resource(GWENT_SHOP_PHASE, shopPhase),
  ],
  textures: [HERO_PICTURE],
  strings: [
    { id: 9000908, text: '"A fixture of every table."', key: "gwint_desc_fixture_hero" },
    { id: 9000909, text: "Hero", key: "gwint_card_tooltip_hero_title" },
    {
      id: 9000910,
      text: "No special card or ability touches this one.",
      key: "gwint_card_tooltip_hero",
    },
    { id: 9000911, text: "Spy", key: "gwint_card_tooltip_spy_title" },
    {
      id: 9000912,
      text: "Goes to the rival's side of the table; you draw two more.",
      key: "gwint_card_tooltip_spy",
    },
    { id: 9000913, text: "Faction", key: "gwint_tooltip_faction_header" },
    { id: 9000914, text: "Fixture Card Strength", key: "gwint_tut_unitcardstrength_title" },
    { id: 9000915, text: "Long Range<br>", key: "gwint_tutorial_unit_range_long" },
    { id: 9000916, text: "Card type", key: "gwint_tooltip_card_type" },
    { id: 9000900, text: "Fixture Lute Card", key: "gwint_name_fixture_lute_card" },
    { id: 9000901, text: "Fixture Bolt Card", key: "gwint_name_fixture_bolt_card" },
    { id: 9000902, text: "Fixture Hero", key: "gwint_name_fixture_hero" },
    { id: 9000903, text: "Fixture Spy", key: "gwint_name_fixture_spy" },
    { id: 9000904, text: "Fixture King", key: "gwint_name_fixture_king" },
    { id: 9000905, text: "Nilfgaardian Empire", key: "gwint_faction_name_nilfgaard" },
    { id: 9000906, text: "Northern Realms", key: "gwint_faction_name_northern_kingdom" },
    { id: 9000907, text: "Gwent", key: "panel_title_gwint" },
  ],
};

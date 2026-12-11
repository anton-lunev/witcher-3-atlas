import type { FixturePart } from "./build.ts";
import { lootTemplate } from "./loot.ts";
import { writeLayer } from "./write-layer.ts";
import { type FixtureProperty, optionalProp, prop, writeResource } from "./write-resource.ts";

const BUNDLE = "startup.bundle";
const TEMPLATE_CLASS = "CEntityTemplate";

/** A container whose template's own inventory holds a letter and a diagram (Fixed inventories). */
export const LETTER_BOX = "fixtures/containers/fixture_letter_box.w2ent";
/**
 * Three templates of one bandit: the first carries a lootable cudgel, an unlootable halberd and a
 * badge, the other two the badge alone, so only the badge is a sure drop.
 */
export const FIXTURE_BANDIT = "fixtures/characters/fixture_bandit.w2ent";
const BANDIT_TWO = "fixtures/characters/fixture_bandit_2.w2ent";
const BANDIT_THREE = "fixtures/characters/fixture_bandit_3.w2ent";
/** A horse with unlootable blinders: tack, so no evidence the blinders are never given. */
const FIXTURE_HORSE = "fixtures/characters/fixture_horse.w2ent";
/**
 * Two hound templates name `_monster__Fixture_hound` once each, a tie: the creatures' folder's
 * "Fixture Warg" wins over the lower ID's "Fixture Mongrel", and neither is the readable form.
 */
const HOUND = "characters/npc_entities/monsters/fixture_hound.w2ent";
const QUEST_HOUND = "fixtures/characters/fixture_hound_quest.w2ent";
export const WARG_NAME = 9000772;
const MONGREL_NAME = 9000770;
/** A werewolf whose loot parameter names `_monster__Werewolf`, voting its `displayName`. */
export const FIXTURE_WEREWOLF = "characters/npc_entities/monsters/fixture_werewolf.w2ent";
export const BANDIT_NAME = 9000760;
const WEREWOLF_NAME = 9000751;

export interface FixtureInventoryEntry {
  readonly item: string;
  readonly lootable?: boolean;
  readonly probability?: number;
}

/**
 * A template whose `templateParams` hold one `CInventoryDefinition`, as the game's do: chunk 0 the
 * `CEntityTemplate`, chunk 1 its entity object, chunk 2 the definition, then each entry followed
 * by its uniform initializer.
 */
export function inventoryTemplate(
  entityClass: string,
  entries: ReadonlyArray<FixtureInventoryEntry>,
  displayName?: number,
  components: ReadonlyArray<string> = [],
  includes: ReadonlyArray<string> = [],
  refers: ReadonlyArray<string> = [],
): Uint8Array {
  const entryAt = (index: number) => 3 + index * 2;
  return writeResource({
    imports: [...includes, ...refers].map((path) => ({
      path,
      className: TEMPLATE_CLASS,
      flags: 0,
    })),
    chunks: [
      {
        className: TEMPLATE_CLASS,
        properties: [
          ...(includes.length === 0
            ? []
            : [
                prop(
                  "includes",
                  "array:2,0,handle:CEntityTemplate",
                  includes.map((_, at) => ({ import: at })),
                ),
              ]),
          prop("entityObject", "handle:CEntity", { chunk: 1 }),
          prop("templateParams", "array:2,0,handle:CEntityTemplateParam", [{ chunk: 2 }]),
        ],
      },
      {
        className: entityClass,
        parent: 0,
        properties: optionalProp(
          "displayName",
          "LocalizedString",
          displayName === undefined ? undefined : { stringId: displayName },
        ),
      },
      {
        className: "CInventoryDefinition",
        parent: 0,
        properties: [
          prop(
            "entries",
            "array:2,0,handle:CInventoryDefinitionEntry",
            entries.map((_, index) => ({ chunk: entryAt(index) })),
          ),
        ],
      },
      ...entries.flatMap((entry, index) => [
        {
          className: "CInventoryDefinitionEntry",
          parent: 2,
          properties: [
            prop("category", "CName", "misc"),
            prop("initializer", "handle:IInventoryInitializer", { chunk: entryAt(index) + 1 }),
            ...optionalProp("isLootable", "Bool", entry.lootable),
            ...optionalProp("probability", "Uint32", entry.probability),
          ] satisfies ReadonlyArray<FixtureProperty>,
        },
        {
          className: "CInventoryInitializerUniform",
          parent: entryAt(index),
          properties: [prop("itemName", "CName", entry.item)],
        },
      ]),
      ...components.map((className) => ({ className, parent: 1, properties: [] })),
    ],
  });
}

/** The player's template with one starting diagram and one starting formula. */
const playerTemplate = writeResource({
  imports: [],
  chunks: [
    {
      className: TEMPLATE_CLASS,
      properties: [prop("entityObject", "handle:CEntity", { chunk: 1 })],
    },
    {
      className: "W3PlayerWitcher",
      parent: 0,
      properties: [
        prop("craftingSchematics", "array:2,0,CName", ["Fixture Thread schematic"]),
        prop("alchemyRecipes", "array:2,0,CName", []),
      ],
    },
  ],
});

const xml = (lines: ReadonlyArray<string>): Uint8Array =>
  new TextEncoder().encode(`﻿${lines.join("\r\n")}\r\n`);

const ITEMS_XML = xml([
  '<?xml version="1.0" encoding="UTF-8"?>',
  "<redxml><definitions><items>",
  '\t<item name="Fixture Letter" category="book" localisation_key_name="item_name_fixture_letter" />',
  '\t<item name="Fixture Cudgel" category="steelsword" localisation_key_name="item_name_fixture_cudgel" />',
  '\t<item name="Fixture Halberd" category="halberd2h" localisation_key_name="item_name_fixture_halberd" />',
  '\t<item name="Fixture Thread schematic" category="crafting_schematic" localisation_key_name="item_name_fixture_thread_schematic" />',
  '\t<item name="Fixture Ingot schematic" category="crafting_schematic" localisation_key_name="item_name_fixture_ingot_schematic" />',
  '\t<item name="NGP Fixture Sword schematic" category="crafting_schematic" localisation_key_name="item_name_ngp_fixture_sword_schematic" />',
  '\t<item name="Fixture Saddle" category="horse_saddle" localisation_key_name="item_name_fixture_saddle" />',
  '\t<item name="Fixture Lotus" category="alchemy_ingredient" localisation_key_name="item_name_fixture_lotus" />',
  '\t<item name="Fixture Pelt" category="crafting_ingredient" localisation_key_name="item_name_fixture_pelt" />',
  '\t<item name="Fixture Badge" category="misc" localisation_key_name="item_name_fixture_badge" />',
  '\t<item name="Fixture Blinders" category="horse_blinder" localisation_key_name="item_name_fixture_blinders" />',
  "</items></definitions></redxml>",
]);

const ANIMALS_XML = xml([
  '<?xml version="1.0" encoding="UTF-8"?>',
  "<redxml><definitions><loot_definitions>",
  '\t<loot name="_monster__Fixture_hound" quantity_min="1" quantity_max="2">',
  '\t\t<loot_entry name="Fixture Pelt" chance="50" quantity_min="1" quantity_max="1" />',
  "\t</loot>",
  "</loot_definitions></definitions></redxml>",
]);

// The game defines its NPCs' own weapons in a file of their own.
const NPC_WEAPONS_XML = xml([
  '<?xml version="1.0" encoding="UTF-8"?>',
  "<redxml><definitions><items>",
  '\t<item name="Fixture Pike" category="spear2h" localisation_key_name="item_name_fixture_pike" />',
  "</items></definitions></redxml>",
]);

// A herb table no placed herb draws from, as Blood and Wine's three are.
const HERBS_XML = xml([
  '<?xml version="1.0" encoding="UTF-8"?>',
  "<redxml><definitions><loot_definitions>",
  '\t<loot name="_herb__fixture lotus" chance="100" quantity_min="1" quantity_max="1">',
  '\t\t<loot_entry name="Fixture Lotus" chance="100" quantity_min="1" quantity_max="1" />',
  "\t</loot>",
  "</loot_definitions></definitions></redxml>",
]);

const ACCOUNT_CSV = new TextEncoder().encode(
  [
    "MapIndex;RequestID;ProductID;TitleKey;ReasonKey;GameItemName;DirectlyGranted;Inherent;Version",
    "1;7;FIXTURE_SADDLE;item_name_fixture_saddle;;Fixture Saddle;0;0;2",
    "2;8;FIXTURE_HAIR;haircut_fixture;haircut_fixture;;1;0;1",
    "",
  ].join("\r\n"),
);

// The two scripts' functions, cut to the lines the extractor reads (docs/data-sources.md, Static lists).
const PLAYER_SCRIPT = [
  "statemachine class W3PlayerWitcher extends CR4Player",
  "{",
  "\tprivate final function AddStartingSchematics()",
  "\t{",
  "\t\tAddCraftingSchematic('Fixture Ingot schematic',\t\ttrue, true);",
  "\t\tif ( theGame.GetDLCManager().IsEP2Available() )",
  "\t\t{",
  "\t\t\tAddCraftingSchematic('Fixture Thread schematic',\ttrue, true);",
  "\t\t}",
  "\t}",
  "",
  "\tprivate final function Debug_GiveEverything()",
  "\t{",
  "\t\tAddCraftingSchematic('Fixture Sword schematic');",
  "\t}",
  "}",
  "",
].join("\r\n");

const CONTAINER_SCRIPT = [
  "class W3Container extends W3LockableEntity",
  "{",
  "\tprivate function AddWolfNewGamePlusSchematics()",
  "\t{",
  "\t\tfor ( i=0; i<allItems.Size(); i+=1 )",
  "\t\t{",
  "\t\t\titemName = inv.GetItemName( allItems[i] );",
  "\t\t\tif ( itemName == 'Fixture Sword schematic' && !inv.HasItem('NGP Fixture Sword schematic') )",
  "\t\t\t{",
  "\t\t\t\tinv.AddAnItem( 'NGP Fixture Sword schematic', 1, true, true);",
  "\t\t\t\tSetIsQuestContainer( true );",
  "\t\t\t}",
  "\t\t}",
  "\t}",
  "}",
  "",
].join("\r\n");

/**
 * The game's lists outside the loot tables: a placed container whose template's own inventory
 * holds a letter and the sword's diagram, a bandit who carries a cudgel he drops and a halberd
 * he does not, a werewolf template that names the werewolf's table, the player's starting
 * diagram and the scripts' starting and New Game+ lists, an account reward, a herb table no
 * herb draws from, and an NPC's weapon.
 */
export const inventoriesPart: FixturePart = {
  resources: [
    {
      bundle: BUNDLE,
      path: "gameplay/items/def_item_fixture_inventories.xml",
      compression: 1,
      bytes: ITEMS_XML,
    },
    {
      bundle: BUNDLE,
      path: "gameplay/items/def_item_npcweapons.xml",
      compression: 1,
      bytes: NPC_WEAPONS_XML,
    },
    {
      bundle: BUNDLE,
      path: "dlc/bob/data/gameplay/items/def_loot_herbs.xml",
      compression: 1,
      bytes: HERBS_XML,
    },
    { bundle: BUNDLE, path: "gameplay/rewards/rewardsmap.csv", compression: 1, bytes: ACCOUNT_CSV },
    {
      bundle: BUNDLE,
      path: LETTER_BOX,
      compression: 1,
      bytes: inventoryTemplate("W3AnimatedContainer", [
        { item: "Fixture Letter" },
        { item: "Fixture Sword schematic" },
      ]),
    },
    {
      bundle: BUNDLE,
      path: FIXTURE_BANDIT,
      compression: 1,
      bytes: inventoryTemplate(
        "CNewNPC",
        [
          { item: "Fixture Cudgel" },
          { item: "Fixture Halberd", lootable: false },
          { item: "Fixture Badge" },
        ],
        BANDIT_NAME,
      ),
    },
    {
      bundle: BUNDLE,
      path: BANDIT_TWO,
      compression: 1,
      bytes: inventoryTemplate("CNewNPC", [{ item: "Fixture Badge" }], BANDIT_NAME),
    },
    {
      bundle: BUNDLE,
      path: BANDIT_THREE,
      compression: 1,
      bytes: inventoryTemplate("CNewNPC", [{ item: "Fixture Badge" }], BANDIT_NAME),
    },
    {
      bundle: BUNDLE,
      path: FIXTURE_HORSE,
      compression: 1,
      bytes: inventoryTemplate(
        "CNewNPC",
        [{ item: "Fixture Blinders", lootable: false }],
        undefined,
        ["W3HorseComponent"],
      ),
    },
    {
      bundle: BUNDLE,
      path: "gameplay/items/def_loot_animals.xml",
      compression: 1,
      bytes: ANIMALS_XML,
    },
    {
      bundle: BUNDLE,
      path: HOUND,
      compression: 1,
      bytes: lootTemplate("CNewNPC", [{ name: "loot", tables: ["_monster__Fixture_hound"] }], {
        displayName: WARG_NAME,
      }),
    },
    {
      bundle: BUNDLE,
      path: QUEST_HOUND,
      compression: 1,
      bytes: lootTemplate("CNewNPC", [{ name: "loot", tables: ["_monster__Fixture_hound"] }], {
        displayName: MONGREL_NAME,
      }),
    },
    {
      bundle: BUNDLE,
      path: FIXTURE_WEREWOLF,
      compression: 1,
      bytes: lootTemplate("CNewNPC", [{ name: "loot", tables: ["_monster__Werewolf"] }], {
        displayName: WEREWOLF_NAME,
      }),
    },
    {
      bundle: BUNDLE,
      path: "characters/player_entities/geralt/geralt_player.w2ent",
      compression: 1,
      bytes: playerTemplate,
    },
    {
      bundle: BUNDLE,
      path: "levels/fixture_land/gameplay/loot/loot_fixture_inventory.w2l",
      compression: 1,
      bytes: writeLayer([
        {
          className: "W3AnimatedContainer",
          guid: "D1000000-00000000-00000000-00000030",
          transform: { position: { x: 30, y: -60, z: 1 } },
          template: LETTER_BOX,
        },
      ]),
    },
  ],
  textures: [],
  strings: [
    { id: BANDIT_NAME, text: "Fixture Bandit", key: "fixture_bandit" },
    { id: 9000761, text: "Fixture Letter", key: "item_name_fixture_letter" },
    { id: 9000762, text: "Fixture Cudgel", key: "item_name_fixture_cudgel" },
    { id: 9000763, text: "Fixture Halberd", key: "item_name_fixture_halberd" },
    {
      id: 9000764,
      text: "Diagram: Fixture Thread",
      key: "item_name_fixture_thread_schematic",
    },
    { id: 9000765, text: "Diagram: Fixture Ingot", key: "item_name_fixture_ingot_schematic" },
    {
      id: 9000766,
      text: "Diagram: Fixture Sword (New Game+)",
      key: "item_name_ngp_fixture_sword_schematic",
    },
    { id: 9000767, text: "Fixture Saddle", key: "item_name_fixture_saddle" },
    { id: 9000768, text: "Fixture Lotus", key: "item_name_fixture_lotus" },
    { id: 9000769, text: "Fixture Pike", key: "item_name_fixture_pike" },
    { id: MONGREL_NAME, text: "Fixture Mongrel", key: "fixture_mongrel" },
    { id: 9000771, text: "Fixture Pelt", key: "item_name_fixture_pelt" },
    { id: WARG_NAME, text: "Fixture Warg", key: "fixture_warg" },
    { id: 9000773, text: "Fixture Badge", key: "item_name_fixture_badge" },
    { id: 9000774, text: "Fixture Blinders", key: "item_name_fixture_blinders" },
  ],
  scripts: [
    { path: "game/player/playerWitcher.ws", text: PLAYER_SCRIPT },
    { path: "game/gameplay/containers/container.ws", text: CONTAINER_SCRIPT },
  ],
};

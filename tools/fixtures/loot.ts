import { TEXTURE_FORMAT_DXT3, TEXTURE_FORMAT_DXT5 } from "../extract/textures.ts";
import type { FixturePart } from "./build.ts";
import { drawRects } from "./draw.ts";
import { u32, xml } from "./encode.ts";
import { resource } from "./write-bundle.ts";
import { type FixtureEntity, at, writeLayer } from "./write-layer.ts";
import {
  type FixtureProperty,
  optionalProp,
  prop,
  templateImport,
  writeResource,
} from "./write-resource.ts";

const TEMPLATE_CLASS = "CEntityTemplate";
const LOOT_PARAM_CLASS = "CR4LootParam";

/** The table of the hollow tree's included template in `collectibles.ts`. */
export const TREE_LOOT_TABLE = "fixture_tree_gold";
/** The table of the beehives' templates in `collectibles.ts`. */
export const HIVE_LOOT_TABLE = "fixture_beehive";
/** The treasure chest template's `displayName`. */
export const FIXTURE_CHEST_NAME = 9000722;

const HERB_ROOT = "fixtures/containers/herbs/fixture_root.w2ent";
const HERB_MOSS = "fixtures/containers/herbs/fixture_moss.w2ent";
const TREASURE_CHEST = "fixtures/containers/treasure_chest.w2ent";
const SUPPLY_SACK = "fixtures/containers/supply_sack.w2ent";
const DIAGRAM_CHEST = "fixtures/containers/diagram_chest.w2ent";
const CAVE_BARREL = "fixtures/containers/cave_barrel.w2ent";
const RELIC_CHEST = "fixtures/containers/relic_chest.w2ent";
const QUEST_BAG = "fixtures/containers/quest_bag.w2ent";
const QUALITY_CHEST = "fixtures/containers/zz_quality_chest.w2ent";
const MONSTER_NEST = "fixtures/containers/monster_nest_fixture.w2ent";
const LOOT_LAYER = "levels/fixture_land/gameplay/loot/loot_fixture.w2l";
const QUEST_LAYER = "levels/fixture_land/quests/fixture_errand/props.w2l";

/** One `CR4LootParam` of a fixture template. */
export interface FixtureLootParam {
  readonly name: string;
  readonly tables: ReadonlyArray<string | { readonly table: string; readonly chance: number }>;
  readonly use?: readonly [number, number];
  readonly alwaysPresent?: boolean;
  readonly wasIncluded?: boolean;
}

/** Each stored property of `param`, typed as the game stores it. */
export function paramProperties(param: FixtureLootParam): ReadonlyArray<FixtureProperty> {
  return [
    prop("name", "CName", param.name),
    prop(
      "containers",
      "array:2,0,SR4LootNameProperty",
      param.tables.map((entry) => ({
        struct:
          typeof entry === "string"
            ? [prop("name", "CName", entry)]
            : [prop("name", "CName", entry.table), prop("chance", "Float", entry.chance)],
      })),
    ),
    ...optionalProp("usedContainersMin", "Uint32", param.use?.[0]),
    ...optionalProp("usedContainersMax", "Uint32", param.use?.[1]),
    ...optionalProp("alwaysPresent", "Bool", param.alwaysPresent),
    ...optionalProp("wasIncluded", "Bool", param.wasIncluded),
  ];
}

/** The root's `includes`, naming the first `count` imports, as the game stores the templates it includes. */
export const includesProp = (count: number): ReadonlyArray<FixtureProperty> =>
  count === 0
    ? []
    : [
        prop(
          "includes",
          "array:2,0,handle:CEntityTemplate",
          Array.from({ length: count }, (_, at) => ({ import: at })),
        ),
      ];

/** Entity properties naming another template each, which the imports list from `first` on. */
export const refersProps = (
  refers: Readonly<Record<string, string>>,
  first: number,
): ReadonlyArray<FixtureProperty> =>
  Object.keys(refers).map((name, at) =>
    prop(name, "handle:CEntityTemplate", { import: first + at }),
  );

/**
 * A template that imports each of `includes` and stores them in `includes`, as the game's
 * templates do the ones they include, and imports each template of `refers` that its entity
 * object names by property: chunk 0 the `CEntityTemplate`, chunk 1 its entity object of class
 * `entityClass`, then one `CR4LootParam` per param.
 */
export function lootTemplate(
  entityClass: string,
  params: ReadonlyArray<FixtureLootParam>,
  options: {
    readonly includes?: ReadonlyArray<string>;
    readonly refers?: Readonly<Record<string, string>>;
    readonly pick?: readonly [number, number];
    readonly displayName?: number;
  } = {},
): Uint8Array {
  const includes = options.includes ?? [];
  const refers = options.refers ?? {};
  return writeResource({
    imports: [...includes, ...Object.values(refers)].map(templateImport),
    chunks: [
      {
        className: TEMPLATE_CLASS,
        properties: [
          ...includesProp(includes.length),
          prop("entityObject", "handle:CEntity", { chunk: 1 }),
        ],
      },
      {
        className: entityClass,
        parent: 0,
        properties: [
          ...refersProps(refers, includes.length),
          ...optionalProp("minLootParamNumber", "Int32", options.pick?.[0]),
          ...optionalProp("maxLootParamNumber", "Int32", options.pick?.[1]),
          ...optionalProp(
            "displayName",
            "LocalizedString",
            options.displayName === undefined ? undefined : { stringId: options.displayName },
          ),
        ],
      },
      ...params.map((param) => ({
        className: LOOT_PARAM_CLASS,
        parent: 0,
        properties: paramProperties(param),
      })),
    ],
  });
}

/** An `IdTag` as the game stores it: a dynamic flag byte, then the GUID. */
function idTag(guid: string): FixtureProperty {
  const parts = guid.split("-").flatMap((part) => u32(Number.parseInt(part, 16)));
  return prop("idTag", "IdTag", { raw: Uint8Array.from([0, ...parts]) });
}

const guid = (n: string) => `D1000000-00000000-00000000-000000${n}`;

const entry = (name: string, chance: number | undefined, extra = "") =>
  `\t\t\t\t<loot_entry name="${name}" quantity_min="1" quantity_max="1"${chance === undefined ? "" : ` chance="${chance}"`}${extra} />`;

const LOOT_XML = xml([
  '<?xml version="1.0" encoding="UTF-8"?>',
  "<redxml>",
  "\t<definitions>",
  "\t\t<!-- Fixture tables: one per kind of odds. -->",
  "\t\t<loot_definitions>",
  '\t\t\t<loot name="_herb__Fixture root" chance="100" quantity_min="1" quantity_max="1">',
  entry("Fixture root", 100),
  "\t\t\t</loot>",
  '\t\t\t<loot name="_herb__Fixture moss" chance="100" quantity_min="1" quantity_max="1">',
  entry("Fixture moss", 100),
  "\t\t\t</loot>",
  '\t\t\t<loot name="fixture_treasure" quantity_min="2" quantity_max="2">',
  entry("Fixture Sword", 100),
  entry("Fixture Map", 100),
  "\t\t\t</loot>",
  '\t\t\t<loot name="fixture_quality" quantity_min="5" quantity_max="5">',
  entry("Fixture Map", 100),
  entry("Fixture Bread", 100),
  entry("Fixture Wine", 100),
  entry("Fixture Sword", 100),
  entry("Fixture Lute", 100),
  "\t\t\t</loot>",
  '\t\t\t<loot name="fixture_coins" quantity_min="1" quantity_max="2">',
  entry("Fixture Coin", undefined),
  entry("Fixture Bread", -1),
  entry("Fixture Wine", -1),
  "\t\t\t</loot>",
  '\t\t\t<loot name="fixture_odds" quantity_min="3" quantity_max="3">',
  entry("Fixture Bread", 1),
  entry("Fixture Wine", 0.5),
  entry("Fixture Bolt", 100, ' player_level_min="10" player_level_max="0"'),
  "\t\t\t</loot>",
  // One entry without a chance and one roll: always drawn, as the game's unique weapons are.
  '\t\t\t<loot name="fixture_relic" quantity_min="1" quantity_max="1">',
  entry("Fixture Sword", undefined),
  "\t\t\t</loot>",
  '\t\t\t<loot name="fixture_mixed" quantity_min="1" quantity_max="1">',
  entry("Fixture Coin", undefined),
  entry("Fixture Bread", 5),
  entry("Fixture Seal", 5),
  "\t\t\t</loot>",
  `\t\t\t<loot name="${HIVE_LOOT_TABLE}" quantity_min="1" quantity_max="1">`,
  '\t\t\t\t<loot_entry name="Honeycomb" quantity_min="2" quantity_max="4" />',
  "\t\t\t</loot>",
  `\t\t\t<loot name="${TREE_LOOT_TABLE}" quantity_min="1" quantity_max="1">`,
  '\t\t\t\t<loot_entry name="Fixture Coin" quantity_min="1" quantity_max="15" chance="100" />',
  "\t\t\t</loot>",
  // The game's own quest file writes the level pair twice; the first pair counts (C4).
  '\t\t\t<loot name="fixture_quest_reward" quantity_min="1" quantity_max="1" player_level_min="0" player_level_max="100" player_level_min="0" player_level_max="0">',
  entry("Fixture Map", 100),
  "\t\t\t</loot>",
  "\t\t</loot_definitions>",
  "\t</definitions>",
  "</redxml>",
]);

// Creature drops and a nest's own table (docs/data-sources.md, Loot givers): the werewolf's name is
// in the English table, the guardian's is not; the nest table sits with the creatures' as the game's do.
const MONSTERS_XML = xml([
  '<?xml version="1.0" encoding="UTF-8"?>',
  "<redxml><definitions><loot_definitions>",
  '\t<loot name="_monster__Werewolf" quantity_min="1" quantity_max="1">',
  entry("Fixture Essence", 35),
  entry("Fixture Bread", 68),
  entry("Fixture Fang", 10),
  "\t</loot>",
  // Every creature of a kind adds this table to its own drop.
  '\t<loot name="_monster_add__Fixture_trophies" quantity_min="1" quantity_max="1">',
  entry("Fixture Fang", 1),
  "\t</loot>",
  // A nest's pool that no placed container draws from.
  '\t<loot name="_monster__Fixture_Nest" quantity_min="1" quantity_max="1">',
  entry("Fixture Fang", 1),
  "\t</loot>",
  // The fixture wolf's and hound's templates name it (tools/fixtures/bestiary.ts).
  '\t<loot name="_monster__Fixture_wolf" quantity_min="1" quantity_max="1">',
  entry("Fixture Fang", 20),
  "\t</loot>",
  '\t<loot name="_monster__Panther_guardian" quantity_min="1" quantity_max="1">',
  entry("Fixture Essence", 2.5),
  entry("Fixture Bread", 7.5),
  "\t</loot>",
  '\t<loot name="Fixture Nest" quantity_min="1" quantity_max="1">',
  entry("Fixture Essence", 1),
  entry("Fixture Coin", 3),
  "\t</loot>",
  "</loot_definitions></definitions></redxml>",
]);

// A quest's loot table whose quest no journal's code names.
const QUESTS_XML = xml([
  '<?xml version="1.0" encoding="UTF-8"?>',
  "<redxml><definitions><loot_definitions>",
  '\t<loot name="q999_fixture_pouch" quantity_min="1" quantity_max="1">',
  entry("Fixture Pouch", 1),
  "\t</loot>",
  "</loot_definitions></definitions></redxml>",
]);

// The bear set's bonus abilities, which the set bonus texts read (docs/data-sources.md, Item tooltip).
const ABILITIES_XML = xml([
  '<?xml version="1.0" encoding="UTF-8"?>',
  "<redxml>",
  "\t<definitions>",
  "\t\t<abilities>",
  '\t\t\t<ability name="setBonusAbilityBear_1"><quen_reapply_chance type="mult" min="0.05" /></ability>',
  '\t\t\t<ability name="setBonusAbilityBear_2"><quen_dmg_boost type="mult" min="2.0" /></ability>',
  "\t\t</abilities>",
  "\t</definitions>",
  "</redxml>",
]);

const SHOP_XML = xml([
  '<?xml version="1.0" encoding="UTF-8"?>',
  "<redxml><definitions><loot_definitions>",
  '\t<loot name="_store__fixture_trader" quantity_min="20" quantity_max="20">',
  entry("Fixture Lute", 3),
  entry("Fixture Sword schematic", 3),
  entry("Fixture Armor", 3),
  entry("Fixture Gloves", 3),
  entry("Fixture Crossbow schematic", 3),
  "\t</loot>",
  "</loot_definitions></definitions></redxml>",
]);

const CATEGORIES = new Map([
  ["Fixture Sword", "steelsword"],
  ["Fixture Sword schematic", "crafting_schematic"],
  ["Fixture Armor", "armor"],
  ["Fixture Gloves", "gloves"],
  ["Fixture Gryphon Armor", "armor"],
  ["Fixture Gryphon Armor schematic", "crafting_schematic"],
  ["Fixture Trophy", "trophy"],
  ["Fixture Crossbow", "crossbow"],
  ["Fixture Crossbow schematic", "crafting_schematic"],
  ["Fixture Hood schematic", "crafting_schematic"],
  ["Fixture Blade", "steelsword"],
  ["Fixture Essence", "crafting_ingredient"],
  ["Fixture Fang", "crafting_ingredient"],
  ["Fixture Pouch", "junk"],
  ["fixture_sword_test", "steelsword"],
]);

const item = (name: string, key: string, body: ReadonlyArray<string> = [], extra = "") => [
  `\t\t<item name="${name}" category="${CATEGORIES.get(name) ?? "misc"}" localisation_key_name="${key}"${extra}>`,
  ...body,
  "\t\t</item>",
];

const ICONS = "gameplay/gui_new/icons/inventory/";
const TRANSPARENT = [0, 0, 0, 0] as const;

/**
 * The item icons, drawn for the fixtures: a sword 64 × 128 in the base game's folder; a map in BC2 in an
 * add-on's folder, which its base-game item finds by the any-add-on rule; one loaf that bread and wine
 * share. Fixture Coin names an icon the cache lacks.
 */
export const ITEM_ICONS = [
  {
    path: `${ICONS}weapons/fixture_sword_64x128.png`,
    width: 64,
    height: 128,
    format: TEXTURE_FORMAT_DXT5,
    rgba: drawRects(64, 128, TRANSPARENT, [
      { rect: [28, 8, 8, 88], colour: [255, 255, 255, 255] },
      { rect: [16, 96, 32, 8], colour: [255, 0, 0, 255] },
      { rect: [28, 104, 8, 16], colour: [255, 0, 0, 255] },
    ]),
  },
  {
    path: `dlc/fixtureicons/data/${ICONS}quest/fixture_map_64x64.png`,
    width: 64,
    height: 64,
    format: TEXTURE_FORMAT_DXT3,
    rgba: drawRects(64, 64, TRANSPARENT, [
      { rect: [8, 12, 48, 40], colour: [255, 255, 0, 255] },
      { rect: [16, 20, 32, 4], colour: [0, 0, 255, 136] },
    ]),
  },
  {
    path: `${ICONS}food/fixture_loaf_64x64.png`,
    width: 64,
    height: 64,
    format: TEXTURE_FORMAT_DXT5,
    rgba: drawRects(64, 64, TRANSPARENT, [{ rect: [8, 20, 48, 28], colour: [255, 255, 0, 255] }]),
  },
];

const ITEMS_XML = xml([
  '<?xml version="1.0" encoding="UTF-8"?>',
  "<redxml>",
  "\t<definitions>",
  "\t\t<abilities>",
  '\t\t\t<ability name="fixture_sword_stats"><quality type="add" min="4" max="4" />',
  '\t\t\t\t<weight type="base" min="3.5" />',
  '\t\t\t\t<SlashingDamage type="base" min="113" max="120" />',
  '\t\t\t\t<critical_hit_chance type="add" min="0.05" max="0.05" />',
  "\t\t\t\t<tags>Fixture</tags>",
  "\t\t\t</ability>",
  '\t\t\t<ability name="fixture_bread_stats"><quality type="add" min="2" max="2" /></ability>',
  '\t\t\t<ability name="fixture_wine_stats"><quality type="add" min="3" max="3" /></ability>',
  '\t\t\t<ability name="fixture_lute_stats"><quality type="add" min="5" max="5" /></ability>',
  '\t\t\t<ability name="autogen_armor_base"><armor type="base" min="25" /></ability>',
  '\t\t\t<ability name="autogen_armor_armor"><armor min="5" /></ability>',
  '\t\t\t<ability name="MA_fixture"><armor type="mult" min="0.1" max="0.2" />',
  '\t\t\t\t<critical_hit_chance type="add" min="0.05" /><weight min="3" /></ability>',
  '\t\t\t<ability name="quality_magical_armor"><quality type="add" min="3" /></ability>',
  '\t\t\t<ability name="quality_masterwork_armor"><quality type="add" min="2" /></ability>',
  // What the fixture scripts add to one copy: a quest upgrade and a repair bonus.
  '\t\t\t<ability name="fixture_sword_upgrade _Stats"><SlashingDamage type="base" min="7" /></ability>',
  '\t\t\t<ability name="fixture_repair_bonus"><repair_object_stat_bonus type="mult" min="0.05" /></ability>',
  // The game's autogen abilities for armour (def_item_autogen.xml), and a level range of 30 to 34.
  '\t\t\t<ability name="autogen_fixed_armor_base"><armor type="base" min="25" /></ability>',
  '\t\t\t<ability name="autogen_fixed_armor_armor"><armor type="base" min="5" /></ability>',
  '\t\t\t<ability name="fixture_armor_range"><quality type="add" min="3" max="3" />',
  '\t\t\t\t<item_level_min type="add" min="30" /><item_level_max type="add" min="34" />',
  "\t\t\t</ability>",
  // A copy rolls its quality like its damage; the hidden SilverDamage counts toward its level.
  '\t\t\t<ability name="fixture_blade_stats"><quality type="add" min="1" max="3" />',
  '\t\t\t\t<SlashingDamage type="base" min="200" max="240" /><SilverDamage type="base" min="1" />',
  '\t\t\t\t<SlashingDamage type="add" min="8" /><SilverDamage type="add" min="8" />',
  "\t\t\t</ability>",
  '\t\t\t<ability name="fixture_gryphon_range"><quality type="add" min="5" max="5" />',
  '\t\t\t\t<armor min="2" /><armor type="add" min="3" /><armor type="mult" min="0.1" />',
  '\t\t\t\t<item_level_min type="add" min="30" /><item_level_max type="add" min="34" />',
  "\t\t\t</ability>",
  "\t\t</abilities>",
  "\t\t<items>",
  ...item("Fixture root", "item_name_fixture_root"),
  ...item("Fixture moss", "item_name_fixture_moss"),
  ...item(
    "Fixture Sword",
    "item_name_fixture_sword",
    [
      "\t\t\t<tags>Weapon, mod_legendary, BearSet</tags>",
      "\t\t\t<base_abilities><a>fixture_sword_stats</a></base_abilities>",
    ],
    ' price="120" icon_path="icons\\inventory\\weapons\\fixture_sword_64x128.png"',
  ),
  ...item(
    "Fixture Map",
    "item_name_fixture_map",
    ["\t\t\t<tags>Quest, ReadableItem</tags>"],
    ' icon_path="icons/inventory/quest/Fixture_Map_64x64.png"',
  ),
  ...item("Fixture Coin", "item_name_fixture_coin", [], ' icon_path="fixme"'),
  ...item("Fixture Seal", "item_name_fixture_seal", ["\t\t\t<tags>Quest</tags>"]),
  ...item(
    "Fixture Bread",
    "item_name_fixture_bread",
    ["\t\t\t<base_abilities><a>fixture_bread_stats</a></base_abilities>"],
    ' price="5" localisation_key_description="item_desc_fixture_bread" icon_path="icons/inventory/food/fixture_loaf_64x64.png"',
  ),
  ...item(
    "Fixture Wine",
    "item_name_fixture_wine",
    ["\t\t\t<base_abilities><a>fixture_wine_stats</a></base_abilities>"],
    ' icon_path="icons/inventory/food/fixture_loaf_64x64.png"',
  ),
  ...item("Fixture Sword schematic", "item_name_fixture_sword_schematic", [], ' price="40"'),
  ...item("Fixture Bolt", "item_name_fixture_bolt"),
  ...item("Fixture Lute", "item_name_fixture_lute", [
    "\t\t\t<base_abilities><a>fixture_lute_stats</a></base_abilities>",
  ]),
  ...item("Honeycomb", "item_name_honeycomb"),
  ...item("Fixture Armor", "item_name_fixture_armor", [
    "\t\t\t<tags>Autogen, AutogenUseLevelRange</tags>",
    "\t\t\t<base_abilities><a>fixture_armor_range</a></base_abilities>",
  ]),
  ...item("Fixture Gloves", "item_name_fixture_gloves", ["\t\t\t<tags>Autogen</tags>"]),
  // In no loot table: armour only its diagram crafts, the diagram itself, and a quest reward.
  ...item("Fixture Gryphon Armor", "item_name_fixture_gryphon_armor", [
    "\t\t\t<tags>Autogen, AutogenUseLevelRange, GryphonSet</tags>",
    "\t\t\t<base_abilities><a>fixture_gryphon_range</a></base_abilities>",
  ]),
  ...item("Fixture Gryphon Armor schematic", "item_name_fixture_gryphon_armor_schematic"),
  ...item(
    "Fixture Trophy",
    "item_name_fixture_trophy",
    [],
    ' localisation_key_description="item_desc_fixture_trophy" icon_path="icons/inventory/food/fixture_loaf_64x64.png"',
  ),
  // A crossbow only its diagram crafts, the diagram sold by the trader; a blade nothing gives.
  ...item("Fixture Crossbow", "item_name_fixture_crossbow", ["\t\t\t<tags>GryphonSet</tags>"]),
  ...item("Fixture Crossbow schematic", "item_name_fixture_crossbow_schematic"),
  ...item("Fixture Blade", "item_name_fixture_blade", [
    "\t\t\t<tags>WolfSet, EP1</tags>",
    "\t\t\t<base_abilities><a>fixture_blade_stats</a></base_abilities>",
  ]),
  // A hood with no name that a diagram crafts: the catalogue adds it, whatever its name. The diagram
  // borrows the crossbow diagram's name.
  '\t\t<item name="Fixture Hood" category="armor" />',
  ...item("Fixture Hood schematic", "item_name_fixture_crossbow_schematic"),
  // Dropped by creatures and drawn from the nest's table, never always held.
  ...item("Fixture Essence", "item_name_fixture_essence"),
  // Only creatures drop the fang, and only a quest's loot holds the pouch: no placed source names them.
  ...item("Fixture Fang", "item_name_fixture_fang"),
  ...item("Fixture Pouch", "item_name_fixture_pouch"),
  // Left out of the catalogue: a test item that borrows the sword's name, and a scabbard with no name.
  ...item("fixture_sword_test", "item_name_fixture_sword"),
  '\t\t<item name="Fixture Scabbard" category="steel_scabbards" />',
  "\t\t</items>",
  "\t\t<custom>",
  "\t\t\t<crafting_schematics>",
  '\t\t\t\t<schematic name_name="Fixture Sword schematic" craftedItem_name="Fixture Sword" craftedItemQuantity="1" craftsmanType_name="Blacksmith" craftsmanLevel_name="Journeyman" price="40">',
  "\t\t\t\t\t<ingredients>",
  '\t\t\t\t\t\t<ingredient item_name="Fixture Bolt" quantity="2" />',
  '\t\t\t\t\t\t<ingredient item_name="Fixture Coin" quantity="1" />',
  "\t\t\t\t\t</ingredients>",
  "\t\t\t\t</schematic>",
  '\t\t\t\t<schematic name_name="Fixture Gryphon Armor schematic" craftedItem_name="Fixture Gryphon Armor" craftedItemQuantity="1" craftsmanType_name="Armorer" craftsmanLevel_name="Master" price="400">',
  "\t\t\t\t\t<ingredients>",
  '\t\t\t\t\t\t<ingredient item_name="Fixture Bolt" quantity="3" />',
  "\t\t\t\t\t</ingredients>",
  "\t\t\t\t</schematic>",
  '\t\t\t\t<schematic name_name="Fixture Crossbow schematic" craftedItem_name="Fixture Crossbow" craftedItemQuantity="1" craftsmanType_name="Blacksmith" craftsmanLevel_name="Journeyman" price="60">',
  "\t\t\t\t\t<ingredients>",
  '\t\t\t\t\t\t<ingredient item_name="Fixture Bolt" quantity="1" />',
  "\t\t\t\t\t</ingredients>",
  "\t\t\t\t</schematic>",
  '\t\t\t\t<schematic name_name="Fixture Hood schematic" craftedItem_name="Fixture Hood" craftedItemQuantity="1" craftsmanType_name="Armorer" craftsmanLevel_name="Journeyman" price="50">',
  "\t\t\t\t\t<ingredients>",
  '\t\t\t\t\t\t<ingredient item_name="Fixture Bolt" quantity="1" />',
  "\t\t\t\t\t</ingredients>",
  "\t\t\t\t</schematic>",
  "\t\t\t</crafting_schematics>",
  "\t\t</custom>",
  "\t</definitions>",
  "</redxml>",
]);

// Quest 1's reward block gives `fixture_errand_reward` (tools/fixtures/quests.ts); the other gives no item.
const REWARDS_XML = xml([
  '<?xml version="1.0" encoding="UTF-8"?>',
  "<redxml>",
  '\t<reward name="fixture_errand_reward" level="1" experience="10" gold="5" achievement="0" script="">',
  '\t\t<items><item name="Fixture Trophy" amount="1" /></items>',
  "\t</reward>",
  '\t<reward name="fixture_xp_only" level="1" experience="5" gold="0" achievement="0" script="" />',
  "</redxml>",
]);

// The IdTag of the herb of the entity `n`: its own GUID range, so no test confuses the two.
const herbTag = (n: string) => `D3000000-00000000-00000000-000000${n}`;

const herb = (n: string, template: string, x: number, y: number, z: number): FixtureEntity => ({
  className: "W3Herb",
  guid: guid(n),
  transform: at(x, y, z),
  template,
  properties: [idTag(herbTag(n))],
});

const treasureChest: FixtureEntity = {
  className: "W3AnimatedContainer",
  guid: guid("10"),
  transform: at(60, -40, 2),
  template: TREASURE_CHEST,
  properties: [
    idTag("D2000000-00000000-00000000-00000010"),
    prop("factOnContainerOpened", "String", "fixture_chest_opened"),
    prop("lockedByKey", "Bool", true),
    prop("keyItemName", "CName", "Fixture Key"),
  ],
};

// The scripts' lines that add an ability to one copy of an item, cut to what the extractor reads.
const PARAMS_SCRIPT = [
  "class W3GameParams extends CObject",
  "{",
  "\tdefault OIL_ABILITY_TAG = 'OilBonus';",
  "\tdefault REPAIR_OBJECT_BONUS_WEAPON_ABILITY = 'fixture_repair_bonus';",
  "}",
  "",
].join("\r\n");

const INVENTORY_SCRIPT = [
  "class CInventoryComponent extends CComponent",
  "{",
  "\tfunction Fixture()",
  "\t{",
  "\t\tAddItemCraftedAbility(items[i], theGame.params.REPAIR_OBJECT_BONUS_WEAPON_ABILITY, false);",
  "\t\tinv.AddItemCraftedAbility(swords[i], 'fixture_sword_upgrade _Stats', true);",
  "\t}",
  "}",
  "",
].join("\r\n");

/**
 * The loot of Fixture Land: a loot file with every kind of odds (`Guaranteed` by chance and
 * by a table that draws every entry, `Pool`, `Stated`, `Unstated` in a mixed table), a
 * level-gated entry and the game's doubled level attributes; a shop file; an item file with a
 * relic by its ability's quality and a quest item by its tag; two herb kinds, one herb
 * repeating another's place and one inside the cave; a notable chest (a relic and a quest item
 * always inside) that the fixture treasure pin owns, a plain sack, a diagram chest of the
 * treasure hunt class, a monster nest that the fixture nest pin owns, a barrel in the cave whose template picks one of two parameters, a
 * chest with a relic from a one-entry table; in a quest layer a copy of the notable chest,
 * notable there for its relic, and a bag holding only a quest item, which is not. The hollow
 * tree and the beehives of `collectibles.ts` get their loot through their templates.
 */
export const lootPart: FixturePart = {
  resources: [
    resource("gameplay/items/def_loot_fixture.xml", LOOT_XML),
    resource("gameplay/items/def_loot_fixture_shop.xml", SHOP_XML),
    resource("gameplay/items/def_loot_monsters.xml", MONSTERS_XML),
    resource("gameplay/items/def_loot_quests.xml", QUESTS_XML),
    resource("gameplay/items/def_item_fixture.xml", ITEMS_XML),
    resource("gameplay/rewards/rewards.xml", REWARDS_XML),
    resource("dlc/bob/data/gameplay/abilities/fixture_skills.xml", ABILITIES_XML),
    resource(
      HERB_ROOT,
      lootTemplate("W3Herb", [{ name: "herb", tables: ["_herb__Fixture root"] }]),
    ),
    resource(
      HERB_MOSS,
      lootTemplate("W3Herb", [{ name: "herb", tables: ["_herb__Fixture moss"] }]),
    ),
    resource(
      TREASURE_CHEST,
      lootTemplate(
        "W3AnimatedContainer",
        [{ name: "treasure", tables: ["fixture_treasure", "fixture_coins"] }],
        { displayName: FIXTURE_CHEST_NAME },
      ),
    ),
    // A name whose ID the text table lacks, as most of the game's container names.
    resource(
      SUPPLY_SACK,
      lootTemplate("W3AnimatedContainer", [{ name: "supplies", tables: ["fixture_odds"] }], {
        displayName: 9000799,
      }),
    ),
    resource(
      DIAGRAM_CHEST,
      lootTemplate("W3treasureHuntContainer", [
        {
          name: "diagram",
          tables: ["fixture_quest_reward", { table: "fixture_coins", chance: 50 }],
        },
      ]),
    ),
    resource(
      CAVE_BARREL,
      lootTemplate(
        "W3AnimatedContainer",
        [
          { name: "coins", tables: ["fixture_coins", "fixture_mixed"], alwaysPresent: true },
          { name: "odds", tables: ["fixture_odds", "fixture_treasure"], use: [1, 1] },
        ],
        { pick: [1, 1] },
      ),
    ),
    resource(
      RELIC_CHEST,
      lootTemplate("W3AnimatedContainer", [{ name: "relic", tables: ["fixture_relic"] }]),
    ),
    // A chest's name on a bag, as the game's "Treasure Chest" on some corpses and sacks.
    resource(
      QUEST_BAG,
      lootTemplate("W3AnimatedContainer", [{ name: "letter", tables: ["fixture_quest_reward"] }], {
        displayName: FIXTURE_CHEST_NAME,
      }),
    ),
    resource(
      QUALITY_CHEST,
      lootTemplate("W3AnimatedContainer", [{ name: "quality", tables: ["fixture_quality"] }]),
    ),
    resource(
      MONSTER_NEST,
      lootTemplate("CMonsterNestEntity", [
        { name: "nest", tables: ["fixture_odds", "Fixture Nest"] },
      ]),
    ),
    resource(
      LOOT_LAYER,
      writeLayer([
        herb("01", HERB_ROOT, 10, 10, 1),
        herb("02", HERB_ROOT, 12, 10, 1),
        herb("03", HERB_ROOT, 10.04, 10.02, 1),
        herb("04", HERB_MOSS, -90, -110, -3),
        treasureChest,
        {
          className: "W3AnimatedContainer",
          guid: guid("11"),
          transform: at(64, -40, 2),
          template: SUPPLY_SACK,
        },
        {
          className: "W3treasureHuntContainer",
          guid: guid("12"),
          transform: at(120, 40, 0),
          template: DIAGRAM_CHEST,
        },
        {
          className: "W3AnimatedContainer",
          guid: guid("13"),
          transform: at(-70, -100, -4),
          template: CAVE_BARREL,
        },
        {
          className: "W3AnimatedContainer",
          guid: guid("15"),
          transform: at(90, -20, 1),
          template: RELIC_CHEST,
        },
        {
          className: "CMonsterNestEntity",
          guid: guid("18"),
          transform: at(-20, 60, 0),
          template: MONSTER_NEST,
        },
      ]),
    ),
    resource(
      QUEST_LAYER,
      writeLayer([
        {
          className: "W3AnimatedContainer",
          guid: guid("14"),
          transform: at(150, -60, 3),
          template: TREASURE_CHEST,
        },
        {
          className: "W3AnimatedContainer",
          guid: guid("16"),
          transform: at(154, -60, 3),
          template: QUEST_BAG,
        },
      ]),
    ),
    resource(
      "levels/fixture_land/quest_states/fixture_after/relic.w2l",
      writeLayer([
        {
          className: "W3AnimatedContainer",
          guid: guid("17"),
          transform: at(-100, -149, 24),
          template: QUALITY_CHEST,
        },
      ]),
    ),
  ],
  textures: ITEM_ICONS,
  scripts: [
    { path: "game/gameParams.ws", text: PARAMS_SCRIPT },
    { path: "game/components/inventoryComponent.ws", text: INVENTORY_SCRIPT },
  ],
  strings: [
    { id: 9000718, text: "Fixture Seal", key: "item_name_fixture_seal" },
    {
      id: 9000719,
      text: "A new shield may form by $S$% for each piece. Current chance is: $S$%.",
      key: "skill_desc_bear_set_ability1",
    },
    { id: 9000720, text: "Shield damage rises by $S$%.", key: "skill_desc_bear_set_ability2" },
    {
      id: 9000721,
      text: "Upgrade the piece to unlock its bonuses.",
      key: "tooltip_set_bonus_not_avilable_yet",
    },
    { id: 9000709, text: "Diagram: Fixture Sword", key: "item_name_fixture_sword_schematic" },
    { id: 9000710, text: "A loaf for the road.", key: "item_desc_fixture_bread" },
    { id: 9000711, text: "Slashing damage", key: "attribute_name_slashingdamage" },
    { id: 9000723, text: "Armor", key: "attribute_name_armor" },
    { id: 9000712, text: "Critical hit chance", key: "attribute_name_critical_hit_chance" },
    { id: 9000713, text: "Weight", key: "attribute_name_weight" },
    { id: 9000714, text: "Required Level", key: "panel_inventory_item_requires_level" },
    { id: 9000715, text: "Steel Sword", key: "item_category_steelsword" },
    { id: 9000716, text: "Crafting Diagram", key: "item_category_crafting_schematic" },
    { id: 9000717, text: "Relic", key: "panel_inventory_item_rarity_type_relic" },
    { id: 9000700, text: "Fixture Root", key: "item_name_fixture_root" },
    { id: 9000701, text: "Fixture Moss", key: "item_name_fixture_moss" },
    { id: 9000702, text: "Fixture Sword", key: "item_name_fixture_sword" },
    { id: 9000703, text: "Fixture Map", key: "item_name_fixture_map" },
    { id: 9000704, text: "Fixture Coin", key: "item_name_fixture_coin" },
    { id: 9000705, text: "Fixture Bread", key: "item_name_fixture_bread" },
    { id: 9000706, text: "Fixture Wine", key: "item_name_fixture_wine" },
    { id: 9000707, text: "Fixture Bolt", key: "item_name_fixture_bolt" },
    { id: 9000708, text: "Fixture Lute", key: "item_name_fixture_lute" },
    { id: FIXTURE_CHEST_NAME, text: "Fixture Treasure Chest", key: "fixture_treasure_chest" },
    { id: 9000740, text: "Fixture Gryphon Armor", key: "item_name_fixture_gryphon_armor" },
    {
      id: 9000741,
      text: "Diagram: Fixture Gryphon Armor",
      key: "item_name_fixture_gryphon_armor_schematic",
    },
    { id: 9000742, text: "Fixture Trophy", key: "item_name_fixture_trophy" },
    { id: 9000743, text: "A grateful errand-giver's token.", key: "item_desc_fixture_trophy" },
    { id: 9000744, text: "Fixture Crossbow", key: "item_name_fixture_crossbow" },
    {
      id: 9000745,
      text: "Diagram: Fixture Crossbow",
      key: "item_name_fixture_crossbow_schematic",
    },
    { id: 9000746, text: "Fixture Blade", key: "item_name_fixture_blade" },
    { id: 9000750, text: "Fixture Essence", key: "item_name_fixture_essence" },
    { id: 9000751, text: "Werewolf", key: "fixture_werewolf" },
    { id: 9000753, text: "Fixture Fang", key: "item_name_fixture_fang" },
    { id: 9000754, text: "Fixture Pouch", key: "item_name_fixture_pouch" },
  ],
};

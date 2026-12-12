import type { FixturePart } from "./build.ts";
import { HIVE_LOOT_TABLE, TREE_LOOT_TABLE, includesProp, lootTemplate } from "./loot.ts";
import { resource } from "./write-bundle.ts";
import { type FixtureEntity, at, writeLayer } from "./write-layer.ts";
import { templateImport, writeResource } from "./write-resource.ts";

const TEMPLATE_CLASS = "CEntityTemplate";
// One of the meshes of HOLLOW_TREE_MESHES.
const TREE_MESH = "gameplay/containers/_container_definitions/_mesh_entities/cont_tree_log.w2ent";
const TREE_BASE = "fixtures/containers/tree_cont_base.w2ent";
const TREE_WITH_GOLD = "fixtures/containers/tree_cont_with_gold.w2ent";
const CHEST = "fixtures/containers/chest.w2ent";
const HANGING_HIVE = "fixtures/containers/beehive_hanging.w2ent";
const STANDING_HIVE = "fixtures/containers/beehive_standing.w2ent";
const LOOT_LAYER = "levels/fixture_land/gameplay/loot/collectibles.w2l";
const WINTER_LAYER = "levels/fixture_land/gameplay/loot/collectibles_winter.w2l";
const HIDDEN_LAYER = "levels/fixture_land/quest_states/fixture_after/hives.w2l";

/** A template that includes each of `includes`, as the game's templates import the ones they include. */
const template = (includes: ReadonlyArray<string>): Uint8Array =>
  writeResource({
    imports: includes.map(templateImport),
    chunks: [{ className: TEMPLATE_CLASS, properties: includesProp(includes.length) }],
  });

const guid = (n: string) => `C0000000-00000000-00000000-0000000${n}`;

const hollowTree: FixtureEntity = {
  className: "W3Container",
  guid: guid("1"),
  transform: at(40, 20, 1),
  template: TREE_WITH_GOLD,
};
const hangingHive: FixtureEntity = {
  className: "CBeehiveEntity",
  guid: guid("2"),
  transform: at(-30, 60, 4),
  template: HANGING_HIVE,
};

/**
 * The collectibles of Fixture Land: a hollow tree, whose template includes the tree mesh
 * and its loot through another template, and a chest beside it that is no hollow tree; a hanging and a
 * standing beehive, each with the honeycomb table; a winter layer that repeats the hanging hive by its GUID and the
 * standing one with a new GUID 0.1 m from it; a hive in a
 * layer group that `fixture_land_lg.csv` hides at start; and the texts
 * of the beehive's name, the container's description and the signpost's descriptions.
 */
export const collectiblesPart: FixturePart = {
  resources: [
    resource(TREE_MESH, template([])),
    resource(
      TREE_BASE,
      lootTemplate("W3Container", [{ name: "tree", tables: [TREE_LOOT_TABLE] }], {
        includes: [TREE_MESH],
      }),
    ),
    resource(TREE_WITH_GOLD, template([TREE_BASE])),
    resource(CHEST, template([])),
    resource(
      HANGING_HIVE,
      lootTemplate("CBeehiveEntity", [{ name: "hive", tables: [HIVE_LOOT_TABLE] }]),
    ),
    resource(
      STANDING_HIVE,
      lootTemplate("W3BeehiveStandingEntity", [{ name: "hive", tables: [HIVE_LOOT_TABLE] }]),
    ),
    resource(
      LOOT_LAYER,
      writeLayer([
        hollowTree,
        {
          className: "W3AnimatedContainer",
          guid: guid("3"),
          transform: at(44, 24, 1),
          template: CHEST,
        },
        hangingHive,
        {
          className: "W3BeehiveStandingEntity",
          guid: guid("4"),
          transform: at(-36, 66, 0),
          template: STANDING_HIVE,
        },
      ]),
    ),
    resource(
      WINTER_LAYER,
      writeLayer([
        { ...hangingHive, transform: at(-30, 60, 5) },
        {
          className: "W3BeehiveStandingEntity",
          guid: guid("6"),
          transform: at(-36, 66.1, 0),
          template: STANDING_HIVE,
        },
      ]),
    ),
    resource(
      HIDDEN_LAYER,
      writeLayer([
        {
          className: "CBeehiveEntity",
          guid: guid("5"),
          transform: at(-60, 90, 2),
          template: HANGING_HIVE,
        },
      ]),
    ),
    resource(
      "levels/fixture_land/fixture_land_lg.csv",
      new TextEncoder().encode("LayerGroupPath\r\nworld\\quest_states\\fixture_after\r\n"),
      { compression: 0 },
    ),
  ],
  textures: [],
  strings: [
    { id: 9000600, text: "Honeycomb", key: "item_name_honeycomb" },
    { id: 9000601, text: "Something may be stored inside.", key: "map_description_container" },
    {
      id: 9000602,
      text: "Two fixture roads meet here.<br><font color='#ffffff'>Travel</font> starts here.",
      key: "map_description_fixture_crossing",
    },
    { id: 9000603, text: "A place to travel from.", key: "map_description_roadsign" },
  ],
};

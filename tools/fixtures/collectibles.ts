import { HONEYCOMB_ICON } from "../extract/collectible-symbols.ts";
import { TEXTURE_FORMAT_DXT5 } from "../extract/textures.ts";
import type { FixturePart } from "./build.ts";
import { HIVE_LOOT_TABLE, TREE_LOOT_TABLE, lootTemplate } from "./loot.ts";
import { type FixtureEntity, writeLayer } from "./write-layer.ts";
import { writeResource } from "./write-resource.ts";
import type { TextureFixture } from "./write-texture-cache.ts";

const BUNDLE = "startup.bundle";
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
    imports: includes.map((path) => ({ path, className: TEMPLATE_CLASS, flags: 0 })),
    chunks: [{ className: TEMPLATE_CLASS, properties: [] }],
  });

const at = (x: number, y: number, z: number) => ({ position: { x, y, z } });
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

/** A 64 × 64 icon of the atlas's own drawing: a yellow square inside a transparent margin of one block. */
function honeycombIcon(): TextureFixture {
  const size = 64;
  const rgba = new Uint8Array(size * size * 4);
  for (let y = 4; y < size - 4; y++) {
    for (let x = 4; x < size - 4; x++) {
      rgba.set([255, 255, 0, 255], (y * size + x) * 4);
    }
  }
  return { path: HONEYCOMB_ICON, width: size, height: size, format: TEXTURE_FORMAT_DXT5, rgba };
}

/**
 * The collectibles of Fixture Land: a hollow tree, whose template includes the tree mesh
 * and its loot through another template, and a chest beside it that is no hollow tree; a hanging and a
 * standing beehive, each with the honeycomb table; a winter layer that repeats the hanging hive by its GUID and the
 * standing one with a new GUID 0.1 m from it; a hive in a
 * layer group that `fixture_land_lg.csv` hides at start; the honeycomb icon; and the texts
 * of the beehive's name, the container's description and the signpost's descriptions.
 */
export const collectiblesPart: FixturePart = {
  resources: [
    { bundle: BUNDLE, path: TREE_MESH, compression: 1, bytes: template([]) },
    {
      bundle: BUNDLE,
      path: TREE_BASE,
      compression: 1,
      bytes: lootTemplate("W3Container", [{ name: "tree", tables: [TREE_LOOT_TABLE] }], {
        includes: [TREE_MESH],
      }),
    },
    { bundle: BUNDLE, path: TREE_WITH_GOLD, compression: 1, bytes: template([TREE_BASE]) },
    { bundle: BUNDLE, path: CHEST, compression: 1, bytes: template([]) },
    {
      bundle: BUNDLE,
      path: HANGING_HIVE,
      compression: 1,
      bytes: lootTemplate("CBeehiveEntity", [{ name: "hive", tables: [HIVE_LOOT_TABLE] }]),
    },
    {
      bundle: BUNDLE,
      path: STANDING_HIVE,
      compression: 1,
      bytes: lootTemplate("W3BeehiveStandingEntity", [{ name: "hive", tables: [HIVE_LOOT_TABLE] }]),
    },
    {
      bundle: BUNDLE,
      path: LOOT_LAYER,
      compression: 1,
      bytes: writeLayer([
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
    },
    {
      bundle: BUNDLE,
      path: WINTER_LAYER,
      compression: 1,
      bytes: writeLayer([
        { ...hangingHive, transform: at(-30, 60, 5) },
        {
          className: "W3BeehiveStandingEntity",
          guid: guid("6"),
          transform: at(-36, 66.1, 0),
          template: STANDING_HIVE,
        },
      ]),
    },
    {
      bundle: BUNDLE,
      path: HIDDEN_LAYER,
      compression: 1,
      bytes: writeLayer([
        {
          className: "CBeehiveEntity",
          guid: guid("5"),
          transform: at(-60, 90, 2),
          template: HANGING_HIVE,
        },
      ]),
    },
    {
      bundle: BUNDLE,
      path: "levels/fixture_land/fixture_land_lg.csv",
      compression: 0,
      bytes: new TextEncoder().encode("LayerGroupPath\r\nworld\\quest_states\\fixture_after\r\n"),
    },
  ],
  textures: [honeycombIcon()],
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

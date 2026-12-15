import { expect, test } from "vitest";
import { parseResource } from "../../tools/extract/cr2w.ts";
import { definitionsOf, walkSpawnTree } from "../../tools/extract/spawn-tree.ts";
import {
  type FixtureChunk,
  optionalProp,
  prop,
  templateImport,
  writeResource,
} from "../../tools/fixtures/write-resource.ts";

const TREE = "fixtures/spawn/included.spawntree";
const SHOP = "fixtures/spawn/shop_armorer.w2ent";
const CROWD = "fixtures/spawn/crowd_armorer.w2ent";
const VARIANT = "fixtures/spawn/level_variant.w2ent";
const ORIGINAL = "fixtures/spawn/original.w2ent";

const definition = (
  parent: number,
  name: string,
  template: number,
  override?: boolean,
): FixtureChunk => ({
  className: "CEncounterCreatureDefinition",
  parent,
  properties: [
    prop("definitionName", "CName", name),
    prop("entityTemplate", "soft:CEntityTemplate", { import: template }),
    ...optionalProp("override", "Bool", override),
  ],
});

const entry = (parent: number, name: string): FixtureChunk => ({
  className: "CCreatureEntry",
  parent,
  properties: [prop("creatureDefinition", "CName", name)],
});

// The included tree defines and spawns `armorer` (the shop template) and `monster` (the original).
const tree = parseResource(
  writeResource({
    imports: [templateImport(SHOP), templateImport(ORIGINAL)],
    chunks: [
      {
        className: "CSpawnTree",
        properties: [
          prop("rootNode", "ptr:ISpawnTreeBaseNode", { chunk: 1 }),
          prop("creatureDefinition", "array:2,0,ptr:CEncounterCreatureDefinition", [
            { chunk: 4 },
            { chunk: 5 },
          ]),
        ],
      },
      {
        className: "CSpawnTreeParallelNode",
        parent: 0,
        properties: [
          prop("childNodes", "array:2,0,ptr:ISpawnTreeBaseNode", [{ chunk: 2 }, { chunk: 3 }]),
        ],
      },
      entry(1, "armorer"),
      entry(1, "monster"),
      definition(0, "armorer", 0),
      definition(0, "monster", 1),
    ],
  }),
  TREE,
);

// The encounter copies both names: `armorer` without `override` (a stale copy), `monster` with it.
const encounter = parseResource(
  writeResource({
    imports: [
      templateImport(CROWD),
      templateImport(VARIANT),
      { path: TREE, className: "CSpawnTree", flags: 0 },
    ],
    chunks: [
      { className: "CLayer", properties: [] },
      {
        className: "CEncounter",
        parent: 0,
        properties: [
          prop("spawnTree", "ptr:ISpawnTreeBaseNode", { chunk: 4 }),
          prop("creatureDefinition", "array:2,0,ptr:CEncounterCreatureDefinition", [
            { chunk: 2 },
            { chunk: 3 },
          ]),
        ],
      },
      definition(1, "armorer", 0),
      definition(1, "monster", 1, true),
      {
        className: "CSpawnTreeIncludeTreeNode",
        parent: 1,
        properties: [prop("spawnTree", "handle:CSpawnTree", { import: 2 })],
      },
    ],
  }),
  "levels/fixture/encounter.w2l",
);

const walk = () => {
  const own = definitionsOf(
    encounter,
    encounter.chunks.filter((chunk) => chunk.parent === 1),
    undefined,
  );
  return walkSpawnTree(
    (path) => (path === TREE ? tree : undefined),
    encounter,
    4,
    own,
    () => true,
  );
};

test("an encounter's copy of an included tree's definition replaces it only when it sets override", () => {
  const spawned = walk().creatures.map(({ name, definition: { template, spawnTree } }) => ({
    name,
    template,
    spawnTree,
  }));
  expect(spawned).toEqual([
    { name: "armorer", template: SHOP, spawnTree: TREE },
    { name: "monster", template: VARIANT, spawnTree: undefined },
  ]);
});

test("an encounter's copy that the included tree's definition shadows spawns nothing", () => {
  expect(walk().unnamed).toEqual([]);
});

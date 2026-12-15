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

const include = (parent: number, index: number): FixtureChunk => ({
  className: "CSpawnTreeIncludeTreeNode",
  parent,
  properties: [prop("spawnTree", "handle:CSpawnTree", { import: index })],
});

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
      include(1, 2),
    ],
  }),
  "levels/fixture/encounter.w2l",
);

const walk = (wanted: (template: string) => boolean = () => true) => {
  const own = definitionsOf(
    encounter,
    encounter.chunks.filter((chunk) => chunk.parent === 1),
    undefined,
  );
  return walkSpawnTree((path) => (path === TREE ? tree : undefined), encounter, 4, own, wanted);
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

test("neither displaced definition becomes an unused spawn when only its template matches", () => {
  expect(walk((template) => template === CROWD || template === ORIGINAL)).toEqual({
    creatures: [],
    unnamed: [],
  });
});

test("a nested override stays on its branch and an encounter override crosses a tree missing the name", () => {
  const middle = parseResource(
    writeResource({
      imports: [templateImport(VARIANT), { path: TREE, className: "CSpawnTree", flags: 0 }],
      chunks: [
        {
          className: "CSpawnTree",
          properties: [
            prop("rootNode", "ptr:ISpawnTreeBaseNode", { chunk: 1 }),
            prop("creatureDefinition", "array:2,0,ptr:CEncounterCreatureDefinition", [
              { chunk: 2 },
            ]),
          ],
        },
        include(0, 1),
        definition(0, "armorer", 0, true),
      ],
    }),
    "fixtures/spawn/middle.spawntree",
  );
  const phase = (name: string, child: number): FixtureChunk => ({
    className: "CSpawnTreeQuestPhase",
    parent: 2,
    properties: [
      prop("nodeName", "CName", name),
      prop("childNodes", "array:2,0,ptr:ISpawnTreeBaseNode", [{ chunk: child }]),
    ],
  });
  const layer = parseResource(
    writeResource({
      imports: [...encounter.imports, { path: middle.file, className: "CSpawnTree", flags: 0 }],
      chunks: [
        { className: "CLayer", properties: [] },
        {
          className: "CEncounter",
          parent: 0,
          properties: [
            prop("spawnTree", "ptr:ISpawnTreeBaseNode", { chunk: 2 }),
            prop("creatureDefinition", "array:2,0,ptr:CEncounterCreatureDefinition", [
              { chunk: 9 },
              { chunk: 10 },
              { chunk: 11 },
            ]),
          ],
        },
        {
          className: "CSpawnTreeQuestNode",
          parent: 1,
          properties: [
            prop("spawnPhases", "array:2,0,ptr:CSpawnTreeQuestPhase", [
              { chunk: 3 },
              { chunk: 4 },
              { chunk: 5 },
            ]),
          ],
        },
        phase("nested", 6),
        phase("direct", 7),
        phase("local", 8),
        include(3, 3),
        include(4, 2),
        entry(5, "armorer"),
        definition(1, "armorer", 0, false),
        definition(1, "monster", 1, true),
        definition(1, "unused", 0, true),
      ],
    }),
    "levels/fixture/branches.w2l",
  );
  const trees = new Map([
    [TREE, tree],
    [middle.file, middle],
  ]);
  const own = definitionsOf(layer, layer.chunks, undefined);
  const result = walkSpawnTree(
    (path) => trees.get(path),
    layer,
    2,
    own,
    () => true,
  );
  const nested = [{ _tag: "EncounterPhase", phase: "nested", first: true }];
  const direct = [{ _tag: "EncounterPhase", phase: "direct", first: false }];
  const local = [{ _tag: "EncounterPhase", phase: "local", first: false }];
  expect(
    result.creatures.map(({ name, definition, occurrences }) => [
      name,
      definition.template,
      definition.spawnTree,
      occurrences.map((entry) => entry.conditions),
    ]),
  ).toEqual([
    ["armorer", CROWD, undefined, [local]],
    ["armorer", SHOP, TREE, [direct]],
    ["armorer", VARIANT, middle.file, [nested]],
    ["monster", VARIANT, undefined, [nested, direct]],
  ]);
  expect(result.unnamed).toEqual([{ name: "unused", definition: own.get("unused") }]);
});

import { Schema } from "effect";
import { expect, test } from "vitest";
import { contentsOf, lootIndex } from "../../src/data/loot-contents.ts";
import { ContainersFile, LootFile } from "../../src/data/schema.ts";

const layer = { bundle: "fixture", depotPath: "fixture.w2l", contentHash: "0000000000000000" };
const qty = (min: number, max = min) => ({ min, max });
const entry = (
  item: string,
  quantity: { min: number; max: number },
  tag: "Guaranteed" | "Pool" = "Pool",
) => ({
  item,
  quantity,
  odds: { _tag: tag },
});
const table = (id: string, rolls: number, entries: ReadonlyArray<ReturnType<typeof entry>>) => ({
  id,
  entries,
  rolls: qty(rolls),
  source: 0,
});
const loot = Schema.decodeSync(LootFile)({
  files: [layer],
  items: ["gold", "sword", "card"].map((id) => ({
    id,
    nameStringId: "1",
    category: "alchemy_ingredient",
    quality: 1,
    quest: false,
  })),
  tables: [
    // The game's Gwent card tables: no rolls and one entry of 0 Orens.
    table("cards", 0, [entry("gold", qty(0))]),
    table("real", 1, [entry("sword", qty(1)), entry("gold", qty(10, 30))]),
    table("free", 1, [entry("card", qty(0), "Guaranteed"), entry("sword", qty(1), "Guaranteed")]),
  ],
  details: [],
  quests: [],
});
const containers = Schema.decodeSync(ContainersFile)({
  region: "fixture-land",
  layers: [layer],
  templates: [
    {
      path: "fixture.w2ent",
      params: [{ alwaysPresent: true, tables: [{ table: "cards" }, { table: "real" }] }],
    },
    { path: "other.w2ent", params: [{ alwaysPresent: true, tables: [{ table: "free" }] }] },
  ],
  floors: [],
  containers: ["fixture_a", "fixture_b"].map((name, template) => ({
    className: "W3AnimatedContainer",
    id: `fixture-land/W3AnimatedContainer/${name}`,
    kind: "chest",
    position: { x: 0, y: 0, z: 0 },
    source: { layer: 0, chunk: 0 },
    template,
  })),
});
const contents = (index: number) =>
  contentsOf(
    { file: containers, container: containers.containers[index]! },
    lootIndex(loot).tables,
  );

test("a pool that rolls 0 times and an entry of 0 never reach a container's contents", () => {
  const { pools, guaranteed, possible } = contentsOf(
    { file: containers, container: containers.containers[0]! },
    lootIndex(loot).tables,
  );
  // The 0-roll table's only entry is gone with its group; the other table's pool stays whole.
  expect(pools.map((pool) => pool.entries.map(({ item }) => item))).toEqual([["sword", "gold"]]);
  expect(guaranteed).toEqual([]);
  expect(possible).toEqual([]);
  // A guaranteed entry of 0 goes too; the one that gives something stays.
  expect(contents(1).guaranteed.map(({ item }) => item)).toEqual(["sword"]);
});

test("what a quest puts in a container is grouped by quest, apart from the template's loot", () => {
  const quest = "A0000000-00000000-00000000-00000001";
  const placedLoot = Schema.decodeSync(LootFile)({
    ...Schema.encodeSync(LootFile)(loot),
    tables: [
      ...Schema.encodeSync(LootFile)(loot).tables,
      {
        ...table("placed a", 1, [entry("sword", qty(1), "Guaranteed")]),
        placed: true,
        giver: { _tag: "Quest", quest },
      },
      {
        ...table("placed b", 1, [entry("gold", qty(5), "Guaranteed")]),
        placed: true,
        giver: { _tag: "Quest" },
      },
      {
        ...table("placed c", 1, [entry("card", qty(1), "Guaranteed")]),
        placed: true,
        giver: { _tag: "Quest" },
      },
    ],
  });
  const file = Schema.decodeSync(ContainersFile)({
    ...Schema.encodeSync(ContainersFile)(containers),
    containers: Schema.encodeSync(ContainersFile)(containers).containers.map((each, at) =>
      at === 1 ? { ...each, placed: ["placed a", "placed b", "placed c"] } : each,
    ),
  });
  const { placed, guaranteed } = contentsOf(
    { file, container: file.containers[1]! },
    lootIndex(placedLoot).tables,
  );
  // Tables that name no quest share one group.
  expect(placed.map((group) => [group.quest, group.entries.map(({ item }) => item)])).toEqual([
    [quest, ["sword"]],
    [undefined, ["gold", "card"]],
  ]);
  expect(guaranteed.map(({ item }) => item)).toEqual(["sword"]);
});

test("a zero-chance reference and an empty quest group leave the other draws intact", () => {
  const file = Schema.decodeSync(ContainersFile)({
    ...Schema.encodeSync(ContainersFile)(containers),
    templates: [
      {
        path: "fixture",
        params: [
          {
            alwaysPresent: true,
            tables: [
              { table: "real", chance: 0 },
              { table: "real", chance: 50 },
              { table: "free" },
            ],
          },
        ],
      },
    ],
    containers: [
      { ...Schema.encodeSync(ContainersFile)(containers).containers[0]!, placed: ["cards"] },
    ],
  });
  const result = contentsOf({ file, container: file.containers[0]! }, lootIndex(loot).tables);
  expect(result.pools.map(({ rolls, entries }) => [rolls, entries.map((e) => e.item)])).toEqual([
    [qty(0, 1), ["sword", "gold"]],
  ]);
  expect(result.guaranteed.map((e) => e.item)).toEqual(["sword"]);
  expect(result.placed).toEqual([]);
});

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { type Game, gamePaths, openGame } from "../../tools/extract/game.ts";
import {
  type LayerEntity,
  readLayer,
  scanLayers,
  worldLayers,
} from "../../tools/extract/layers.ts";
import { vectorOf } from "../../tools/extract/stored-fields.ts";
import { writeBundle } from "../../tools/fixtures/write-bundle.ts";
import { type Triple, writeLayer } from "../../tools/fixtures/write-layer.ts";
import { caught, tempDir } from "./helpers.ts";

const CAVE = "C0000000-00000000-00000000-00000001";
const HUT = "A0000000-00000000-00000000-00000001";
const TRIGGER = "F0000000-00000000-00000000-000000FF";
const SQUARE: ReadonlyArray<Triple> = [
  [-0.5, -0.5, 0],
  [0.5, -0.5, 0],
  [0.5, 0.5, 0],
  [-0.5, 0.5, 0],
];
const xyz = (x: number, y: number, z: number) => ({ x, y, z });

const LAYER = writeLayer([
  { className: "CEntity" },
  {
    className: "CR4InteriorAreaEntity",
    guid: CAVE,
    tags: ["fx_cave", "Cave Entrance"],
    transform: {
      position: xyz(-80, -100, -5),
      rotation: { roll: 1, pitch: 2, yaw: 90 },
      scale: xyz(20, 30, 5),
    },
    texture: "fixture_cave",
    areas: [
      {
        name: "InteriorTrigger",
        guid: TRIGGER,
        transform: { scale: xyz(2, 2, 2) },
        localPoints: SQUARE,
        worldPoints: [
          [-50, -120, -5],
          [-50, -80, -5],
          [-110, -80, -5],
          [-110, -120, -5],
        ],
        boundingBox: { min: [-110, -120, -5], max: [-50, -80, 5] },
        height: 1,
      },
    ],
  },
  {
    className: "CEntity",
    guid: HUT,
    transform: { position: xyz(-180, -80, 10) },
    template: "fixtures/buildings/hut_interior.w2ent",
  },
  // No tags, stored as the game stores them on 1,089 entities: the single byte 80, a signed count of 0.
  { className: "CGameplayEntity", tags: { raw: Uint8Array.of(0x80) } },
]);
const EMPTY = writeLayer([]);

function gameWith(files: Readonly<Record<string, Uint8Array>>): Game {
  const root = tempDir("atlas-layers-");
  const bundles = gamePaths(root).bundles;
  mkdirSync(bundles, { recursive: true });
  writeFileSync(
    join(bundles, "world.bundle"),
    writeBundle(
      Object.entries(files).map(([path, bytes]) => ({ path, bytes, compression: 1 as const })),
    ),
  );
  return openGame(root);
}

test("worldLayers takes the layers under levels/<dir>/, wherever that segment is", () => {
  const game = gameWith({
    "levels/fixture_land/caves/cave.w2l": LAYER,
    "dlc/ep1/levels/fixture_land/extra.w2l": EMPTY,
    "levels/fixture_land_winter/snow.w2l": EMPTY,
    "levels/other/else.w2l": EMPTY,
    "sublevels/fixture_land/not_a_level.w2l": EMPTY,
    "levels/fixture_land/notes.txt": new Uint8Array([1]),
  });
  const paths = (dirs: ReadonlyArray<string>): ReadonlyArray<string> =>
    worldLayers(game, dirs).map((layer) => layer.entry.path);
  expect(paths(["fixture_land"])).toEqual([
    "dlc/ep1/levels/fixture_land/extra.w2l",
    "levels/fixture_land/caves/cave.w2l",
  ]);
  expect(paths(["fixture_land", "fixture_land_winter"])).toEqual([
    "dlc/ep1/levels/fixture_land/extra.w2l",
    "levels/fixture_land/caves/cave.w2l",
    "levels/fixture_land_winter/snow.w2l",
  ]);
  expect(paths(["nowhere"])).toEqual([]);
  game.close();
});

test("readLayer returns the placed entities with defaults, stored values and their components", () => {
  const game = gameWith({ "levels/fixture_land/caves/cave.w2l": LAYER });
  const [layer] = worldLayers(game, ["fixture_land"]);
  const [bare, cave, hut, lamp, ...rest] = readLayer(game, layer!);
  expect(rest).toEqual([]);
  expect(bare).toMatchObject({
    layer: "levels/fixture_land/caves/cave.w2l",
    bundle: "world.bundle",
    chunk: 1,
    className: "CEntity",
    guid: "",
    tags: [],
    transform: {
      position: { x: 0, y: 0, z: 0 },
      rotation: { roll: 0, pitch: 0, yaw: 0 },
      scale: { x: 1, y: 1, z: 1 },
    },
    components: [],
  });
  expect(bare!.template).toBeUndefined();
  expect(cave).toMatchObject({
    chunk: 2,
    className: "CR4InteriorAreaEntity",
    guid: CAVE,
    tags: ["fx_cave", "Cave Entrance"],
    transform: {
      position: { x: -80, y: -100, z: -5 },
      rotation: { roll: 1, pitch: 2, yaw: 90 },
      scale: { x: 20, y: 30, z: 5 },
    },
  });
  expect(cave!.properties["texture"]).toBe("fixture_cave");
  expect(
    cave!.components.map((component) => [component.index, component.className, component.parent]),
  ).toEqual([[3, "CR4InteriorAreaComponent", 2]]);
  const area = cave!.components[0]!.properties;
  expect([area["name"], area["guid"], area["height"]]).toEqual(["InteriorTrigger", TRIGGER, 1]);
  const points = area["worldPoints"];
  expect(Array.isArray(points) ? points.map(vectorOf) : points).toEqual([
    { x: -50, y: -120, z: -5 },
    { x: -50, y: -80, z: -5 },
    { x: -110, y: -80, z: -5 },
    { x: -110, y: -120, z: -5 },
  ]);
  expect(hut).toMatchObject({
    chunk: 4,
    guid: HUT,
    template: "fixtures/buildings/hut_interior.w2ent",
    transform: { position: { x: -180, y: -80, z: 10 }, scale: { x: 1, y: 1, z: 1 } },
  });
  expect(lamp).toMatchObject({ chunk: 5, className: "CGameplayEntity", tags: [] });
  game.close();
});

test("scanLayers reads each layer once and hands it to every visitor in path order", () => {
  const game = gameWith({
    "levels/fixture_land/caves/cave.w2l": LAYER,
    "levels/fixture_land/a_empty.w2l": EMPTY,
    "levels/other/else.w2l": LAYER,
  });
  const seen: Array<string> = [];
  const counts: Array<number> = [];
  const count = scanLayers(
    game,
    ["fixture_land"],
    [
      (entities, layer) => seen.push(`${layer.entry.path}:${entities.length}`),
      (entities: ReadonlyArray<LayerEntity>) => counts.push(entities.length),
    ],
  );
  expect(count).toBe(2);
  expect(seen).toEqual([
    "levels/fixture_land/a_empty.w2l:0",
    "levels/fixture_land/caves/cave.w2l:4",
  ]);
  expect(counts).toEqual([0, 4]);
  game.close();
});

test("a truncated layer stops the scan with the layer named", () => {
  const game = gameWith({ "levels/fixture_land/broken.w2l": LAYER.subarray(0, 40) });
  expect(caught(() => scanLayers(game, ["fixture_land"], []))).toMatchObject({
    _tag: "CorruptInput",
    file: "levels/fixture_land/broken.w2l",
  });
  game.close();
});

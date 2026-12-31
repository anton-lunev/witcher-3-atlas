import { Schema } from "effect";
import { expect, test } from "vitest";
import { ContainersFile } from "../../src/data/schema.ts";
import { plansOf } from "../../src/interiors/plans.ts";
import { sceneLoot } from "../../src/interiors/scene-loot.ts";
import { mineChestFloor, sceneContainers } from "../../src/interiors/scene-mine.ts";
import { feature, FIXTURE_INTERIORS, index } from "../builders.ts";

test("a 3D cutaway shows a linked site's loot on its actual floor and keeps its map identity", () => {
  const treasure = feature("hunt", "TreasureHuntMappin", -81, -99, { z: 11 });
  const other = feature("other", "TreasureHuntMappin");
  const sites = [treasure, other];
  const chest = {
    id: "fixture-land/W3AnimatedContainer/chest",
    className: "W3AnimatedContainer",
    kind: "chest",
    position: { x: -80, y: -100, z: 0 },
    template: 0,
    pins: [treasure.id],
    floor: 0,
    source: { layer: 0, chunk: 0 },
  } as const;
  const file = Schema.decodeSync(ContainersFile)({
    region: "fixture-land",
    layers: [{ bundle: "fixture", depotPath: "fixture.w2l", contentHash: "0000000000000000" }],
    templates: [{ path: "chest.w2ent", params: [] }],
    floors: [{ interior: "cave", floor: "cave.t" }],
    containers: [chest],
  });
  const plans = plansOf(index(FIXTURE_INTERIORS));
  const cave = plans.find(({ id }) => id === "cave")!;
  const house = plans.find(({ id }) => id === "house")!;
  expect(sceneLoot(sites, file, cave)).toEqual([
    { ...treasure, position: chest.position, floorId: "cave.t" },
    other,
  ]);
  for (const plan of [house, undefined]) {
    expect(sceneLoot(sites, file, plan)).toEqual([{ ...treasure, floorId: "cave.t" }, other]);
  }
  const wrongFloor = { ...treasure, floorId: house.floors[0]!.id };
  expect(sceneLoot([wrongFloor], file, undefined)[0]?.floorId).toBe("cave.t");
  expect(treasure.floorId).toBeUndefined();
});

test("the mine and brickmakers’ cave keep separate chests in 3D even where their triggers overlap", () => {
  const floors = [
    "F39A40A6-4E077F3F-8FF4128D-C4E17796",
    "AB3894C4-4F876688-A2FFFC8B-722E7575",
    "EA0E0FC8-4AE3D400-10FA9AAE-803F6FC1",
  ].map((interior) => ({ interior, floor: interior + ".61A9E9EF-452F6EE7-5855D2A4-7F117EF2" }));
  const placements = [
    "67D09069-4EC700B5-B0FA77A4-F5F87484",
    "9C8B7F81-4EB7ADE4-7C8909A0-532A9E81",
    "unrelated",
  ];
  const file = Schema.decodeSync(ContainersFile)({
    region: "velen-novigrad",
    layers: [{ bundle: "fixture", depotPath: "fixture.w2l", contentHash: "0000000000000000" }],
    templates: [{ path: "chest.w2ent", params: [] }],
    floors,
    containers: placements.map((key, chunk) => ({
      id: "velen-novigrad/W3AnimatedContainer/" + key,
      className: "W3AnimatedContainer",
      kind: "chest",
      position: { x: 0, y: 0, z: 0 },
      template: 0,
      floor: 0,
      source: { layer: 0, chunk },
    })),
  });
  const scene = sceneContainers(file);
  expect(scene.containers.map((c) => c.floor)).toEqual([1, 2, 0]);
  for (const c of scene.containers)
    expect(mineChestFloor(c.id, file.floors[0]!.floor)).toBe(file.floors[c.floor!]!.floor);
  expect(file.containers.map((c) => c.floor)).toEqual([0, 0, 0]);
});

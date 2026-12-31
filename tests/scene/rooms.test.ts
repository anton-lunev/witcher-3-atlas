import { expect, test } from "vitest";
import { findPlan, indoorAt, levelFloors, plansOf } from "../../src/interiors/plans.ts";
import { hasFloorGeometryOnly } from "../../src/interiors/scene-geometry.ts";
import { withRoomGeometry } from "../../src/interiors/scene-rooms.ts";
import { cavePiece, floor, index, interior, rect } from "../builders.ts";

const piece = (id: string, z: number, picture = false) =>
  floor(
    id,
    "tower_1",
    { x: 0, y: 0 },
    0,
    rect(-8, -8, 8, 8),
    z,
    z + 3,
    picture ? [128, 128] : undefined,
  );

test("verified geometry opens the right storey without changing the original 2D index", () => {
  const source = index([
    interior("tower", [
      piece("tower.lower", -5),
      piece("tower.middle", 0),
      piece("tower.top", 5, true),
    ]),
  ]);
  const original = plansOf(source)[0]!;
  const [lower, middle, top] = original.floors;
  const scene = withRoomGeometry(source, new Set(["tower.middle"]));
  const plan = findPlan(scene, middle!.id)!;
  expect(levelFloors(plan)).toEqual(["tower.middle", "tower.top"]);
  expect(hasFloorGeometryOnly(plan.levels[0]![0]!)).toBe(true);
  expect(indoorAt(scene, middle!.id)).toMatchObject({ level: 0, number: 2 });
  expect(indoorAt(scene, top!.id)).toMatchObject({ level: 1, number: 3 });
  expect(indoorAt(scene, lower!.id)?.level).toBeUndefined();
  expect(indoorAt(source, middle!.id)?.level).toBeUndefined();
  expect(levelFloors(original)).toEqual(["tower.top"]);
  expect(middle!.image).toBeUndefined();
});

test("geometry cannot merge separate triggers or enable a room with an inferred footprint", () => {
  const source = index([
    cavePiece("one", piece("one.floor", 0)),
    cavePiece("two", piece("two.floor", 0, true)),
    {
      ...cavePiece("three", piece("three.floor", 0)),
      evidence: { placement: "entity-position", footprint: "computed", entrances: "position" },
    },
  ]);
  expect(withRoomGeometry(source, new Set())).toBe(source);
  const scene = withRoomGeometry(source, new Set(["one.floor", "three.floor"]));
  expect(plansOf(scene).map((plan) => [plan.id, levelFloors(plan)])).toEqual([
    ["one", ["one.floor"]],
    ["two", ["two.floor"]],
    ["three", []],
  ]);
});

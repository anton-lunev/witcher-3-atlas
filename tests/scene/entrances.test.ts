import { Schema } from "effect";
import { expect, test } from "vitest";
import { FloorId, InteriorIndex } from "../../src/data/schema.ts";
import { entranceFloors } from "../../src/interiors/model.ts";
import { findPlan } from "../../src/interiors/plans.ts";
import { sceneEntrances } from "../../src/interiors/scene-entrances.ts";
import { sceneMouths } from "../../src/interiors/scene-mouths.ts";
import { isVisible } from "../../src/map/filters.ts";
import { cavePiece, entrance, floor, rect } from "../builders.ts";

const lynx = "E03208B2-41104BFE-A0FAFC9B-7385159A.61A9E9EF-452F6EE7-5855D2A4-7F117EF2";
const piece = floor(
  lynx,
  "novigrad_lynx_dungeon_08",
  { x: 445, y: 2256 },
  0,
  rect(414, 2234, 475, 2277),
  0,
  21,
  [654, 654],
);
const index = Schema.decodeSync(InteriorIndex);

test("the Temple Isle entrance selects the Lynx plan and follows the exploration filters", () => {
  const source = index({ region: "velen-novigrad", interiors: [cavePiece("lynx", piece)] });
  const result = sceneEntrances([], source);
  const pin = result.features![0]!;
  expect(pin.id).toEqual("velen-novigrad/Entrance/lynx_dungeon_entrance");
  expect(pin.floorId).toBeUndefined();
  expect(entranceFloors(result.index!).get(pin.id)).toBe(lynx);
  const plan = findPlan(result.index!, Schema.decodeSync(FloorId)(lynx));
  expect(plan?.entrances.map(({ featureId }) => featureId)).toEqual([pin.id]);
  expect(isVisible(pin, { hiddenCategories: ["exploration"], hiddenExpansions: [] })).toBe(false);
  expect(isVisible(pin, { hiddenCategories: [], hiddenExpansions: [] })).toBe(true);
  expect(entranceFloors(source).size).toBe(0);
});

test("existing entrances, missing pictures and other regions keep their original records", () => {
  for (const source of [
    index({
      region: "velen-novigrad",
      interiors: [cavePiece("lynx", piece, [entrance("original", lynx, "inside", 0)])],
    }),
    index({
      region: "velen-novigrad",
      interiors: [cavePiece("lynx", floor(lynx, "", piece.centre, 0, piece.footprint, 0, 21))],
    }),
    index({ region: "other-land", interiors: [cavePiece("lynx", piece)] }),
  ]) {
    const result = sceneEntrances([], source);
    expect(result.features).toEqual([]);
    expect(result.index).toBe(source);
  }
});

test("the well shaft reaches the cave below its surface opening", () => {
  const well = sceneMouths["white-orchard"]![0]!;
  const shaft = floor(
    well.floorId,
    "prologue_well_cave_01",
    { x: 35, y: -255 },
    0,
    rect(20, -280, 50, -230),
    -7,
    8.6,
    [512, 512],
  );
  const source = index({ region: "white-orchard", interiors: [cavePiece("well", shaft)] });
  const result = sceneEntrances([], source);
  expect(result.index?.interiors[0]?.entrances[0]?.link).toBe("nearest");
  expect(entranceFloors(result.index!).get(result.features![0]!.id)).toBe(well.floorId);
});

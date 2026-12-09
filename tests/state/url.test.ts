import { expect, test } from "vitest";
import { cameraOf, parseRegionSearch } from "../../src/state/url.ts";

const EMPTY = {
  x: undefined,
  y: undefined,
  res: undefined,
  layer: undefined,
  sel: undefined,
  floor: undefined,
  quest: undefined,
};

test("valid fields are kept and every key is always present", () => {
  expect(parseRegionSearch({ x: 100, y: -50.5, res: 0.5, layer: "outdoor" })).toEqual({
    x: 100,
    y: -50.5,
    res: 0.5,
    layer: "outdoor",
  });
  expect(parseRegionSearch({})).toEqual(EMPTY);
  expect(Object.keys(parseRegionSearch({})).sort()).toEqual([
    "floor",
    "layer",
    "quest",
    "res",
    "sel",
    "x",
    "y",
  ]);
});

test("each invalid field is dropped on its own", () => {
  expect(parseRegionSearch({ x: 100, y: 50, res: 0.5, layer: "satellite" })).toEqual({
    x: 100,
    y: 50,
    res: 0.5,
    layer: undefined,
  });
  expect(parseRegionSearch({ x: "east", y: 50, res: 0, layer: "regional" })).toEqual({
    x: undefined,
    y: 50,
    res: undefined,
    layer: "regional",
  });
  expect(parseRegionSearch({ x: Number.NaN, y: Number.POSITIVE_INFINITY, res: -1 })).toEqual(EMPTY);
  expect(parseRegionSearch({ x: null, y: [1], res: {}, layer: 3, extra: "kept out" })).toEqual(
    EMPTY,
  );
});

test("a camera needs all three numbers", () => {
  expect(cameraOf({ ...EMPTY, x: 1, y: 2, res: 3 })).toEqual({ x: 1, y: 2, res: 3 });
  expect(cameraOf({ ...EMPTY, x: 1, y: 2, layer: "outdoor" })).toBeUndefined();
  expect(cameraOf(EMPTY)).toBeUndefined();
});

test("a selection and a floor are kept when they are strings", () => {
  expect(
    parseRegionSearch({ sel: "fixture-land/RoadSign/fixture_crossing", floor: "cave.t" }),
  ).toEqual({ ...EMPTY, sel: "fixture-land/RoadSign/fixture_crossing", floor: "cave.t" });
  expect(parseRegionSearch({ sel: 5, floor: ["cave.t"] })).toEqual(EMPTY);
  expect(parseRegionSearch({ x: 1, y: 2, res: 3, floor: "cave.t" })).toEqual({
    ...EMPTY,
    x: 1,
    y: 2,
    res: 3,
    floor: "cave.t",
  });
});

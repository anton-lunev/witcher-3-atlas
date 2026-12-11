import { Schema } from "effect";
import { expect, test } from "vitest";
import { FeatureId, QuestId } from "../../src/data/schema.ts";
import { cameraOf, oneSelection, parseRegionSearch } from "../../src/state/url.ts";

const EMPTY = {
  x: undefined,
  y: undefined,
  res: undefined,
  layer: undefined,
  sel: undefined,
  floor: undefined,
  quest: undefined,
  start: undefined,
  card: undefined,
};

test("valid fields are kept, every key is always present, and the retired layer is dropped", () => {
  const parsed = parseRegionSearch({ x: 100, y: -50.5, res: 0.5, layer: "outdoor" });
  expect(parsed).toEqual({ x: 100, y: -50.5, res: 0.5 });
  expect(parsed.layer).toBeUndefined();
  expect(parseRegionSearch({})).toEqual(EMPTY);
  expect(Object.keys(parseRegionSearch({})).sort()).toEqual([
    "card",
    "floor",
    "layer",
    "quest",
    "res",
    "sel",
    "start",
    "x",
    "y",
  ]);
});

test("a chosen Gwent card is kept by its ID, and anything else is dropped", () => {
  expect(parseRegionSearch({ card: "fixture_hero" }).card).toBe("fixture_hero");
  expect(parseRegionSearch({ card: 7 }).card).toBeUndefined();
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
  });
  expect(parseRegionSearch({ x: Number.NaN, y: Number.POSITIVE_INFINITY, res: -1 })).toEqual(EMPTY);
  expect(parseRegionSearch({ x: null, y: [1], res: {}, layer: 3, extra: "kept out" })).toEqual(
    EMPTY,
  );
});

test("a pin and a quest start are never selected together", () => {
  const sel = Schema.decodeSync(FeatureId)("fixture-land/Harbor/h");
  const start = Schema.decodeSync(QuestId)("q1");
  expect(oneSelection({ sel })).toEqual({ sel, start: undefined });
  expect(oneSelection({ start })).toEqual({ start, sel: undefined });
  expect(oneSelection({ quest: start })).toEqual({ quest: start });
});

test("a camera needs all three numbers", () => {
  expect(cameraOf({ ...EMPTY, x: 1, y: 2, res: 3 })).toEqual({ x: 1, y: 2, res: 3 });
  expect(cameraOf({ ...EMPTY, x: 1, y: 2 })).toBeUndefined();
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

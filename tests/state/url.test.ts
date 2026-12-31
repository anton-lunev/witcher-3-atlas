import { Schema } from "effect";
import { expect, test } from "vitest";
import { FeatureId, QuestId, StringId } from "../../src/data/schema.ts";
import {
  cameraOf,
  itemOf,
  itemParam,
  itemsOf,
  oneSelection,
  parseRegionSearch,
} from "../../src/state/url.ts";

const EMPTY = {
  x: undefined,
  y: undefined,
  res: undefined,
  tilt: undefined,
  turn: undefined,
  layer: undefined,
  sel: undefined,
  floor: undefined,
  quest: undefined,
  start: undefined,
  item: undefined,
  items: undefined,
  monster: undefined,
  entity: undefined,
};

test("valid fields are kept, every key is always present, and the retired layer is dropped", () => {
  const parsed = parseRegionSearch({ x: 100, y: -50.5, res: 0.5, layer: "outdoor" });
  expect(parsed).toStrictEqual({ ...EMPTY, x: 100, y: -50.5, res: 0.5 });
  expect(parseRegionSearch({})).toStrictEqual(EMPTY);
});

test("a monster view keeps its entry GUID in the URL", () => {
  const monster = "BE570000-00000000-00000000-00000001";
  expect(parseRegionSearch({ monster }).monster).toBe(monster);
  expect(parseRegionSearch({ entity: "bestiary/fixture-wolf" }).entity).toBe(
    "bestiary/fixture-wolf",
  );
  expect(parseRegionSearch({ entity: [monster] }).entity).toBeUndefined();
  expect(parseRegionSearch({ entity: "bestiary/../wolf" }).entity).toBeUndefined();
  expect(parseRegionSearch({ monster: [monster] }).monster).toBeUndefined();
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
  expect(oneSelection({ sel })).toStrictEqual({ sel, start: undefined });
  expect(oneSelection({ start })).toStrictEqual({ start, sel: undefined });
  expect(oneSelection({ quest: start })).toEqual({ quest: start });
});

test("an item is its name's string ID, written bare", () => {
  expect(itemOf(parseRegionSearch({ item: 1077 }))).toBe("1077");
  expect(itemParam(Schema.decodeSync(StringId)("1077"))).toBe(1077);
  expect(parseRegionSearch({ item: "swallow" }).item).toBeUndefined();
  expect(parseRegionSearch({ item: -1 }).item).toBeUndefined();
});

test("Show on map's items are a list of 1 to 100 name IDs", () => {
  expect(itemsOf(parseRegionSearch({ items: [1077, 1078] }))).toEqual(["1077", "1078"]);
  expect(parseRegionSearch({ items: [] }).items).toBeUndefined();
  expect(parseRegionSearch({ items: [1, -2] }).items).toBeUndefined();
  expect(parseRegionSearch({ items: Array.from({ length: 101 }, (_, at) => at) }).items).toBe(
    undefined,
  );
});

test("a 3D view needs its tilt, and its turn is kept from 0 up to 360 with north left out", () => {
  const view = (input: Record<string, unknown>) => {
    const { tilt, turn } = parseRegionSearch(input);
    return { tilt, turn };
  };
  expect(view({ tilt: 50, turn: 30 })).toEqual({ tilt: 50, turn: 30 });
  expect(view({ tilt: 0 })).toEqual({ tilt: 0, turn: undefined });
  expect(view({ tilt: 50, turn: 360 })).toEqual({ tilt: 50, turn: undefined });
  expect(view({ tilt: 50, turn: -90 })).toEqual({ tilt: 50, turn: 270 });
  expect(view({ tilt: 50, turn: "west" })).toEqual({ tilt: 50, turn: undefined });
  for (const tilt of [undefined, -1, 89, "50"])
    expect(view({ tilt, turn: 30 })).toEqual({ tilt: undefined, turn: undefined });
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

import { Schema } from "effect";
import { expect, test } from "vitest";
import { InteriorIndex } from "../../src/data/schema.ts";
import type { Picture } from "../../tools/extract/plan-levels.ts";
import { variantKey, variantTwins } from "../../tools/extract/variant-twins.ts";
import { floor, interior, rect } from "../builders.ts";

// A 96 × 96 px picture whose drawn pixels are those `inside` picks, by offset from the centre in
// pixels with `a` right and `b` up.
function picture(inside: (a: number, b: number) => boolean): Picture {
  const size = 96;
  const rgba = new Uint8Array(size * size * 4);
  for (let v = 0; v < size; v += 1) {
    for (let u = 0; u < size; u += 1) {
      if (inside(u + 0.5 - size / 2, -(v + 0.5 - size / 2))) rgba[(v * size + u) * 4 + 3] = 255;
    }
  }
  return { width: size, height: size, rgba };
}

// At 0.125 m per pixel the room is 8 m × 6 m, 64 × 48 px: one picture draws it, the other draws a
// smaller room in its upper corner, as `bob_house_rich_05_a_corner_2v_3f` does.
const ROOM = rect(-4, -3, 4, 3);
const fills = picture((a, b) => Math.abs(a) < 32 && Math.abs(b) < 24);
const corner = picture((a, b) => a > 0 && a < 32 && b > 4 && b < 24);
const PICTURES: ReadonlyMap<string, Picture> = new Map([
  ["house_05_1v_2f", fills],
  ["house_05_2v_2f", corner],
  ["house_05_3v_2f", fills],
  ["shop_2f", corner],
]);

const indexOf = (floors: ReadonlyArray<readonly [string, string, number, number]>): InteriorIndex =>
  Schema.decodeSync(InteriorIndex)({
    region: "fixture-land",
    interiors: floors.map(([id, name, minZ, maxZ]) =>
      interior(id, [floor(`${id}.f`, name, { x: 0, y: 0 }, 0, ROOM, minZ, maxZ, [96, 96])]),
    ),
  });

const twins = (index: InteriorIndex) =>
  variantTwins(index.interiors, (name) => PICTURES.get(name)).dropped.toSorted();

test("the variant token is the only part of a picture name two variants of one building differ in", () => {
  expect(variantKey("bob_house_rich_05_a_corner_2v_3f")).toBe("bob_house_rich_05_a_corner_v_3f");
  expect(variantKey("bob_house_rich_05_a_corner_1v_3f")).toBe("bob_house_rich_05_a_corner_v_3f");
  expect(variantKey("nml_thatched_house_medium_interior_empty")).toBeUndefined();
});

test("of one room drawn by two variants, the floor whose picture draws the room less is dropped", () => {
  expect(
    twins(
      indexOf([
        ["A", "house_05_1v_2f", 4, 8],
        ["B", "house_05_2v_2f", 4.2, 8.1],
      ]),
    ),
  ).toEqual(["B.f"]);
});

test("a pair of variants of one room counts both its floors as twinned, kept or not", () => {
  const index = indexOf([
    ["A", "house_05_1v_2f", 4, 8],
    ["B", "house_05_2v_2f", 4, 8],
    ["C", "house_05_3v_2f", 12, 16],
  ]);
  expect(variantTwins(index.interiors, (name) => PICTURES.get(name)).twinned).toBe(2);
});

test("pictures that are not variants of one building are both kept, however alike their rooms", () => {
  expect(
    twins(
      indexOf([
        ["A", "house_05_1v_2f", 4, 8],
        ["B", "shop_2f", 4, 8],
      ]),
    ),
  ).toEqual([]);
});

test("variants on other storeys are not one room", () => {
  expect(
    twins(
      indexOf([
        ["A", "house_05_1v_2f", 4, 8],
        ["B", "house_05_2v_2f", 7, 11],
      ]),
    ),
  ).toEqual([]);
});

test("variants that draw the room about equally well are both kept", () => {
  expect(
    twins(
      indexOf([
        ["A", "house_05_1v_2f", 4, 8],
        ["B", "house_05_3v_2f", 4, 8],
      ]),
    ),
  ).toEqual([]);
});

test("variants in rooms that do not coincide are both kept", () => {
  const index = indexOf([
    ["A", "house_05_1v_2f", 4, 8],
    ["B", "house_05_2v_2f", 4, 8],
  ]);
  const moved = Schema.decodeSync(InteriorIndex)({
    ...Schema.encodeSync(InteriorIndex)(index),
    interiors: Schema.encodeSync(InteriorIndex)(index).interiors.map((each) =>
      each.id === "B"
        ? {
            ...each,
            floors: each.floors.map((piece) => ({
              ...piece,
              centre: { x: 3, y: 0 },
              footprint: rect(-1, -3, 7, 3),
            })),
          }
        : each,
    ),
  });
  expect(twins(moved)).toEqual([]);
});

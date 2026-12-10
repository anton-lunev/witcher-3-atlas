import { Schema } from "effect";
import { expect, test } from "vitest";
import { FloorId, InteriorFloor } from "../../src/data/schema.ts";
import { isMapped, type MappedFloor } from "../../src/interiors/model.ts";
import { floorsOfPins } from "../../tools/extract/interiors.ts";
import {
  alphaOf,
  bakeLevel,
  FLOOR_TOLERANCE_METRES,
  isStacked,
  levelsByPicture,
  locateOnPicture,
  measureStack,
  onPicture,
  type PlacedPicture,
} from "../../tools/extract/plan-levels.ts";
import { entrance, feature, floor, index, interior, rect } from "../builders.ts";

type Colour = readonly [number, number, number, number];

// A picture of `size` px whose every pixel is `paint(x, y)`.
function paintPicture(size: number, paint: (x: number, y: number) => Colour) {
  const rgba = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) rgba.set(paint(x, y), (y * size + x) * 4);
  }
  return { width: size, height: size, rgba };
}

// A 10 m piece (80 px at 0.125 m per pixel) centred at `x`, `y`, between `minZ` and `maxZ`.
function piece(
  id: string,
  x: number,
  y: number,
  minZ: number,
  maxZ: number,
  paint: (x: number, y: number) => Colour,
  yaw = 0,
): PlacedPicture {
  const decoded = Schema.decodeSync(InteriorFloor)(
    floor(id, id, { x, y }, yaw, rect(x - 5, y - 5, x + 5, y + 5), minZ, maxZ, [80, 80]),
  );
  if (!isMapped(decoded)) throw new Error("Expected a mapped floor");
  const mapped: MappedFloor = decoded;
  return { floor: mapped, picture: paintPicture(80, paint) };
}

const solid = (colour: Colour) => (): Colour => colour;
const GREY: Colour = [120, 120, 120, 255];
const PALE: Colour = [200, 200, 200, 255];
const NEAR_GREY: Colour = [135, 135, 135, 255];
const CLEAR: Colour = [0, 0, 0, 0];

test("two pieces drawing the same spot overlap wholly; side by side they do not overlap", () => {
  const a = piece("a", 0, 0, 0, 5, solid(GREY));
  expect(measureStack(a, piece("b", 0, 0, 0, 5, solid(GREY)))).toEqual({
    overlap: 1,
    difference: 0,
  });
  expect(measureStack(a, piece("c", 0, 0, 0, 5, solid(PALE)))).toEqual({
    overlap: 1,
    difference: 80,
  });
  expect(measureStack(a, piece("d", 10, 0, 0, 5, solid(GREY))).overlap).toBe(0);
  // Only the drawn half of the upper picture counts against the smaller drawn area.
  const half = piece("e", 0, 0, 0, 5, (x) => (x < 40 ? GREY : CLEAR));
  expect(measureStack(a, half).overlap).toBe(1);
  expect(measureStack(piece("f", 5, 0, 0, 5, solid(GREY)), half).overlap).toBe(0);
});

test("a cave's pieces stack only where they look different; a building's where their heights part", () => {
  const lower = piece("lower", 0, 0, 0, 5, solid(GREY)).floor;
  const overlapping = piece("upper", 0, 0, 2, 8, solid(GREY)).floor;
  const above = piece("above", 0, 0, 5, 9, solid(GREY)).floor;
  // A repeated stretch of the neighbour's border, at overlapping heights: one level.
  expect(isStacked({ overlap: 0.9, difference: 5 }, lower, overlapping, false)).toBe(false);
  expect(isStacked({ overlap: 0.9, difference: 30 }, lower, overlapping, false)).toBe(true);
  expect(isStacked({ overlap: 0.3, difference: 80 }, lower, overlapping, false)).toBe(false);
  // Storeys of a cave-kind building cover each other almost wholly, one above the other.
  expect(isStacked({ overlap: 0.85, difference: 15 }, lower, above, false)).toBe(true);
  expect(isStacked({ overlap: 0.85, difference: 15 }, lower, overlapping, false)).toBe(false);
  expect(isStacked({ overlap: 0.25, difference: 0 }, lower, above, true)).toBe(true);
  expect(isStacked({ overlap: 0.25, difference: 0 }, lower, overlapping, true)).toBe(false);
  expect(isStacked({ overlap: 0.1, difference: 0 }, lower, above, true)).toBe(false);
});

test("levels count the longest chain of stacked pieces below, lowest first", () => {
  const ground = piece("ground", 0, 0, 0, 3, solid(GREY));
  const beside = piece("beside", 10, 0, 0, 3, solid(PALE));
  const first = piece("first", 0, 0, 3, 6, solid(PALE));
  const second = piece("second", 0, 0, 6, 9, solid(GREY));
  const levels = levelsByPicture([second, beside, first, ground], true);
  expect(Object.fromEntries(levels)).toEqual({ ground: 0, beside: 0, first: 1, second: 2 });
  // A copy of a piece's look at the same height, as q111's pieces are, joins its level.
  const copy = piece("copy", 2, 0, 1, 4, solid(NEAR_GREY));
  expect(Object.fromEntries(levelsByPicture([ground, copy], false))).toEqual({
    ground: 0,
    copy: 0,
  });
});

test("a pin is on a picture within a metre of a drawn pixel, not in its transparent margin", () => {
  const room = piece("room", 0, 0, 0, 3, (x) => (x < 40 ? GREY : CLEAR));
  expect(onPicture(room, { x: -2, y: 0 })).toBe(true);
  expect(onPicture(room, { x: 0.75, y: 0 })).toBe(true);
  expect(onPicture(room, { x: 3, y: 0 })).toBe(false);
  expect(onPicture(room, { x: -20, y: 0 })).toBe(false);
});

test("a picture's alpha alone, a quarter of its bytes, puts a pin on it as the whole picture does", () => {
  const room = piece("room", 0, 0, 0, 3, (x) => (x < 40 ? GREY : CLEAR));
  const alpha = { floor: room.floor, picture: alphaOf(room.picture) };
  expect(alpha.picture.rgba.length * 4).toBe(room.picture.rgba.length);
  expect(alphaOf(alpha.picture)).toBe(alpha.picture);
  const points = [-20, -2, -0.5, 0, 0.75, 1.5, 3, 20].map((x) => ({ x, y: 0 }));
  expect(points.map((point) => onPicture(alpha, point))).toEqual(
    points.map((point) => onPicture(room, point)),
  );
});

test("pins and quest places share one floor rule: on the picture, else a floor without one", () => {
  const room = piece("room", 0, 0, 0, 3, (x) => (x < 40 ? GREY : CLEAR));
  const hall = Schema.decodeSync(InteriorFloor)(
    floor("hall", "hall", { x: 0, y: 0 }, 0, rect(-5, -5, 5, 5), -1, 6),
  );
  const pictureOf = (mapped: MappedFloor) => (mapped.id === room.floor.id ? room : undefined);
  const locate = (x: number, z: number) =>
    locateOnPicture([hall, room.floor], pictureOf, { x, y: 0, z })?.id;
  // The narrower range wins on its picture; off it, the floor without a picture holds the spot.
  expect([locate(-2, 1), locate(3, 1), locate(-2, 5), locate(-20, 1)]).toEqual([
    "room",
    "hall",
    "hall",
    undefined,
  ]);
  // A mapped floor whose picture is not at hand counts by its footprint and height alone.
  expect(locateOnPicture([room.floor], () => undefined, { x: 3, y: 0, z: 1 })?.id).toBe("room");
});

test("an object a little below a floor's bottom stands on it, and the floor nearest in height wins", () => {
  const cellar = piece("cellar", 0, 0, -4, 0.1, solid(GREY));
  const hall = piece("hall", 0, 0, 0.05, 2, solid(GREY));
  const pictureOf = (mapped: MappedFloor) =>
    [cellar, hall].find(({ floor }) => floor.id === mapped.id);
  const locate = (z: number, floors = [cellar.floor, hall.floor]) =>
    locateOnPicture(floors, pictureOf, { x: 0, y: 0, z })?.id;
  const under = -FLOOR_TOLERANCE_METRES;
  expect([locate(0.05 + under, [hall.floor]), locate(0.05 + under - 0.01, [hall.floor])]).toEqual([
    "hall",
    undefined,
  ]);
  // Where the storeys overlap the narrower hall wins; just under the hall, the cellar holding the
  // spot outright wins.
  expect([locate(0.02), locate(0.06)]).toEqual(["cellar", "hall"]);
});

test("a joined level paints each piece's floor over its neighbour's black outline", () => {
  // The east piece's west edge is a black outline lying on the west piece's floor.
  const west = piece("west", 0, 0, 0, 3, solid(PALE));
  const east = piece("east", 8, 0, 1, 4, (x) => (x < 8 || x >= 76 ? [0, 0, 0, 255] : GREY));
  const baked = bakeLevel([east, west]);
  if (baked === undefined) throw new Error("Expected a joined level");
  const at = (x: number, y: number) => [
    ...baked.rgba.subarray((y * 144 + x) * 4, (y * 144 + x) * 4 + 4),
  ];
  expect([baked.width, baked.height, baked.centre]).toEqual([144, 80, { x: 4, y: 0 }]);
  expect([at(10, 40), at(70, 40), at(130, 40)]).toEqual([
    [200, 200, 200, 255],
    [200, 200, 200, 255],
    [120, 120, 120, 255],
  ]);
  // Its outline stays where nothing lies under it.
  expect(at(142, 40)).toEqual([0, 0, 0, 255]);
  expect(bakeLevel([west])).toBeUndefined();
  expect(bakeLevel([west, piece("turned", 8, 0, 1, 4, solid(GREY), 90)])).toBeUndefined();
});

test("a pin in a floor's box gets that floor, but an entrance, a signpost or a harbour does not", () => {
  const hall = floor("hall", "hall", { x: 0, y: 0 }, 0, rect(-5, -5, 5, 5), -1, 6);
  const plans = index([interior("house", [hall], [entrance("door", "hall", "inside", 0)])]);
  const pins = [
    feature("chest", "Container"),
    feature("door", "Entrance"),
    feature("mire_brickmakers", "RoadSign"),
    feature("pier", "Harbor"),
    feature("field", "Container", 20, 20),
  ];
  const { pinFloors, pinCandidates } = floorsOfPins(plans, pins, () =>
    Schema.decodeSync(FloorId)("hall"),
  );
  expect([[...pinFloors], pinCandidates]).toEqual([[["fixture-land/Container/chest", "hall"]], 1]);
});

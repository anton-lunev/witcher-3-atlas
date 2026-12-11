import { Schema } from "effect";
import { expect, test } from "vitest";
import { InteriorFloor, type RegionId } from "../../src/data/schema.ts";
import { type PlanePoint, RADIANS_PER_DEGREE, isMapped } from "../../src/interiors/model.ts";
import { furnitureByArea } from "../../tools/extract/furniture.ts";
import { applyRoomFixes } from "../../tools/extract/interiors.ts";
import type { RoofSampler } from "../../tools/extract/picture-fit.ts";
import { gatedRoomInstances, keepRoomBuildingsWhole } from "../../tools/extract/picture-pass.ts";
import type { Picture } from "../../tools/extract/plan-levels.ts";
import { ROOM_TOLERANCE, type RoomInstance, fitRoom } from "../../tools/extract/room-fit.ts";
import { floor, index, interior } from "../builders.ts";

const CENTRE = { x: 100, y: 50 };
const YAW = 30;
const METRES_PER_PIXEL = 0.25;

// Offsets in the floor's frame, `a` along its yaw, to world positions.
const world = (a: number, b: number): PlanePoint => ({
  x: CENTRE.x + a * Math.cos(YAW * RADIANS_PER_DEGREE) - b * Math.sin(YAW * RADIANS_PER_DEGREE),
  y: CENTRE.y + a * Math.sin(YAW * RADIANS_PER_DEGREE) + b * Math.cos(YAW * RADIANS_PER_DEGREE),
});

const box = (a0: number, a1: number, b0: number, b1: number) => [
  world(a0, b0),
  world(a1, b0),
  world(a1, b1),
  world(a0, b1),
];

// A 96 × 64 px picture whose room is drawn 40 × 20 px with its centre 8 px right and 4 px up of the
// picture's: at 0.25 m per pixel 10 × 5 m, off the 16 × 8 m room its trigger and furniture outline.
const PICTURE: Picture = (() => {
  const width = 96;
  const height = 64;
  const rgba = new Uint8Array(width * height * 4);
  for (let v = 0; v < height; v += 1) {
    for (let u = 0; u < width; u += 1) {
      const a = u + 0.5 - width / 2;
      const b = -(v + 0.5 - height / 2);
      if (Math.abs(a - 8) < 20 && Math.abs(b - 4) < 10) rgba[(v * width + u) * 4 + 3] = 255;
    }
  }
  return { width, height, rgba };
})();

// Furniture standing along the walls of a room `a0`…`a1` by `b0`…`b1` metres, 0.3 m inside them.
const alongWalls = (a0: number, a1: number, b0: number, b1: number): ReadonlyArray<PlanePoint> =>
  Array.from({ length: 6 }, (_, at) => at / 5).flatMap((t) => [
    world(a0 + 0.3 + t * (a1 - a0 - 0.6), b0 + 0.3),
    world(a0 + 0.3 + t * (a1 - a0 - 0.6), b1 - 0.3),
    world(a0 + 0.3, b0 + 0.3 + t * (b1 - b0 - 0.6)),
    world(a1 - 0.3, b0 + 0.3 + t * (b1 - b0 - 0.6)),
  ]);

// The minimap roof of the 16 × 8 m building, with eaves of 0.2 m.
const roofs: RoofSampler = ({ x, y }) => {
  const dx = x - CENTRE.x;
  const dy = y - CENTRE.y;
  const a = dx * Math.cos(YAW * RADIANS_PER_DEGREE) + dy * Math.sin(YAW * RADIANS_PER_DEGREE);
  const b = -dx * Math.sin(YAW * RADIANS_PER_DEGREE) + dy * Math.cos(YAW * RADIANS_PER_DEGREE);
  return Math.abs(a) <= 8.2 && Math.abs(b) <= 4.2 ? 1 : 0;
};

const instance = (furniture: ReadonlyArray<PlanePoint>): RoomInstance => ({
  floor: { centre: CENTRE, yaw: YAW, footprint: box(-8, 8, -4, 4) },
  metresPerPixel: METRES_PER_PIXEL,
  furniture,
  roofs,
});

test("a picture drawn small and off its room is scaled and shifted in pixels onto it when the trigger and the furniture agree", () => {
  const { verdict, fix } = fitRoom(PICTURE, [instance(alongWalls(-8, 8, -4, 4))]);
  expect(verdict).toBe("fitted");
  // 16 m over 40 px at 0.25 m per pixel, and the drawn centre moved onto the picture's.
  expect(fix?.factor).toBeCloseTo(1.6, 1);
  expect(fix?.shift.a).toBeCloseTo(-8, 0);
  expect(fix?.shift.b).toBeCloseTo(-4, 0);
  expect(fix?.disagreement).toBeLessThanOrEqual(ROOM_TOLERANCE);
  expect(fix?.roofAfter).toBeGreaterThan(fix?.roofBefore ?? 1);

  const fixture = index([
    interior("i", [
      {
        ...floor("i.f", "fixture_room", CENTRE, YAW, box(-8, 8, -4, 4), 0, 4, [96, 64]),
        metresPerPixel: METRES_PER_PIXEL,
      },
    ]),
  ]);
  const placed = applyRoomFixes(
    fixture,
    new Map([["i.f", { factor: 1.6, shift: { a: -8, b: -4 } }]]),
  ).interiors[0]?.floors[0];
  if (placed === undefined || !isMapped(placed)) throw new Error("Expected a mapped floor");
  // The drawn room's centre, 8 px right and 4 px up of the picture's, lands on the room's.
  expect(placed.metresPerPixel).toBeCloseTo(0.4, 6);
  const drawn = {
    x:
      placed.centre.x +
      (8 * Math.cos(YAW * RADIANS_PER_DEGREE) - 4 * Math.sin(YAW * RADIANS_PER_DEGREE)) * 0.4,
    y:
      placed.centre.y +
      (8 * Math.sin(YAW * RADIANS_PER_DEGREE) + 4 * Math.cos(YAW * RADIANS_PER_DEGREE)) * 0.4,
  };
  expect(drawn.x).toBeCloseTo(CENTRE.x, 6);
  expect(drawn.y).toBeCloseTo(CENTRE.y, 6);
  expect(Schema.is(InteriorFloor)(placed)).toBe(true);
});

test("a picture whose furniture stands where it is drawn keeps its placement, though the trigger asks for more", () => {
  // A top floor smaller than the building: the trigger is the building's, the furniture the room's.
  const { verdict, fix } = fitRoom(PICTURE, [instance(alongWalls(-3, 7, -1.5, 3.5))]);
  expect(fix).toBeUndefined();
  expect(verdict).toBe("disagree");
});

test("template furniture is turned back into its area's frame and kept within the area's height", () => {
  // An area at (10, 0) facing north (yaw 90), 0 to 3 m high: north of it is its own +x.
  const furniture = furnitureByArea(
    [
      {
        guid: "g",
        transform: {
          position: { x: 10, y: 0, z: 0 },
          rotation: { roll: 0, pitch: 0, yaw: 90 },
          scale: { x: 1, y: 1, z: 1 },
        },
        minZ: 0,
        maxZ: 3,
      },
    ],
    [
      { x: 10, y: 5, z: 1 },
      { x: 8, y: 0, z: 1 },
      { x: 10, y: 5, z: 4 },
    ],
  ).get("g");
  expect(
    furniture?.map(({ x, y }) => [Math.round(x * 1e6) / 1e6 + 0, Math.round(y * 1e6) / 1e6 + 0]),
  ).toEqual([
    [5, 0],
    [0, 2],
  ]);
});

const roomFloor = (id: string, name: string) => ({
  ...floor(id, name, CENTRE, YAW, box(-8, 8, -4, 4), 0, 4, [96, 64]),
  metresPerPixel: METRES_PER_PIXEL,
});

test("the room fit judges only Toussaint pictures that no correction moved and no other region draws", () => {
  const furniture = new Map([
    ["a", alongWalls(-8, 8, -4, 4)],
    ["b", alongWalls(-8, 8, -4, 4)],
    ["c", alongWalls(-8, 8, -4, 4)],
    ["d", alongWalls(-8, 8, -4, 4)],
  ]);
  const toussaint = {
    region: "toussaint" as RegionId,
    index: index([
      interior("h", [
        roomFloor("h.a", "only_here"),
        roomFloor("h.b", "drawn_elsewhere"),
        roomFloor("h.c", "corrected"),
      ]),
    ]),
  };
  const velen = {
    region: "velen-novigrad" as RegionId,
    index: index([
      interior("v", [roomFloor("v.b", "drawn_elsewhere"), roomFloor("v.d", "velen_only")]),
    ]),
  };
  const corrected = new Map([
    [
      "corrected",
      { turn: 0, metresPerPixel: 0.5, before: 0, after: 1, roofBefore: 0, roofAfter: 1 },
    ],
  ]);
  const judged = gatedRoomInstances([toussaint, velen], corrected, new Map(), furniture);
  expect([...judged.keys()]).toEqual(["only_here"]);
  expect(
    judged
      .get("only_here")
      ?.map(({ id, region, furniture: meshes }) => [id, region, meshes.length]),
  ).toEqual([["h.a", "toussaint", 24]]);
});

const fix = (factor: number) => ({
  factor,
  shift: { a: 0, b: 0 },
  disagreement: 0,
  roofBefore: 0,
  roofAfter: 1,
});

test("a room fit that would leave one building at two scales is refused for the whole building", () => {
  const houses = [
    index([interior("one", [roomFloor("one.1", "ground"), roomFloor("one.2", "upper")])]),
    index([interior("two", [roomFloor("two.2", "upper"), roomFloor("two.3", "attic")])]),
  ];
  // The upper floor's fit scales it ×1.4 while the ground floor stays as stored.
  const refused = keepRoomBuildingsWhole(
    houses,
    new Map([["upper", fix(1.4)]]),
    new Map([
      ["ground", "disagree"],
      ["upper", "fitted"],
      ["attic", "fits"],
    ]),
  );
  expect(refused.fixes.size).toBe(0);
  expect(refused.verdicts.get("upper")).toBe("building-refused");
  // Fitted together at one scale, and against floors at a compatible one, the fits stand.
  const whole = keepRoomBuildingsWhole(
    houses,
    new Map([
      ["ground", fix(1.4)],
      ["upper", fix(1.42)],
      ["attic", fix(1.4)],
    ]),
    new Map([
      ["ground", "fitted"],
      ["upper", "fitted"],
      ["attic", "fitted"],
    ]),
  );
  expect([...whole.fixes.keys()]).toEqual(["ground", "upper", "attic"]);
});

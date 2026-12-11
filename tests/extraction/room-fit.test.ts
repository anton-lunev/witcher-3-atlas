import { Schema } from "effect";
import { expect, test } from "vitest";
import { InteriorFloor } from "../../src/data/schema.ts";
import { type PlanePoint, RADIANS_PER_DEGREE, isMapped } from "../../src/interiors/model.ts";
import { applyRoomFixes } from "../../tools/extract/interiors.ts";
import type { RoofSampler } from "../../tools/extract/picture-fit.ts";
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

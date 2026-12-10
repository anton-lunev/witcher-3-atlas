import { Schema } from "effect";
import { expect, test } from "vitest";
import { InteriorFloor } from "../../src/data/schema.ts";
import { RADIANS_PER_DEGREE, isMapped, type MappedFloor } from "../../src/interiors/model.ts";
import { pictureCorners } from "../../src/interiors/plans.ts";
import {
  type PictureInstance,
  type RoofSampler,
  drawnSamples,
  fitPicture,
  overlapOf,
  wallAngle,
} from "../../tools/extract/picture-fit.ts";
import type { Picture } from "../../tools/extract/plan-levels.ts";
import { floor } from "../builders.ts";

// A 96 × 64 px picture whose drawn pixels are those `inside` picks, by offset from the centre in
// pixels with `a` right and `b` up.
function picture(inside: (a: number, b: number) => boolean): Picture {
  const width = 96;
  const height = 64;
  const rgba = new Uint8Array(width * height * 4);
  for (let v = 0; v < height; v += 1) {
    for (let u = 0; u < width; u += 1) {
      if (inside(u + 0.5 - width / 2, -(v + 0.5 - height / 2))) rgba[(v * width + u) * 4 + 3] = 255;
    }
  }
  return { width, height, rgba };
}

// The picture's building: 64 × 32 px, turned `degrees` counter-clockwise inside the picture.
const building = (degrees: number, long = 32, short = 16) => {
  const cos = Math.cos(degrees * RADIANS_PER_DEGREE);
  const sin = Math.sin(degrees * RADIANS_PER_DEGREE);
  return picture(
    (a, b) => Math.abs(a * cos + b * sin) < long && Math.abs(-a * sin + b * cos) < short,
  );
};

const CENTRE = { x: 100, y: 50 };
// The game's footprint of an 8 m × 4 m building whose long side faces 30° counter-clockwise from east.
const FOOTPRINT = [
  [-4, -2],
  [4, -2],
  [4, 2],
  [-4, 2],
].map(([a = 0, b = 0]) => ({
  x: CENTRE.x + a * Math.cos(30 * RADIANS_PER_DEGREE) - b * Math.sin(30 * RADIANS_PER_DEGREE),
  y: CENTRE.y + a * Math.sin(30 * RADIANS_PER_DEGREE) + b * Math.cos(30 * RADIANS_PER_DEGREE),
}));

const placed = (yaw: number, metresPerPixel = 0.125, centre = CENTRE): MappedFloor => {
  const decoded = Schema.decodeSync(InteriorFloor)({
    ...floor("b.f", "fixture_building", centre, yaw, FOOTPRINT, 0, 4, [96, 64]),
    metresPerPixel,
  });
  if (!isMapped(decoded)) throw new Error("Expected a mapped floor");
  return decoded;
};

const SCALES = [0.0625, 0.125, 0.1875, 0.25];

test("a picture's corners turn with its yaw about its centre and span its pixels at its scale", () => {
  const corners = pictureCorners(placed(30)).map(({ x, y }) => [
    Math.round(x * 1000) / 1000,
    Math.round(y * 1000) / 1000,
  ]);
  // Half of 12 m × 8 m, turned 30°: (−6, −4) lands at (100 − 5.196 + 2, 50 − 3 − 3.464).
  expect(corners).toEqual([
    [96.804, 43.536],
    [107.196, 49.536],
    [103.196, 56.464],
    [92.804, 50.464],
  ]);
});

test("the drawn area laid on its own footprint overlaps it wholly, and half a building off it a third", () => {
  const samples = drawnSamples(building(0));
  expect(overlapOf(samples, placed(30), 0, 0.125)).toBeCloseTo(1, 2);
  const shifted = placed(30, 0.125, {
    x: CENTRE.x + 4 * Math.cos(30 * RADIANS_PER_DEGREE),
    y: CENTRE.y + 4 * Math.sin(30 * RADIANS_PER_DEGREE),
  });
  expect(overlapOf(samples, shifted, 0, 0.125)).toBeCloseTo(1 / 3, 1);
});

test("wall angles: a square-on building has none, a turned one its turn", () => {
  expect(wallAngle(building(0)).angle).toBeCloseTo(0, 3);
  expect(wallAngle(building(0)).strength).toBeGreaterThan(0.9);
  const turned = wallAngle(building(20));
  // Within the 1° the atlas allows, on a picture this small and jagged.
  expect(Math.abs(turned.angle - 20)).toBeLessThan(1);
  expect(turned.strength).toBeGreaterThan(0.4);
});

// The minimap's roof of a building `long` × `short` metres facing 30°, with eaves of `eave` metres.
const roofs =
  (long = 8, short = 4, eave = 0.5): RoofSampler =>
  ({ x, y }) => {
    const dx = x - CENTRE.x;
    const dy = y - CENTRE.y;
    const a = dx * Math.cos(30 * RADIANS_PER_DEGREE) + dy * Math.sin(30 * RADIANS_PER_DEGREE);
    const b = -dx * Math.sin(30 * RADIANS_PER_DEGREE) + dy * Math.cos(30 * RADIANS_PER_DEGREE);
    return Math.abs(a) <= long / 2 + eave && Math.abs(b) <= short / 2 + eave ? 1 : 0;
  };

const instance = (
  scale: number,
  options: {
    readonly footprint?: MappedFloor["footprint"];
    readonly roofs?: RoofSampler;
    readonly siblings?: PictureInstance["siblings"];
  } = {},
): PictureInstance => ({
  floor: {
    centre: placed(30).centre,
    yaw: 30,
    footprint: options.footprint ?? placed(30).footprint,
  },
  scale,
  siblings: options.siblings ?? [],
  ...(options.roofs === undefined ? {} : { roofs: options.roofs }),
});

test("a picture that already fits its footprint is left alone", () => {
  expect(fitPicture(building(0), [instance(0.125, { roofs: roofs() })], SCALES)).toEqual({
    verdict: "fits",
  });
});

test("a picture drawn at another region's scale takes, in every region, the scale that fits its footprints and roofs", () => {
  // Two regions draw it, at 0.1875 and 0.25 m per pixel; it was drawn at 0.125.
  const { verdict, fix } = fitPicture(
    building(0),
    [instance(0.1875, { roofs: roofs() }), instance(0.25, { roofs: roofs() })],
    SCALES,
  );
  expect(verdict).toBe("fitted");
  expect(fix).toMatchObject({ turn: 0, metresPerPixel: 0.125 });
  expect(fix?.before).toBeLessThan(0.6);
  expect(fix?.after).toBeGreaterThan(0.95);
  expect(fix?.roofAfter).toBeGreaterThan(fix?.roofBefore ?? 1);
});

test("a trigger smaller than its building does not shrink a plan the roofs show is right", () => {
  // The building and its roof are 12 × 6 m, drawn right at 0.1875 m per pixel; the trigger is two thirds of it.
  const small = placed(30).footprint;
  const { verdict, fix } = fitPicture(
    building(0),
    [instance(0.1875, { footprint: small, roofs: roofs(12, 6) })],
    SCALES,
  );
  expect(fix).toBeUndefined();
  expect(verdict).toBe("roofs-worse");
});

test("without roofs to confirm it, a correction is not made", () => {
  expect(fitPicture(building(0), [instance(0.1875)], SCALES)).toEqual({ verdict: "no-roofs" });
});

test("a building drawn turned inside its picture is turned back onto its footprint", () => {
  const { fix } = fitPicture(building(20), [instance(0.125, { roofs: roofs() })], SCALES);
  expect(Math.abs((fix?.turn ?? 0) + 20)).toBeLessThan(1);
  expect(fix?.metresPerPixel).toBeUndefined();
  expect(fix?.after).toBeGreaterThan(0.9);
});

// An L: the 64 × 32 px building without its quarter right of centre and above it.
const ell = (degrees: number) => {
  const cos = Math.cos(degrees * RADIANS_PER_DEGREE);
  const sin = Math.sin(degrees * RADIANS_PER_DEGREE);
  return picture((a, b) => {
    const p = a * cos + b * sin;
    const q = -a * sin + b * cos;
    return Math.abs(p) < 32 && Math.abs(q) < 16 && !(p > 0 && q > 0 && p < 24);
  });
};

test("a quarter turn the footprint cannot decide goes to the one that matches the floor below, or none", () => {
  const below = { placement: { centre: CENTRE, yaw: 30, metresPerPixel: 0.125 }, picture: ell(0) };
  const turned = ell(90);
  const decided = fitPicture(
    turned,
    [instance(0.125, { roofs: roofs(), siblings: [below] })],
    SCALES,
  );
  expect(decided.fix?.turn).toBe(-90);
  const alone = fitPicture(turned, [instance(0.125, { roofs: roofs() })], SCALES);
  expect(alone.fix).toBeUndefined();
});

test("a correction that gains too little is not made", () => {
  expect(
    fitPicture(building(0, 30, 16), [instance(0.125, { roofs: roofs() })], SCALES).verdict,
  ).toBe("fits");
});

import { Schema } from "effect";
import { expect, test } from "vitest";
import { InteriorFloor } from "../../src/data/schema.ts";
import { RADIANS_PER_DEGREE, isMapped, type MappedFloor } from "../../src/interiors/model.ts";
import { pictureCorners } from "../../src/interiors/plans.ts";
import {
  type FitVerdict,
  type PictureFix,
  type PictureInstance,
  type RoofSampler,
  drawnSamples,
  fitPicture,
  overlapOf,
  wallAngle,
} from "../../tools/extract/picture-fit.ts";
import {
  adoptBuildingScale,
  fitPictures,
  keepBuildingsWhole,
} from "../../tools/extract/interiors.ts";
import type { Picture } from "../../tools/extract/plan-levels.ts";
import { floor, index, interior } from "../builders.ts";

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
// The game's footprint of a 16 m × 8 m building whose long side faces 30° counter-clockwise from
// east: large enough for the minimap roofs to judge.
const FOOTPRINT = [
  [-8, -4],
  [8, -4],
  [8, 4],
  [-8, 4],
].map(([a = 0, b = 0]) => ({
  x: CENTRE.x + a * Math.cos(30 * RADIANS_PER_DEGREE) - b * Math.sin(30 * RADIANS_PER_DEGREE),
  y: CENTRE.y + a * Math.sin(30 * RADIANS_PER_DEGREE) + b * Math.cos(30 * RADIANS_PER_DEGREE),
}));

const placed = (yaw: number, metresPerPixel = 0.25, centre = CENTRE): MappedFloor => {
  const decoded = Schema.decodeSync(InteriorFloor)({
    ...floor("b.f", "fixture_building", centre, yaw, FOOTPRINT, 0, 4, [96, 64]),
    metresPerPixel,
  });
  if (!isMapped(decoded)) throw new Error("Expected a mapped floor");
  return decoded;
};

const SCALES = [0.125, 0.25, 0.375, 0.5];

test("a picture's corners turn with its yaw about its centre and span its pixels at its scale", () => {
  const corners = pictureCorners(placed(30, 0.125)).map(({ x, y }) => [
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
  expect(overlapOf(samples, placed(30), 0, 0.25)).toBeCloseTo(1, 2);
  const shifted = placed(30, 0.25, {
    x: CENTRE.x + 8 * Math.cos(30 * RADIANS_PER_DEGREE),
    y: CENTRE.y + 8 * Math.sin(30 * RADIANS_PER_DEGREE),
  });
  expect(overlapOf(samples, shifted, 0, 0.25)).toBeCloseTo(1 / 3, 1);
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
  (long = 16, short = 8, eave = 0.2): RoofSampler =>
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
  expect(fitPicture(building(0), [instance(0.25, { roofs: roofs() })], SCALES)).toEqual({
    verdict: "fits",
  });
});

test("a picture drawn at another region's scale takes, in every region, the scale that fits its footprints and roofs", () => {
  // Two regions draw it, at 0.375 and 0.5 m per pixel; it was drawn at 0.25.
  const { verdict, fix } = fitPicture(
    building(0),
    [instance(0.375, { roofs: roofs() }), instance(0.5, { roofs: roofs() })],
    SCALES,
  );
  expect(verdict).toBe("fitted");
  expect(fix).toMatchObject({ turn: 0, metresPerPixel: 0.25 });
  expect(fix?.before).toBeLessThan(0.6);
  expect(fix?.after).toBeGreaterThan(0.95);
  expect(fix?.roofAfter).toBeGreaterThan(fix?.roofBefore ?? 1);
});

test("a trigger smaller than its building does not shrink a plan the roofs show is right", () => {
  // The building and its roof are 24 × 12 m, drawn right at 0.375 m per pixel; the trigger is two thirds of it.
  const small = placed(30).footprint;
  const { verdict, fix } = fitPicture(
    building(0),
    [instance(0.375, { footprint: small, roofs: roofs(24, 12) })],
    SCALES,
  );
  expect(fix).toBeUndefined();
  expect(verdict).toBe("roofs-worse");
});

test("a small building standing free is corrected, and the same building inside a roofed surround keeps its placement", () => {
  // A hut 2.5 m across whose picture the region draws twice too large, at 0.25 m per pixel.
  const square = (half: number) =>
    [
      [-half, -half],
      [half, -half],
      [half, half],
      [-half, half],
    ].map(([a = 0, b = 0]) => ({ x: CENTRE.x + a, y: CENTRE.y + b }));
  const trigger = Schema.decodeSync(InteriorFloor)(
    floor("t.f", "fixture_hut", CENTRE, 0, square(1.25), 0, 4, [96, 64]),
  );
  if (!isMapped(trigger)) throw new Error("Expected a mapped floor");
  const hut = (roofs: RoofSampler): PictureInstance => ({
    floor: trigger,
    scale: 0.25,
    siblings: [],
    roofs,
  });
  const free: RoofSampler = ({ x, y }) =>
    Math.abs(x - CENTRE.x) <= 1.45 && Math.abs(y - CENTRE.y) <= 1.45 ? 1 : 0;
  const fitted = fitPicture(building(0, 10, 10), [hut(free), hut(free)], SCALES);
  expect(fitted.verdict).toBe("fitted");
  expect(fitted.fix?.metresPerPixel).toBe(0.125);
  // Inside the roof of a wall walk, every placement reads roof inside and out alike.
  const surround: RoofSampler = () => 1;
  expect(fitPicture(building(0, 10, 10), [hut(surround), hut(surround)], SCALES).verdict).toBe(
    "roofs-flat",
  );
});

test("without roofs to confirm it, a correction is not made", () => {
  const unconfirmed = fitPicture(building(0), [instance(0.375)], SCALES);
  expect(unconfirmed.verdict).toBe("no-roofs");
  expect(unconfirmed.fix).toBeUndefined();
  // What the outlines chose is kept for the building to adopt.
  expect(unconfirmed.proposal?.metresPerPixel).toBe(0.25);
});

test("a building drawn turned inside its picture is turned back onto its footprint", () => {
  const { fix } = fitPicture(building(20), [instance(0.25, { roofs: roofs() })], SCALES);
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
  const below = { placement: { centre: CENTRE, yaw: 30, metresPerPixel: 0.25 }, picture: ell(0) };
  const turned = ell(90);
  const decided = fitPicture(
    turned,
    [instance(0.25, { roofs: roofs(), siblings: [below] })],
    SCALES,
  );
  expect(decided.fix?.turn).toBe(-90);
  const alone = fitPicture(turned, [instance(0.25, { roofs: roofs() })], SCALES);
  expect(alone.fix).toBeUndefined();
});

test("a correction that gains too little is not made", () => {
  expect(
    fitPicture(building(0, 30, 16), [instance(0.25, { roofs: roofs() })], SCALES).verdict,
  ).toBe("fits");
});

test("when the roofs refuse one picture of a building, the building's other pictures keep their scale", () => {
  const fix = (metresPerPixel: number | undefined): PictureFix => ({
    turn: metresPerPixel === undefined ? 90 : 0,
    metresPerPixel,
    before: 0.4,
    after: 0.9,
    roofBefore: 0.3,
    roofAfter: 0.5,
  });
  const fixes = new Map([
    ["tower_floor_2", fix(0.25)],
    ["tower_floor_3", fix(undefined)],
    ["hut", fix(0.25)],
  ]);
  const verdicts = new Map<string, FitVerdict>([
    ["tower_floor_1", "roofs-worse"],
    ["tower_floor_2", "fitted"],
    ["tower_floor_3", "fitted"],
    ["hut", "fitted"],
  ]);
  const floors = (...names: ReadonlyArray<string>) => names.map((name) => ({ name }));
  const kept = keepBuildingsWhole(
    [
      { kind: "component", floors: floors("Tower_Floor_1", "tower_floor_2", "tower_floor_3") },
      { kind: "component", floors: floors("hut") },
      { kind: "entity", floors: floors("hut", "tower_floor_1") },
    ],
    fixes,
    verdicts,
  );
  // The scale fix of the refused picture's building is dropped; its turn-only fix and the hut stay.
  expect([...kept.fixes.keys()].toSorted()).toEqual(["hut", "tower_floor_3"]);
  expect(kept.verdicts.get("tower_floor_2")).toBe("building-refused");
  expect(kept.verdicts.get("hut")).toBe("fitted");
});

const scaleFix = (metresPerPixel: number | undefined, turn = 0): PictureFix => ({
  turn,
  metresPerPixel,
  before: 0.4,
  after: 0.9,
  roofBefore: 0.3,
  roofAfter: 0.5,
});
const names = (...each: ReadonlyArray<string>) =>
  each.map((name) => ({ name, image: { path: `floors-0/${name}.webp` } }));

test("a picture that loses its scale with one building takes it from every other building it is drawn in", () => {
  const kept = keepBuildingsWhole(
    // The second house is listed first: one pass would judge it before `shared` lost its scale.
    [
      { kind: "component", floors: names("shared", "annex") },
      { kind: "component", floors: names("cellar", "shared") },
    ],
    new Map([
      ["shared", scaleFix(0.25)],
      ["annex", scaleFix(0.25)],
    ]),
    new Map<string, FitVerdict>([
      ["cellar", "roofs-worse"],
      ["shared", "fitted"],
      ["annex", "fitted"],
    ]),
  );
  expect([...kept.fixes.keys()]).toEqual([]);
  expect(kept.verdicts.get("annex")).toBe("building-refused");
});

test("a floor the roofs leave unconfirmed takes its building's scale when its outlines chose the same", () => {
  const house = [{ kind: "component" as const, floors: names("ground", "upper", "attic") }];
  const fits = {
    fixes: new Map([
      ["upper", scaleFix(0.25)],
      ["attic", scaleFix(0.25)],
    ]),
    verdicts: new Map<string, FitVerdict>([
      ["ground", "roofs-flat"],
      ["upper", "fitted"],
      ["attic", "fitted"],
    ]),
  };
  const adopted = adoptBuildingScale(house, fits, new Map([["ground", scaleFix(0.25)]]));
  expect(adopted.fixes.get("ground")?.metresPerPixel).toBe(0.25);
  expect(adopted.verdicts.get("ground")).toBe("building-scale");
  // Outlines that chose another scale, or a turn, do not agree.
  for (const proposal of [scaleFix(0.375), scaleFix(0.25, 90)]) {
    const kept = adoptBuildingScale(house, fits, new Map([["ground", proposal]]));
    expect(kept.fixes.has("ground")).toBe(false);
    expect(kept.verdicts.get("ground")).toBe("roofs-flat");
  }
  // Roofs that disagree refuse it.
  const worse = { ...fits, verdicts: new Map(fits.verdicts).set("ground", "roofs-worse") };
  expect(
    adoptBuildingScale(house, worse, new Map([["ground", scaleFix(0.25)]])).fixes.has("ground"),
  ).toBe(false);
  // Another building drawing it at its stored scale keeps it there.
  const shed = { kind: "component" as const, floors: names("ground", "loft") };
  expect(
    adoptBuildingScale([...house, shed], fits, new Map([["ground", scaleFix(0.25)]])).fixes.has(
      "ground",
    ),
  ).toBe(false);
});

test("a turn decided by the floor below is judged again once that floor is corrected", () => {
  // The ground floor draws its L turned 110°, which its own walls correct; as stored it registers
  // with the upper floor's two quarter turns alike (0.33 and 0.36), corrected it decides one.
  const stored = (id: string, name: string, minZ: number) => ({
    ...floor(id, name, CENTRE, 30, FOOTPRINT, minZ, minZ + 3, [96, 64]),
    metresPerPixel: 0.25,
  });
  const house = index([interior("h", [stored("h.1", "ground", 0), stored("h.2", "upper", 3)])]);
  const pictures = new Map([
    ["ground", ell(110)],
    ["upper", ell(90)],
  ]);
  const fits = fitPictures([{ index: house, scale: 0.25, roofs: roofs() }], SCALES, (name) =>
    pictures.get(name),
  );
  // Within the 1° its jagged walls allow, as above.
  expect(Math.abs((fits.fixes.get("ground")?.turn ?? 0) - 70)).toBeLessThan(1.5);
  expect(fits.fixes.get("upper")?.turn).toBe(90);
});

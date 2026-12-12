import { Schema } from "effect";
import { expect, test } from "vitest";
import { FloorId, InteriorFloor } from "../../src/data/schema.ts";
import {
  distanceToPolygon,
  entranceFloors,
  findFloor,
  isMapped,
  pointInPolygon,
  worldToFloor,
} from "../../src/interiors/model.ts";
import { locateOnPicture } from "../../tools/extract/plan-levels.ts";
import { entrance, FIXTURE_INTERIORS, floor, index, interior, rect } from "../builders.ts";

const fixture = (id: string) => FIXTURE_INTERIORS.find((interior) => interior.id === id)!;
const CAVE = fixture("cave").floors[0]!;
const HOUSE = fixture("house").floors;
const HUT_B = floor(
  "hutb.f",
  "fixture_hut",
  { x: -140, y: -79 },
  90,
  rect(-143, -83, -137, -75),
  12,
  15,
  [64, 48],
);

const INDEX = index([
  interior(
    "cave",
    [CAVE],
    [entrance("both", "cave.t", "nearest", 4), entrance("far", "cave.t", "nearest", 10)],
  ),
  interior("house", HOUSE, [
    entrance("both", "house.1", "inside", 0),
    entrance("twice", "house.2", "inside", 0),
    entrance("twice", "house.1", "inside", 0),
  ]),
  interior("hutb", [HUT_B]),
  fixture("lost"),
]);
const mapped = (value: typeof InteriorFloor.Encoded) => {
  const floor = Schema.decodeSync(InteriorFloor)(value);
  if (!isMapped(floor)) throw new Error("the test floor has no image");
  return floor;
};

test("pointInPolygon handles a rectangle and a concave outline", () => {
  const cave = CAVE.footprint;
  expect(pointInPolygon(cave, { x: -108, y: -100 })).toBe(true);
  expect(pointInPolygon(cave, { x: -80, y: -74 })).toBe(false);
  const ell = [
    { x: 0, y: 0 },
    { x: 4, y: 0 },
    { x: 4, y: 2 },
    { x: 2, y: 2 },
    { x: 2, y: 4 },
    { x: 0, y: 4 },
  ];
  expect(pointInPolygon(ell, { x: 1, y: 3 })).toBe(true);
  expect(pointInPolygon(ell, { x: 3, y: 1 })).toBe(true);
  expect(pointInPolygon(ell, { x: 3, y: 3 })).toBe(false);
});

test("distanceToPolygon is 0 inside and the distance to the nearest edge outside", () => {
  const cave = CAVE.footprint;
  expect(distanceToPolygon(cave, { x: -108, y: -100 })).toBe(0);
  expect(distanceToPolygon(cave, { x: -80, y: -74 })).toBeCloseTo(6, 9);
  expect(distanceToPolygon(cave, { x: -47, y: -76 })).toBeCloseTo(5, 9);
});

test("worldToFloor puts a world point on the picture, with u right and v down", () => {
  const at = (floor: typeof InteriorFloor.Encoded, x: number, y: number) => {
    const pixel = worldToFloor(mapped(floor), { x, y });
    return [Math.round(pixel.u * 1e6) / 1e6 + 0, Math.round(pixel.v * 1e6) / 1e6 + 0];
  };
  expect(at(CAVE, -108, -100)).toEqual([16, 160]);
  expect(at(CAVE, -80, -74)).toEqual([240, -48]);
  expect(at(HUT_B, -140, -79)).toEqual([32, 24]);
  expect(at(HUT_B, -137, -83)).toEqual([0, 48]);
  expect(at(HUT_B, -143, -75)).toEqual([64, 0]);
  expect(at(HOUSE[0]!, -100, -152)).toEqual([8, 24]);
});

// From docs/data-sources.md: the entrance pin of the Crow's Perch werewolf lair lands on the north-west tip of the drawn cave.
test("the werewolf lair's entrance pin maps to pixel (397.9, 171.2) of its picture", () => {
  const lair = mapped({
    id: "lair",
    name: "novigrad_cp10_werewolf_lair",
    centre: { x: -375.8627014160156, y: 542.002197265625 },
    yaw: 0,
    metresPerPixel: 0.091552734375,
    footprint: rect(-420, 495, -330, 590),
    minZ: -19.5133,
    maxZ: 9.3368,
    image: { path: "floors-0/novigrad_cp10_werewolf_lair.webp", width: 992, height: 992 },
  });
  const pixel = worldToFloor(lair, { x: -384.84429931640625, y: 571.7430419921875 });
  expect(pixel.u).toBeCloseTo(397.897, 2);
  expect(pixel.v).toBeCloseTo(171.151, 2);
});

// Without pictures at hand the shared floor rule is the footprint and height range alone.
const locateFloor = (
  of: ReturnType<typeof index>,
  position: { readonly x: number; readonly y: number; readonly z: number },
) =>
  locateOnPicture(
    of.interiors.flatMap(({ floors }) => floors),
    () => undefined,
    position,
  );

test("locateFloor tells stacked floors apart by height", () => {
  expect(locateFloor(INDEX, { x: -100, y: -150, z: 21 })?.id).toBe("house.1");
  expect(locateFloor(INDEX, { x: -100, y: -150, z: 24 })?.id).toBe("house.2");
  // Up to 0.12 m under a floor's bottom stands on it; above its top does not.
  expect(locateFloor(INDEX, { x: -100, y: -150, z: 22.9 })?.id).toBe("house.2");
  expect(locateFloor(INDEX, { x: -100, y: -150, z: 22.85 })).toBeUndefined();
  expect(locateFloor(INDEX, { x: -100, y: -150, z: 23 })?.id).toBe("house.2");
  expect(locateFloor(INDEX, { x: -103.5, y: -150, z: 24 })?.id).toBe("house.2");
  expect(locateFloor(INDEX, { x: -103.5, y: -150, z: 21 })).toBeUndefined();
  expect(locateFloor(INDEX, { x: 0, y: 0, z: 0 })).toBeUndefined();
  expect(isMapped(locateFloor(INDEX, { x: -180, y: -180, z: 1 })!)).toBe(false);
});

test("where volumes overlap, locateFloor takes the one with the smaller height range", () => {
  const tall = { ...CAVE, id: "tall", minZ: 0, maxZ: 10 };
  const low = { ...CAVE, id: "low", minZ: 2, maxZ: 5 };
  const overlapping = index([interior("a", [tall]), interior("b", [low])]);
  expect(locateFloor(overlapping, { x: -80, y: -100, z: 3 })?.id).toBe("low");
  expect(locateFloor(overlapping, { x: -80, y: -100, z: 8 })?.id).toBe("tall");
});

test("findFloor returns the interior and the floor's number; entranceFloors picks one floor per pin", () => {
  const found = findFloor(INDEX, Schema.decodeSync(FloorId)("house.2"));
  expect([found?.interior.id, found?.floor.id, found?.number]).toEqual(["house", "house.2", 2]);
  expect(findFloor(INDEX, Schema.decodeSync(FloorId)("nowhere"))).toBeUndefined();
  expect([...entranceFloors(INDEX)]).toEqual([
    ["fixture-land/Entrance/both", "house.1"],
    ["fixture-land/Entrance/far", "cave.t"],
    ["fixture-land/Entrance/twice", "house.1"],
  ]);
});

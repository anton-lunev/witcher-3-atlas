import { Schema } from "effect";
import { expect, test } from "vitest";
import {
  FloorId,
  Interior,
  InteriorEntrance,
  InteriorFloor,
  InteriorIndex,
} from "../../src/data/schema.ts";
import {
  distanceToPolygon,
  entranceFloors,
  findFloor,
  floorToWorld,
  isMapped,
  locateFloor,
  pointInPolygon,
  worldToFloor,
} from "../../src/interiors/model.ts";

const rect = (minX: number, minY: number, maxX: number, maxY: number) => [
  { x: minX, y: minY },
  { x: maxX, y: minY },
  { x: maxX, y: maxY },
  { x: minX, y: maxY },
];
const CAVE = {
  id: "cave.t",
  name: "fixture_cave",
  centre: { x: -80, y: -100 },
  yaw: 0,
  metresPerPixel: 0.125,
  footprint: rect(-110, -120, -50, -80),
  minZ: -5,
  maxZ: 5,
  image: { path: "floors-0/fixture_cave.webp", width: 480, height: 320 },
};
const HUT_B = {
  id: "hutb.f",
  name: "fixture_hut",
  centre: { x: -140, y: -79 },
  yaw: 90,
  metresPerPixel: 0.125,
  footprint: [
    { x: -137, y: -83 },
    { x: -137, y: -75 },
    { x: -143, y: -75 },
    { x: -143, y: -83 },
  ],
  minZ: 12,
  maxZ: 15,
  image: { path: "floors-0/fixture_hut.webp", width: 64, height: 48 },
};
const HOUSE_1 = {
  id: "house.1",
  name: "fixture_house_1",
  centre: { x: -100, y: -150 },
  yaw: 90,
  metresPerPixel: 0.125,
  footprint: rect(-103, -153, -97, -147),
  minZ: 20,
  maxZ: 22.75,
  image: { path: "floors-0/fixture_house_1.webp", width: 48, height: 48 },
};
const HOUSE_2 = {
  id: "house.2",
  name: "fixture_house_2",
  centre: { x: -100, y: -150 },
  yaw: 90,
  metresPerPixel: 0.125,
  footprint: rect(-104, -154, -96, -146),
  minZ: 23,
  maxZ: 26,
  image: { path: "floors-0/fixture_house_2.webp", width: 64, height: 64 },
};
const LOST = {
  id: "lost.t",
  name: "fixture_missing",
  centre: { x: -180, y: -180 },
  yaw: 0,
  metresPerPixel: 0.125,
  footprint: rect(-190, -190, -170, -170),
  minZ: 0,
  maxZ: 4,
};

const entrance = (
  tag: string,
  floorId: string,
  link: "inside" | "nearest",
  distance: number,
): typeof InteriorEntrance.Encoded => ({
  featureId: `fixture-land/Entrance/${tag}`,
  floorId,
  position: { x: 0, y: 0, z: 0 },
  link,
  distance,
});
const interior = (
  id: string,
  floors: ReadonlyArray<typeof InteriorFloor.Encoded>,
  entrances: ReadonlyArray<typeof InteriorEntrance.Encoded> = [],
): typeof Interior.Encoded => ({
  id,
  kind: "component",
  tags: [],
  position: { x: 0, y: 0, z: 0 },
  expansion: "base",
  floors,
  entrances,
  source: {
    bundle: "startup.bundle",
    depotPath: "levels/fixture_land/a.w2l",
    recordIndex: 1,
    contentHash: "0123456789abcdef",
  },
  evidence: { placement: "component-position", footprint: "stored", entrances: "position" },
});
const index = (interiors: ReadonlyArray<typeof Interior.Encoded>): InteriorIndex =>
  Schema.decodeSync(InteriorIndex)({ region: "fixture-land", interiors });
const INDEX = index([
  interior(
    "cave",
    [CAVE],
    [entrance("both", "cave.t", "nearest", 4), entrance("far", "cave.t", "nearest", 10)],
  ),
  interior(
    "house",
    [HOUSE_1, HOUSE_2],
    [
      entrance("both", "house.1", "inside", 0),
      entrance("twice", "house.2", "inside", 0),
      entrance("twice", "house.1", "inside", 0),
    ],
  ),
  interior("hutb", [HUT_B]),
  interior("lost", [LOST]),
]);
const mapped = (value: typeof InteriorFloor.Encoded) => {
  const floor = Schema.decodeSync(InteriorFloor)(value);
  if (!isMapped(floor)) throw new Error("the test floor has no image");
  return floor;
};

test("pointInPolygon handles a rectangle and a concave outline", () => {
  const cave = rect(-110, -120, -50, -80);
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
  const cave = rect(-110, -120, -50, -80);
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
  expect(at(HOUSE_1, -100, -152)).toEqual([8, 24]);
});

test("floorToWorld is the inverse", () => {
  const corner = floorToWorld(mapped(HUT_B), { u: 0, v: 48 });
  expect(corner.x).toBeCloseTo(-137, 9);
  expect(corner.y).toBeCloseTo(-83, 9);
  const opposite = floorToWorld(mapped(HUT_B), { u: 64, v: 0 });
  expect(opposite.x).toBeCloseTo(-143, 9);
  expect(opposite.y).toBeCloseTo(-75, 9);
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

test("locateFloor tells stacked floors apart by height", () => {
  expect(locateFloor(INDEX, { x: -100, y: -150, z: 21 })?.id).toBe("house.1");
  expect(locateFloor(INDEX, { x: -100, y: -150, z: 24 })?.id).toBe("house.2");
  expect(locateFloor(INDEX, { x: -100, y: -150, z: 22.9 })).toBeUndefined();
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

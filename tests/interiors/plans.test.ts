import { Schema } from "effect";
import { expect, test } from "vitest";
import { FloorId, InteriorFloor as floorSchema, InteriorIndex } from "../../src/data/schema.ts";
import {
  BUILDING_MAX_RESOLUTION,
  CAVE_MAX_RESOLUTION,
  drawnAt,
} from "../../src/interiors/overlay.ts";
import {
  findPlan,
  indoorAt,
  indoorLevel,
  levelShown,
  levelFloor,
  levelNumber,
  nearestLevel,
  nearestPlace,
  PLAN_NAME_METRES,
  pictureStem,
  planAt,
  plansOf,
  settlementCaves,
  stacked,
  stopOf,
} from "../../src/interiors/plans.ts";
import {
  cavePiece,
  entrance,
  floor,
  index,
  interior,
  PICTURELESS_INTERIORS,
  rect,
} from "../builders.ts";

const id = (text: string): FloorId => Schema.decodeSync(FloorId)(text);

test("a pin's badge shows only when its floor is not the one drawn at its spot, and points to it", () => {
  const plans = index(PICTURELESS_INTERIORS);
  // a building without entrances: its position stands on the ground floor
  const ground = indoorAt(plans, id("attic.1"))!;
  const upstairs = indoorAt(plans, id("attic.2"))!;
  const cave = indoorAt(INDEX, id("mine.t"))!;
  expect([ground.place, upstairs.place, cave.place]).toEqual(["ground", "above", "below"]);
  expect(levelShown(undefined, new Map())).toEqual({ hidden: false, badge: undefined });
  // nothing drawn: the surface is what the map shows, so only floors off the ground say so
  expect(levelShown(ground, new Map())).toEqual({ hidden: false, badge: undefined });
  expect(levelShown(upstairs, new Map())).toEqual({
    hidden: false,
    badge: { number: 2, direction: "up" },
  });
  expect(levelShown(cave, new Map())).toEqual({
    hidden: false,
    badge: { number: 1, direction: "down" },
  });
  // its own level drawn: no badge
  expect(levelShown(ground, new Map([[ground.plan, 0]]))).toEqual({
    hidden: false,
    badge: undefined,
  });
  expect(levelShown(cave, new Map([[cave.plan, 0]]))).toEqual({ hidden: false, badge: undefined });
  // another level drawn: hidden, its badge pointing from the level drawn, which the selected pin
  // keeps; a floor without a picture shows with its badge
  expect(levelShown(ground, new Map([[ground.plan, 1]]))).toEqual({
    hidden: true,
    badge: { number: 1, direction: "down" },
  });
  expect(levelShown(upstairs, new Map([[upstairs.plan, 0]]))).toEqual({
    hidden: false,
    badge: { number: 2, direction: "up" },
  });
  expect(levelShown(cave, new Map([[cave.plan, 1]]))).toEqual({
    hidden: true,
    badge: { number: 1, direction: "down" },
  });
});

test("no badge is a bare number: every one points up or down", () => {
  const plans = index(PICTURELESS_INTERIORS);
  const floors = [
    ...PICTURELESS_INTERIORS.flatMap(({ floors }) =>
      floors.map((floor) => indoorAt(plans, id(floor.id))),
    ),
    ...["deep.t", "west.t", "east.t", "far.t", "mine.t", "house.1", "house.2"].map((floor) =>
      indoorAt(INDEX, id(floor)),
    ),
  ].flatMap((at) => (at === undefined ? [] : [at]));
  const badges = floors.flatMap((at) =>
    [new Map<string, number>(), ...at.levelNumbers.map((_, level) => new Map([[at.plan, level]]))]
      .map((shown) => levelShown(at, shown).badge)
      .flatMap((badge) => (badge === undefined ? [] : [badge])),
  );
  expect(badges.length).toBeGreaterThan(5);
  expect(badges.filter(({ direction }) => direction !== "down" && direction !== "up")).toEqual([]);
});

test("a floor's place comes from heights: entrance, else a building's position", () => {
  // a building's ground floor is the level its entrance stands at
  const house = findPlan(INDEX, id("house.2"));
  expect(house?.entrances.map(({ level }) => level)).toEqual([0]);
  expect(indoorAt(INDEX, id("house.1"))?.place).toBe("ground");
  expect(indoorAt(INDEX, id("house.2"))?.place).toBe("above");
  // a cave's level that reaches its entrance's height is its entrance level; one under it lies under
  expect(indoorAt(INDEX, id("east.t"))?.place).toBe("ground");
  expect(indoorAt(INDEX, id("east.t"))?.building).toBe(false);
  expect(indoorAt(INDEX, id("mine.t"))?.place).toBe("below");
  // a cave without entrance has no ground height: its picture name tells, else nothing does
  expect(indoorAt(INDEX, id("far.t"))?.place).toBe("below");
  const mansion = index([
    cavePiece("hall", { ...FAR, id: "hall.t", name: "everec_mansion_l0_entrance_hall" }),
  ]);
  expect(indoorAt(mansion, id("hall.t"))?.place).toBe("unknown");
  // a cellar under a building's position is not its ground floor
  const cellar = index([
    interior(
      "cellar",
      [
        floor("cellar.1", "fixture_cellar", { x: 0, y: 0 }, 0, rect(-5, -5, 5, 5), -2.5, 0.3),
        floor("cellar.2", "fixture_cellar_top", { x: 0, y: 0 }, 0, rect(-5, -5, 5, 5), 2.9, 4.8),
      ],
      [],
      { x: 0, y: 0, z: 2.9 },
    ),
  ]);
  expect(["cellar.1", "cellar.2"].map((floor) => indoorAt(cellar, id(floor))?.place)).toEqual([
    "below",
    "ground",
  ]);
  // a house placed by its roof, every floor under its position, keeps its lowest as the ground floor
  const roofed = index([
    interior(
      "roofed",
      [floor("roofed.1", "fixture_hut", { x: 0, y: 0 }, 0, rect(-5, -5, 5, 5), 1.8, 5.2)],
      [],
      { x: 0, y: 0, z: 6.4 },
    ),
  ]);
  expect(indoorAt(roofed, id("roofed.1"))?.place).toBe("ground");
});

// Three pieces of one cave side by side, 30 m pictures at 0.125 m per pixel (240 px), at three
// depths; a fourth piece far away with the same name; a fifth of another cave next to them.
const WEST = floor(
  "west.t",
  "fixture_cave_1",
  { x: 0, y: 0 },
  0,
  rect(-12, -12, 12, 12),
  -3,
  2,
  [240, 240],
);
const EAST = floor(
  "east.t",
  "fixture_cave_2",
  { x: 28, y: 0 },
  0,
  rect(16, -12, 40, 12),
  2,
  18,
  [240, 240],
);
const DEEP = floor(
  "deep.t",
  "fixture_cave_3",
  { x: 28, y: 30 },
  0,
  rect(16, 18, 40, 42),
  -10,
  -2,
  [240, 240],
);
const FAR = floor(
  "far.t",
  "fixture_cave_4",
  { x: 400, y: 0 },
  0,
  rect(388, -12, 412, 12),
  0,
  5,
  [240, 240],
);
const OTHER = floor(
  "mine.t",
  "fixture_mine_1",
  { x: 10, y: 10 },
  0,
  rect(-2, -2, 22, 22),
  -30,
  -20,
  [240, 240],
);
const HOUSE_1 = floor(
  "house.1",
  "fixture_house_1",
  { x: -100, y: -150 },
  90,
  rect(-103, -153, -97, -147),
  20,
  22.75,
  [48, 48],
);
const HOUSE_2 = floor(
  "house.2",
  "fixture_house_2",
  { x: -100, y: -150 },
  90,
  rect(-104, -154, -96, -146),
  23,
  26,
  [64, 64],
);

const INDEX = index([
  cavePiece("west", WEST),
  cavePiece("east", EAST, [entrance("mouth", "east.t", "inside", 0, { x: 30, y: 0, z: 10 })]),
  cavePiece("deep", DEEP),
  cavePiece("far", FAR),
  cavePiece("mine", OTHER, [entrance("shaft", "mine.t", "nearest", 3, { x: 12, y: 12, z: -10 })]),
  cavePiece("elsewhere", { ...WEST, id: "elsewhere.t" }, [], "levels/fixture_land/other.w2l"),
  interior(
    "house",
    [HOUSE_1, HOUSE_2],
    [entrance("door", "house.1", "inside", 0, { x: -100, y: -152, z: 21 })],
  ),
]);

test("the picture name stem drops the piece number", () => {
  expect(pictureStem("Abandoned_Cave_12")).toBe("abandoned_cave");
  expect(pictureStem("kaer_trolde03")).toBe("kaer_trolde");
  expect(pictureStem("everec_mansion_l1_study")).toBe("everec_mansion_l1_study");
});

test("pieces of one cave join by layer, name stem and nearness, whichever piece is opened", () => {
  const plan = findPlan(INDEX, id("west.t"));
  expect(plan?.interiors.map(({ id }) => id).toSorted()).toEqual(["deep", "east", "west"]);
  expect(findPlan(INDEX, id("deep.t"))).toBe(plan);
  expect(findPlan(INDEX, id("far.t"))?.interiors.map(({ id }) => id)).toEqual(["far"]);
  expect(findPlan(INDEX, id("mine.t"))?.interiors.map(({ id }) => id)).toEqual(["mine"]);
  expect(findPlan(INDEX, id("elsewhere.t"))?.interiors.map(({ id }) => id)).toEqual(["elsewhere"]);
  expect(findPlan(INDEX, id("nowhere"))).toBeUndefined();
});

test("side by side pieces make one level, lowest first; stacked floors make one level each", () => {
  const cave = findPlan(INDEX, id("east.t"));
  expect(cave?.levels.map((level) => level.map(({ id }) => id))).toEqual([
    ["deep.t", "west.t", "east.t"],
  ]);
  const house = findPlan(INDEX, id("house.2"));
  expect(house?.levels.map((level) => level.map(({ id }) => id))).toEqual([
    ["house.1"],
    ["house.2"],
  ]);
  expect(indoorLevel(INDEX, id("house.2"))?.level).toBe(1);
});

test("a small piece inside another's loose box is not a floor above it", () => {
  const big = Schema.decodeSync(floorSchema)(
    floor("big", "b", { x: 0, y: 0 }, 0, rect(-40, -40, 40, 40), 0, 5),
  );
  const small = Schema.decodeSync(floorSchema)(
    floor("small", "s", { x: 0, y: 0 }, 0, rect(-5, -5, 5, 5), 6, 9),
  );
  const twin = Schema.decodeSync(floorSchema)(
    floor("twin", "t", { x: 0, y: 0 }, 0, rect(-38, -38, 38, 38), 6, 9),
  );
  expect(stacked(big, small)).toBe(false);
  expect(stacked(big, twin)).toBe(true);
});

test("a plan gathers every linked entrance pin within reach of any of its pieces", () => {
  // The mine's shaft is also 15 m or less from the cave's west and deep pieces, so it is the cave's too.
  const entrances = (floor: string) =>
    findPlan(INDEX, id(floor))?.entrances.map(({ featureId, level }) => [featureId, level]);
  expect(entrances("west.t")).toEqual([
    ["fixture-land/Entrance/mouth", 0],
    ["fixture-land/Entrance/shaft", 0],
  ]);
  expect(entrances("mine.t")).toEqual([["fixture-land/Entrance/shaft", 0]]);
  expect(entrances("house.2")).toEqual([["fixture-land/Entrance/door", 0]]);
});

test("the extractor's levels replace the box rule, and its joined pictures attach to their level", () => {
  const withLevels = Schema.decodeSync(InteriorIndex)({
    region: "fixture-land",
    interiors: [
      // The box rule would stack the deep piece under the others; the drawn pixels say one level.
      cavePiece("west", { ...WEST, level: 0 }),
      cavePiece("east", { ...EAST, level: 1 }),
      cavePiece("deep", { ...DEEP, level: 0 }),
    ],
    levelImages: [
      {
        interior: "deep",
        level: 0,
        image: { path: "plans-0/deep-0.webp", width: 240, height: 480 },
        centre: { x: 14, y: 15 },
        metresPerPixel: 0.125,
      },
    ],
  });
  const plan = findPlan(withLevels, id("west.t"));
  expect(plan?.id).toBe("deep");
  expect(plan?.levels.map((level) => level.map(({ id }) => id))).toEqual([
    ["deep.t", "west.t"],
    ["east.t"],
  ]);
  expect(plan?.images.map((image) => image?.image.path)).toEqual([
    "plans-0/deep-0.webp",
    undefined,
  ]);
  expect(indoorLevel(withLevels, id("east.t"))).toEqual({
    plan,
    level: 1,
    number: 2,
    place: "below",
  });
  expect(indoorLevel(withLevels, id("nowhere"))).toBeUndefined();
  expect(
    plan === undefined ? [] : [levelFloor(plan, 0), levelFloor(plan, 1), levelFloor(plan, 2)],
  ).toEqual(["deep.t", "east.t", undefined]);
});

test("the plan in focus is the smallest drawn one under the point", () => {
  const plans = plansOf(INDEX);
  const cave = findPlan(INDEX, id("west.t"));
  const mine = findPlan(INDEX, id("mine.t"));
  const house = findPlan(INDEX, id("house.1"));
  // The mine's picture lies inside the cave's: the smaller one wins.
  expect(planAt(plans, { x: 10, y: 10 }, () => true)).toBe(mine);
  expect(planAt(plans, { x: 10, y: 10 }, (plan) => plan !== mine)).not.toBe(mine);
  expect(planAt(plans, { x: 28, y: -10 }, () => true)).toBe(cave);
  expect(planAt(plans, { x: -100, y: -150 }, () => true)).toBe(house);
  expect(planAt(plans, { x: 200, y: 200 }, () => true)).toBeUndefined();
  // Inside the cave's box, in the corner its three pieces leave empty: no piece is drawn there.
  expect(planAt(plans, { x: 0, y: 30 }, () => true)).toBeUndefined();
  expect(planAt(plans, { x: 28, y: 30 }, () => true)).toBe(cave);
  if (cave === undefined || house === undefined) throw new Error("Expected both plans");
  expect([drawnAt(cave, CAVE_MAX_RESOLUTION), drawnAt(cave, CAVE_MAX_RESOLUTION * 2)]).toEqual([
    true,
    false,
  ]);
  expect([drawnAt(house, BUILDING_MAX_RESOLUTION), drawnAt(house, CAVE_MAX_RESOLUTION)]).toEqual([
    true,
    false,
  ]);
});

test("a plan takes its name from the nearest place to its middle, within reach", () => {
  const house = findPlan(INDEX, id("house.1"));
  if (house === undefined) throw new Error("Expected the house plan");
  // The house's picture is rect(-104, -154, -96, -146): its middle is (-100, -150).
  const near = { name: "near", position: { x: -100, y: -140 } };
  const nearer = { name: "nearer", position: { x: -95, y: -150 } };
  const far = { name: "far", position: { x: -100, y: -150 + PLAN_NAME_METRES + 1 } };
  expect(nearestPlace(house, [near, far, nearer])?.name).toBe("nearer");
  expect(nearestPlace(house, [far])).toBeUndefined();
  expect(nearestPlace(house, [])).toBeUndefined();
});

test("floors without a picture are choices of their own, by height among the levels", () => {
  const box = rect(-10, -10, 10, 10);
  const tower = index([
    interior("tower", [
      floor("tower.1", "fixture_tower_1", { x: 0, y: 0 }, 0, box, 0, 3, [160, 160]),
      floor("tower.2", "fixture_tower_2", { x: 0, y: 0 }, 0, box, 4, 7),
      floor("tower.3", "fixture_tower_3", { x: 0, y: 0 }, 0, box, 8, 11, [160, 160]),
      floor("tower.4", "fixture_tower_4", { x: 0, y: 0 }, 0, box, 12, 15),
    ]),
  ]);
  const plan = findPlan(tower, id("tower.2"));
  expect(plan?.levels.map((level) => level.map(({ id }) => id))).toEqual([
    ["tower.1"],
    ["tower.3"],
  ]);
  expect(plan?.stops).toEqual([
    { floor: "tower.1", level: 0 },
    { floor: "tower.2", level: undefined },
    { floor: "tower.3", level: 1 },
    { floor: "tower.4", level: undefined },
  ]);
  expect(
    plan === undefined
      ? []
      : ["tower.1", "tower.2", "tower.3", "tower.4"].map((f) => stopOf(plan, id(f))),
  ).toEqual([0, 1, 2, 3]);
  // The second picture is the third floor, as the level picker numbers it.
  expect(plan === undefined ? [] : [levelNumber(plan, 0), levelNumber(plan, 1)]).toEqual([1, 3]);
  // The map draws a floor without a picture as its nearest picture level, the lower on a tie.
  expect(
    plan === undefined
      ? []
      : ["tower.1", "tower.2", "tower.3", "tower.4"].map((f) => nearestLevel(plan, id(f))),
  ).toEqual([0, 0, 1, 1]);
  // A pin on a floor without a picture has no level the map draws, and keeps its floor's number.
  expect(indoorLevel(tower, id("tower.2"))).toEqual({
    plan,
    level: undefined,
    number: 2,
    place: "above",
  });
  expect(indoorLevel(tower, id("tower.3"))).toEqual({
    plan,
    level: 1,
    number: 3,
    place: "above",
  });

  const pictureless = index(PICTURELESS_INTERIORS);
  expect(findPlan(pictureless, id("attic.2"))?.stops).toEqual([
    { floor: "attic.1", level: 0 },
    { floor: "attic.2", level: undefined },
  ]);
  const vault = findPlan(pictureless, id("vault.1"));
  expect(vault?.levels).toEqual([]);
  expect(vault?.stops).toEqual([
    { floor: "vault.2", level: undefined },
    { floor: "vault.1", level: undefined },
  ]);
});

test("a cave lies under a settlement when its box holds three buildings, one per 20,000 m² at least", () => {
  const house = (name: string, x: number) =>
    interior(name, [
      floor(
        `${name}.1`,
        `fixture_${name}`,
        { x, y: 0 },
        0,
        rect(x - 2, -2, x + 2, 2),
        5,
        8,
        [32, 32],
      ),
    ]);
  // 2,000 px at 0.125 m per pixel: a 250 m square of 62,500 m².
  const cave = (name: string, metres: number) =>
    cavePiece(
      name,
      floor(`${name}.t`, `fixture_${name}`, { x: 0, y: 0 }, 0, rect(-10, -10, 10, 10), 0, 3, [
        metres * 8,
        metres * 8,
      ]),
    );
  const town = (metres: number, houses: number) =>
    settlementCaves(
      index([
        cave("sewer", metres),
        ...[-6, 0, 6, 12].slice(0, houses).map((x, at) => house(`h${at}`, x)),
      ]),
    );
  expect([...town(40, 3)]).toEqual(["sewer"]);
  expect([...town(40, 2)]).toEqual([]);
  // Four houses in 62,500 m² are one per 15,625 m²; three are one per 20,833 m², too sparse.
  expect([...town(250, 4)]).toEqual(["sewer"]);
  expect([...town(250, 3)]).toEqual([]);
});

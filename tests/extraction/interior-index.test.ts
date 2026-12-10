import { Schema } from "effect";
import { expect, test } from "vitest";
import { Feature, InteriorIndex, RegionId } from "../../src/data/schema.ts";
import type { Cr2wChunk } from "../../tools/extract/cr2w.ts";
import {
  type InteriorSource,
  buildInteriorIndex,
  textureNames,
} from "../../tools/extract/interiors.ts";
import type { LayerEntity } from "../../tools/extract/layers.ts";
import { feature } from "../builders.ts";
import { caught, corruptInput, round } from "./helpers.ts";

const REGION = Schema.decodeSync(RegionId)("fixture-land");
const HUT_A = "A0000000-00000000-00000000-00000001";
const HUT_B = "A0000000-00000000-00000000-00000002";
const HOUSE = "B0000000-00000000-00000000-00000001";
const CAVE = "C0000000-00000000-00000000-00000001";
const LOST = "D0000000-00000000-00000000-00000001";
const HUT_FLOOR = "E0000000-00000000-00000000-00000001";
const HOUSE_FLOOR_1 = "E0000000-00000000-00000000-00000002";
const HOUSE_FLOOR_2 = "E0000000-00000000-00000000-00000003";
const TRIGGER = "F0000000-00000000-00000000-000000FF";
const TEMPLATE = "fixtures/buildings/hut_interior.w2ent";
const HUTS = "levels/fixture_land/town/huts.w2l";
const HOUSES = "levels/fixture_land/town/house.w2l";
const CAVES = "levels/fixture_land/caves/cave.w2l";

type Triple = readonly [number, number, number];
const xyz = ([x, y, z]: Triple) => ({ x, y, z });
const vector = ([x, y, z]: Triple) => ({ X: x, Y: y, Z: z, W: 1 });
const transform = (
  position: Triple,
  yaw = 0,
  scale: Triple = [1, 1, 1],
): LayerEntity["transform"] => ({
  position: xyz(position),
  positionStored: true,
  rotation: { roll: 0, pitch: 0, yaw },
  scale: xyz(scale),
});
const UNIT_SQUARE = (
  [
    [-0.5, -0.5, 0],
    [0.5, -0.5, 0],
    [0.5, 0.5, 0],
    [-0.5, 0.5, 0],
  ] as const
).map(vector);
const rectAt = (
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  z: number,
): ReadonlyArray<Triple> => [
  [minX, minY, z],
  [maxX, minY, z],
  [maxX, maxY, z],
  [minX, maxY, z],
];
const stored = (points: ReadonlyArray<Triple>, minZ: number, maxZ: number) => ({
  worldPoints: points.map(vector),
  boundingBox: { Min: vector([0, 0, minZ]), Max: vector([0, 0, maxZ]) },
});
const area = (
  index: number,
  guid: string,
  properties: Readonly<Record<string, unknown>>,
): Cr2wChunk => ({
  index,
  className: "CR4InteriorAreaComponent",
  parent: 1,
  properties: { guid, localPoints: UNIT_SQUARE, ...properties },
  tail: new Uint8Array(0),
});
const entity = (
  fields: Partial<LayerEntity> & Pick<LayerEntity, "guid" | "layer">,
): LayerEntity => ({
  bundle: "startup.bundle",
  chunk: 1,
  className: "CEntity",
  tags: [],
  transform: transform([0, 0, 0]),
  template: undefined,
  properties: {},
  components: [],
  ...fields,
});
const source = (
  placed: LayerEntity,
  areas: ReadonlyArray<Cr2wChunk>,
  fromTemplate = false,
): InteriorSource => ({ entity: placed, areas, fromTemplate, layerHash: "0123456789abcdef" });

// One template with one floor: a box 8 m by 6 m, 3 m high, whose centre is 1 m along the entity's +X.
const HUT_AREA = area(2, HUT_FLOOR, {
  transform: { position: xyz([1, 0, 0]), scale: xyz([8, 6, 1]) },
  ...stored(rectAt(-3, -3, 5, 3, 0), 0, 3), // template space: must not be used
  height: 3,
  texture: "fixture_hut",
});
const hutA = source(
  entity({
    guid: HUT_A,
    layer: HUTS,
    chunk: 1,
    transform: transform([-180, -80, 10]),
    template: TEMPLATE,
  }),
  [HUT_AREA],
  true,
);
const hutB = source(
  entity({
    guid: HUT_B,
    layer: HUTS,
    chunk: 2,
    transform: transform([-140, -80, 12], 90),
    template: TEMPLATE,
  }),
  [HUT_AREA],
  true,
);
// Two floors, given upper floor first. The entity is turned 60 degrees and each area 30 more.
const house = source(
  entity({
    guid: HOUSE,
    layer: HOUSES,
    transform: transform([-100, -150, 20], 60),
    tags: ["fx_house"],
  }),
  [
    area(3, HOUSE_FLOOR_2, {
      transform: { position: xyz([0, 0, 3]), rotation: { roll: 0, pitch: 0, yaw: 30 } },
      ...stored(rectAt(-104, -154, -96, -146, 23), 23, 26),
      texture: "fixture_house_2",
    }),
    area(2, HOUSE_FLOOR_1, {
      transform: { rotation: { roll: 0, pitch: 0, yaw: 30 } },
      ...stored(rectAt(-103, -153, -97, -147, 20), 20, 22.75),
      texture: "fixture_house_1",
    }),
  ],
);
// An entity-kind cave: the entity is turned 90 degrees, and the picture must not be.
const cave = source(
  entity({
    guid: CAVE,
    layer: CAVES,
    chunk: 1,
    className: "CR4InteriorAreaEntity",
    transform: transform([-80, -100, -5], 90, [20, 30, 5]),
    properties: { texture: "fixture_cave" },
  }),
  [
    area(2, TRIGGER, {
      transform: { scale: xyz([2, 2, 2]) },
      ...stored(
        [
          [-50, -120, -5],
          [-50, -80, -5],
          [-110, -80, -5],
          [-110, -120, -5],
        ],
        -5,
        5,
      ),
      height: 1,
    }),
  ],
);
const lost = source(
  entity({
    guid: LOST,
    layer: CAVES,
    chunk: 3,
    className: "CR4InteriorAreaEntity",
    transform: transform([-180, -180, 0]),
    properties: { texture: "fixture_missing" },
  }),
  [area(4, TRIGGER, { ...stored(rectAt(-190, -190, -170, -170, 0), 0, 4) })],
);

const SIZES: Readonly<Record<string, readonly [number, number]>> = {
  fixture_hut: [64, 48],
  fixture_house_1: [48, 48],
  fixture_house_2: [64, 64],
  fixture_cave: [480, 320],
};
const imageOf = (name: string) => {
  const size = SIZES[name];
  return size === undefined
    ? undefined
    : { path: `floors-0000000000000000/${name}.webp`, width: size[0], height: size[1] };
};
const PINS = [
  feature("fixture_cave_mouth", "Entrance", -108, -100), // inside the cave
  feature("fixture_cave_back", "Entrance", -80, -74, { z: 13 }), // 6 m north of it and 8 m above: 10 m away
  feature("fixture_house_door", "Entrance", -100, -152, { z: 21 }), // inside both house outlines, in the lower floor's height range
  feature("fixture_far_door", "Entrance", -60, -190), // more than 15 m from everything
  feature("fixture_sign_in_cave", "RoadSign", -80, -100), // not an entrance
];

const build = (sources: ReadonlyArray<InteriorSource>, entrances: ReadonlyArray<Feature> = PINS) =>
  buildInteriorIndex({ region: REGION, metresPerPixel: 0.125, sources, entrances, imageOf });
const result = build([lost, cave, house, hutB, hutA]);
const byId = (id: string) => {
  const found = result.index.interiors.find((interior) => interior.id === id);
  if (found === undefined) throw new Error(`no interior ${id}`);
  return found;
};
const points = (list: ReadonlyArray<{ readonly x: number; readonly y: number }>) =>
  list.map((point) => [round(point.x), round(point.y)]);

test("one template placed twice gives two interiors with their own places and one picture", () => {
  const a = byId(HUT_A);
  const b = byId(HUT_B);
  expect([a.kind, b.kind]).toEqual(["component", "component"]);
  expect(a.floors.map((floor) => floor.id)).toEqual([`${HUT_A}.${HUT_FLOOR}`]);
  expect(b.floors.map((floor) => floor.id)).toEqual([`${HUT_B}.${HUT_FLOOR}`]);
  const [fa, fb] = [a.floors[0]!, b.floors[0]!];
  expect([round(fa.centre.x), round(fa.centre.y), round(fa.yaw)]).toEqual([-179, -80, 0]);
  expect([round(fb.centre.x), round(fb.centre.y), round(fb.yaw)]).toEqual([-140, -79, 90]);
  expect(points(fa.footprint)).toEqual([
    [-183, -83],
    [-175, -83],
    [-175, -77],
    [-183, -77],
  ]);
  expect(points(fb.footprint)).toEqual([
    [-137, -83],
    [-137, -75],
    [-143, -75],
    [-143, -83],
  ]);
  expect([fa.minZ, fa.maxZ, fb.minZ, fb.maxZ]).toEqual([10, 13, 12, 15]);
  expect(fa.image).toEqual({
    path: "floors-0000000000000000/fixture_hut.webp",
    width: 64,
    height: 48,
  });
  expect(fb.image).toEqual(fa.image);
  expect(a.evidence).toEqual({
    placement: "component-position",
    footprint: "computed",
    entrances: "position",
  });
  expect(a.source).toEqual({
    bundle: "startup.bundle",
    depotPath: HUTS,
    recordIndex: 1,
    contentHash: "0123456789abcdef",
  });
  expect(b.source.recordIndex).toBe(2);
});

test("stacked floors keep their stored outlines and are ordered by height", () => {
  const placed = byId(HOUSE);
  expect(placed.floors.map((floor) => floor.id)).toEqual([
    `${HOUSE}.${HOUSE_FLOOR_1}`,
    `${HOUSE}.${HOUSE_FLOOR_2}`,
  ]);
  expect(placed.floors.map((floor) => [floor.minZ, floor.maxZ])).toEqual([
    [20, 22.75],
    [23, 26],
  ]);
  expect(
    placed.floors.map((floor) => [round(floor.centre.x), round(floor.centre.y), round(floor.yaw)]),
  ).toEqual([
    [-100, -150, 90],
    [-100, -150, 90],
  ]);
  expect(points(placed.floors[0]!.footprint)).toEqual([
    [-103, -153],
    [-97, -153],
    [-97, -147],
    [-103, -147],
  ]);
  expect(placed.floors.map((floor) => floor.image?.width)).toEqual([48, 64]);
  expect(placed.evidence).toEqual({
    placement: "component-position",
    footprint: "stored",
    entrances: "position",
  });
  expect([placed.tags, placed.position, placed.expansion]).toEqual([
    ["fx_house"],
    { x: -100, y: -150, z: 20 },
    "base",
  ]);
});

test("an entity-kind cave is centred on its entity and drawn along the world axes", () => {
  const placed = byId(CAVE);
  expect(placed.kind).toBe("entity");
  expect(placed.floors).toHaveLength(1);
  const floor = placed.floors[0]!;
  expect([floor.id, floor.name]).toEqual([`${CAVE}.${TRIGGER}`, "fixture_cave"]);
  expect([
    floor.centre.x,
    floor.centre.y,
    floor.yaw,
    floor.minZ,
    floor.maxZ,
    floor.metresPerPixel,
  ]).toEqual([-80, -100, 0, -5, 5, 0.125]);
  expect(points(floor.footprint)).toEqual([
    [-50, -120],
    [-50, -80],
    [-110, -80],
    [-110, -120],
  ]);
  expect(placed.evidence).toEqual({
    placement: "entity-position",
    footprint: "stored",
    entrances: "position",
  });
});

test("an interior without a stored entity position gets no floor at the origin", () => {
  const unplaced = {
    ...cave,
    entity: {
      ...cave.entity,
      transform: { ...transform([0, 0, 0]), positionStored: false },
    },
  };
  const { index } = build([unplaced]);
  expect(index.interiors).toEqual([]);
});

test("entrance pins are linked by position: inside, else the nearest within 15 m, else not at all", () => {
  expect(byId(CAVE).entrances).toEqual([
    {
      featureId: "fixture-land/Entrance/fixture_cave_back",
      floorId: `${CAVE}.${TRIGGER}`,
      position: { x: -80, y: -74, z: 13 },
      link: "nearest",
      distance: 10,
    },
    {
      featureId: "fixture-land/Entrance/fixture_cave_mouth",
      floorId: `${CAVE}.${TRIGGER}`,
      position: { x: -108, y: -100, z: 0 },
      link: "inside",
      distance: 0,
    },
  ]);
  expect(byId(HOUSE).entrances).toEqual([
    {
      featureId: "fixture-land/Entrance/fixture_house_door",
      floorId: `${HOUSE}.${HOUSE_FLOOR_1}`,
      position: { x: -100, y: -152, z: 21 },
      link: "inside",
      distance: 0,
    },
  ]);
  expect([byId(HUT_A).entrances, byId(HUT_B).entrances, byId(LOST).entrances]).toEqual([
    [],
    [],
    [],
  ]);
  expect(result.unlinkedEntrances).toEqual(["fixture-land/Entrance/fixture_far_door"]);
});

test("a pin inside two volumes is linked to both", () => {
  const upper = source(
    entity({
      guid: "C0000000-00000000-00000000-00000009",
      layer: CAVES,
      chunk: 5,
      className: "CR4InteriorAreaEntity",
      transform: transform([-80, -100, 0]),
      properties: { texture: "fixture_cave" },
    }),
    [area(6, TRIGGER, { ...stored(rectAt(-110, -120, -100, -80, -1), -1, 1) })],
  );
  const both = build([cave, upper], [PINS[0]!]);
  expect(
    both.index.interiors.flatMap((interior) =>
      interior.entrances.map((entry) => [entry.floorId, entry.link]),
    ),
  ).toEqual([
    [`${CAVE}.${TRIGGER}`, "inside"],
    [`C0000000-00000000-00000000-00000009.${TRIGGER}`, "inside"],
  ]);
});

test("a floor without a picture stays in the index and is reported", () => {
  const floor = byId(LOST).floors[0]!;
  expect("image" in floor).toBe(false);
  expect([floor.id, floor.name]).toEqual([`${LOST}.${TRIGGER}`, "fixture_missing"]);
  expect(result.unmapped).toEqual([
    { floor: `${LOST}.${TRIGGER}`, name: "fixture_missing", reason: "missing-texture" },
  ]);
  const nameless = source(
    entity({ guid: "D0000000-00000000-00000000-00000002", layer: CAVES, chunk: 7 }),
    [area(8, HUT_FLOOR, { ...stored(rectAt(-70, -70, -60, -60, 0), 0, 4) })],
  );
  expect(build([nameless], []).unmapped).toEqual([
    {
      floor: `D0000000-00000000-00000000-00000002.${HUT_FLOOR}`,
      name: "",
      reason: "no-texture-name",
    },
  ]);
  expect(textureNames([lost, cave, house, hutB, hutA, nameless])).toEqual([
    "fixture_cave",
    "fixture_house_1",
    "fixture_house_2",
    "fixture_hut",
    "fixture_missing",
  ]);
});

test("entities that share a GUID, and areas that share one inside an entity, get numbered IDs", () => {
  const twin = (layer: string, chunk: number): InteriorSource =>
    source(entity({ guid: HOUSE, layer, chunk }), [
      area(chunk + 2, HUT_FLOOR, {
        ...stored(rectAt(-70, -70, -60, -60, 4), 4, 8),
        texture: "fixture_hut",
      }),
      area(chunk + 1, HUT_FLOOR, {
        ...stored(rectAt(-70, -70, -60, -60, 0), 0, 4),
        texture: "fixture_hut",
      }),
    ]);
  const twins = build(
    [
      twin("levels/fixture_land/b.w2l", 1),
      twin("levels/fixture_land/a.w2l", 9),
      twin("levels/fixture_land/a.w2l", 4),
    ],
    [],
  );
  expect(
    twins.index.interiors.map((interior) => [
      interior.id,
      interior.source.depotPath,
      interior.source.recordIndex,
    ]),
  ).toEqual([
    [`${HOUSE}~1`, "levels/fixture_land/a.w2l", 4],
    [`${HOUSE}~2`, "levels/fixture_land/a.w2l", 9],
    [`${HOUSE}~3`, "levels/fixture_land/b.w2l", 1],
  ]);
  expect(twins.duplicates).toEqual([
    { guid: HOUSE, ids: [`${HOUSE}~1`, `${HOUSE}~2`, `${HOUSE}~3`] },
  ]);
  expect(twins.index.interiors[0]!.floors.map((floor) => [floor.id, floor.minZ])).toEqual([
    [`${HOUSE}~1.${HUT_FLOOR}~1`, 0],
    [`${HOUSE}~1.${HUT_FLOOR}~2`, 4],
  ]);
});

test("an inline area without a stored outline is refused, with the layer named", () => {
  const broken = source(entity({ guid: LOST, layer: CAVES, chunk: 3 }), [
    area(4, TRIGGER, { texture: "fixture_cave" }),
  ]);
  expect(caught(() => build([broken], []))).toMatchObject({ _tag: "CorruptInput", file: CAVES });
});

test("an inline area with an outline but no bounding box is refused, with the layer named", () => {
  const boxless = source(entity({ guid: LOST, layer: CAVES, chunk: 3 }), [
    area(4, TRIGGER, { worldPoints: rectAt(-190, -190, -170, -170, 0).map(vector) }),
  ]);
  expect(corruptInput(() => build([boxless], []))).toMatchObject({
    file: CAVES,
    offset: 0,
    reason: "chunk 4: boundingBox is missing",
  });
});

test("an outline point that is not a finite number is refused, with the layer named", () => {
  const points = [...rectAt(-190, -190, -170, -170, 0).map(vector), { X: Number.NaN, Y: 0, Z: 0 }];
  const broken = source(entity({ guid: LOST, layer: CAVES, chunk: 3 }), [
    area(4, TRIGGER, { ...stored(rectAt(-190, -190, -170, -170, 0), 0, 4), worldPoints: points }),
  ]);
  expect(corruptInput(() => build([broken], []))).toMatchObject({
    file: CAVES,
    offset: 0,
    reason: "chunk 4, record 4 of worldPoints: X is not a finite number",
  });
});

test("a template area with fewer than three local points is refused, with the template named", () => {
  const thin = area(2, HUT_FLOOR, { localPoints: UNIT_SQUARE.slice(0, 2) });
  const placed = source(entity({ guid: HUT_A, layer: HUTS, template: TEMPLATE }), [thin], true);
  expect(corruptInput(() => build([placed], []))).toMatchObject({
    file: TEMPLATE,
    offset: 0,
    reason: "chunk 2: localPoints has 2 points, fewer than three",
  });
});

test("areas from a template of an entity that names no template are refused, with the layer named", () => {
  const orphan = source(entity({ guid: HUT_A, layer: HUTS, chunk: 4 }), [HUT_AREA], true);
  expect(corruptInput(() => build([orphan], []))).toMatchObject({ file: HUTS, offset: 0 });
});

test("an entity that names no template but has no areas from one is accepted by both functions", () => {
  const empty = source(entity({ guid: HUT_A, layer: HUTS, chunk: 4 }), [], true);
  expect(textureNames([empty])).toEqual([]);
  expect(build([empty], []).index.interiors.map((interior) => interior.floors)).toEqual([[]]);
});

test("an area without a stored GUID gets an empty one, numbered when an interior has two", () => {
  const unnamed = (chunk: number, z: number) =>
    area(chunk, "", { guid: undefined, ...stored(rectAt(-70, -70, -60, -60, z), z, z + 4) });
  const one = source(entity({ guid: HOUSE, layer: HOUSES }), [unnamed(2, 0)]);
  const two = source(entity({ guid: CAVE, layer: CAVES }), [unnamed(3, 4), unnamed(2, 0)]);
  expect(
    build([one, two], []).index.interiors.map((interior) =>
      interior.floors.map((floor) => floor.id),
    ),
  ).toEqual([[`${HOUSE}.`], [`${CAVE}.~1`, `${CAVE}.~2`]]);
});

// A box 10 m wide from `minX`, 0 to 10 in Y and 0 to 4 in Z.
const room = (guid: string, layer: string, minX: number) =>
  source(entity({ guid, layer }), [
    area(2, HUT_FLOOR, { ...stored(rectAt(minX, 0, minX + 10, 10, 0), 0, 4) }),
  ]);
const linksIn = (built: ReturnType<typeof build>) =>
  built.index.interiors.map((interior) =>
    interior.entrances.map((entry) => [entry.floorId, entry.link, entry.distance]),
  );

test("a pin equally near two floors is linked to the one with the smaller floor ID", () => {
  // The cave's layer sorts first, so its floor is measured first; the house's floor ID is smaller.
  const between = feature("fixture_between", "Entrance", 15, 5);
  expect(linksIn(build([room(CAVE, CAVES, 0), room(HOUSE, HOUSES, 20)], [between]))).toEqual([
    [[`${HOUSE}.${HUT_FLOOR}`, "nearest", 5]],
    [],
  ]);
});

test("a pin exactly ENTRANCE_NEAREST_METRES from a floor is linked, one just beyond is not", () => {
  const at = feature("fixture_at_limit", "Entrance", 25, 5);
  const beyond = feature("fixture_beyond_limit", "Entrance", 25.001, 5);
  const built = build([room(HOUSE, HOUSES, 0)], [at, beyond]);
  expect(linksIn(built)).toEqual([[[`${HOUSE}.${HUT_FLOOR}`, "nearest", 15]]]);
  expect(built.unlinkedEntrances).toEqual(["fixture-land/Entrance/fixture_beyond_limit"]);
});

test("the index is sorted by ID and survives its own schema", () => {
  expect(result.index.interiors.map((interior) => interior.id)).toEqual([
    HUT_A,
    HUT_B,
    HOUSE,
    CAVE,
    LOST,
  ]);
  expect(result.duplicates).toEqual([]);
  expect(Schema.decodeSync(InteriorIndex)(Schema.encodeSync(InteriorIndex)(result.index))).toEqual(
    result.index,
  );
});

test("a left-out floor is dropped before the entrances are linked, and so is an interior left without floors", () => {
  const skipped = buildInteriorIndex({
    region: REGION,
    metresPerPixel: 0.125,
    sources: [cave, house, hutA],
    entrances: PINS,
    imageOf,
    skipFloors: new Set([`${HOUSE}.${HOUSE_FLOOR_1}`, `${HUT_A}.${HUT_FLOOR}`]),
  });
  expect(skipped.index.interiors.map((interior) => interior.id)).toEqual([HOUSE, CAVE]);
  const kept = skipped.index.interiors.find((interior) => interior.id === HOUSE);
  expect(kept?.floors.map((floor) => floor.id)).toEqual([`${HOUSE}.${HOUSE_FLOOR_2}`]);
  // The door stands in the lower floor's height range: with it gone, the upper floor is nearest.
  expect(kept?.entrances.map((entry) => [entry.floorId, entry.link])).toEqual([
    [`${HOUSE}.${HOUSE_FLOOR_2}`, "nearest"],
  ]);
});

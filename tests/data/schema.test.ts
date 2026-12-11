import { Schema } from "effect";
import { expect, expectTypeOf, test } from "vitest";
import {
  AtlasEntry,
  Feature,
  FeatureId,
  FloorId,
  HerbsFile,
  InteriorFloor,
  LayerPixels,
  LocaleTag,
  ObjectiveId,
  PlanLevelImage,
  QuestId,
  RegionId,
  RegionManifest,
  StringId,
  StringsFile,
  TileCoord,
  TileLayer,
  WorldMetres,
} from "../../src/data/schema.ts";

const feature = {
  id: "velen-novigrad/RoadSign/downwarren",
  sourceTag: "downwarren",
  kind: "pin",
  pinType: "RoadSign",
  position: { x: 1446.26, y: -328.7, z: 9.93 },
  expansion: "base",
  source: {
    bundle: "startup.bundle",
    depotPath: "game/hub_pins/novigrad.w2em",
    recordIndex: 12,
    contentHash: "ba7816bf8f01cfea",
  },
};

const firstLevel = { z: 0, minX: 0, maxX: 0, minY: 0, maxY: 0, absent: [] };

const availableLayer = {
  _tag: "Available",
  kind: "outdoor",
  urlTemplate: "tiles/outdoor-0123456789abcdef/{z}/{x}/{y}.webp",
  tileSize: 512,
  origin: { x: -2000, y: 2000 },
  resolutions: [8, 4],
  levels: [firstLevel, { z: 1, minX: 0, maxX: 1, minY: 0, maxY: 1, absent: [{ x: 1, y: 1 }] }],
};

const manifest = {
  id: "velen-novigrad",
  gameWorld: "novigrad",
  bounds: { minX: -2000, minY: -2000, maxX: 2000, maxY: 2000 },
  layers: [availableLayer, { _tag: "Unavailable", kind: "regional", reason: "not-in-build" }],
  controlPoints: [],
  files: { features: "features.ba7816bf8f01cfea.json" },
};

test("a feature round-trips through decode and encode", () => {
  const decoded = Schema.decodeUnknownSync(Feature)(feature);
  expect(Schema.encodeSync(Feature)(decoded)).toEqual(feature);
  expect("teleportPosition" in decoded).toBe(false);
});

test("a feature with its optional fields round-trips through decode and encode", () => {
  const full = {
    ...feature,
    teleportPosition: { x: 1440.5, y: -331.25, z: 10 },
    nameStringId: "1079710",
  };
  const decoded = Schema.decodeUnknownSync(Feature)(full);
  expect(Schema.encodeSync(Feature)(decoded)).toEqual(full);
});

test("an indoor pin's floor round-trips", () => {
  const indoor = { ...feature, floorId: "velen-novigrad/cave.0001.t" };
  expect(Schema.encodeSync(Feature)(Schema.decodeUnknownSync(Feature)(indoor))).toEqual(indoor);
});

const interiorFloor = {
  id: "velen-novigrad/cave.0001.t",
  name: "cave_01",
  image: { path: "floors-0123456789abcdef/cave_01.webp", width: 512, height: 256 },
  centre: { x: -355, y: -819 },
  yaw: 0,
  metresPerPixel: 0.091552734375,
  footprint: [
    { x: -380, y: -830 },
    { x: -330, y: -830 },
    { x: -330, y: -808 },
  ],
  minZ: -12,
  maxZ: -4,
  level: 2,
};

const levelImage = {
  interior: "velen-novigrad/cave.0001",
  level: 1,
  image: { path: "plans-0123456789abcdef/0123456789abcdef.webp", width: 1024, height: 768 },
  centre: { x: -355.5, y: -819.25 },
  metresPerPixel: 0.091552734375,
};

test("a floor with its level and a joined level picture round-trip", () => {
  expect(Schema.encodeSync(InteriorFloor)(Schema.decodeSync(InteriorFloor)(interiorFloor))).toEqual(
    interiorFloor,
  );
  expect(Schema.encodeSync(PlanLevelImage)(Schema.decodeSync(PlanLevelImage)(levelImage))).toEqual(
    levelImage,
  );
});

test.each([0.5, -1])("a level of %d fails, on a floor and on a joined picture", (level) => {
  expect(() => Schema.decodeSync(InteriorFloor)({ ...interiorFloor, level })).toThrow();
  expect(() => Schema.decodeSync(PlanLevelImage)({ ...levelImage, level })).toThrow();
});

test("a region manifest round-trips, with both layer variants", () => {
  const decoded = Schema.decodeUnknownSync(RegionManifest)(manifest);
  expect(Schema.encodeSync(RegionManifest)(decoded)).toEqual(manifest);
  expect(decoded.layers.map((layer) => layer._tag)).toEqual(["Available", "Unavailable"]);
});

const herbs = {
  region: "velen-novigrad",
  kinds: [
    {
      item: "Celandine",
      tables: ["_herb__Celandine"],
      templates: ["gameplay/containers/herbs/celandine.w2ent"],
      count: 2,
    },
  ],
  floors: [],
  points: { x: [1, 2], y: [3, 4], z: [5, 6] },
  inside: [],
};
const tagA = "D3000000-00000000-00000000-00000001";
const tagB = "D3000000-00000000-00000000-00000002";
const tagC = "D3000000-00000000-00000000-00000003";

test("a herbs file with a tag for every row and its alsoTags round-trips", () => {
  const file = { ...herbs, tags: [tagA, tagB], alsoTags: [[1, tagC]] };
  const decoded = Schema.decodeUnknownSync(HerbsFile)(file);
  expect(Schema.encodeSync(HerbsFile)(decoded)).toEqual(file);
});

test("a herbs file from before the tags existed is accepted", () => {
  expect(() => Schema.decodeSync(HerbsFile)(herbs)).not.toThrow();
});

test.each([[[tagA]], [[tagA, tagB, tagC]]])(
  "a herbs file with %j as tags for two rows fails and names tags",
  (tags) => {
    expect(() => Schema.decodeSync(HerbsFile)({ ...herbs, tags })).toThrow(
      /tags must have one value per herb/,
    );
  },
);

test("an alsoTags row past the last herb fails and names the row", () => {
  expect(() =>
    Schema.decodeSync(HerbsFile)({ ...herbs, tags: [tagA, tagB], alsoTags: [[2, tagC]] }),
  ).toThrow(/row 2 is past the 2 listed/);
});

test("an atlas entry's region may list its worlds", () => {
  const entry = {
    schemaVersion: 1,
    gameBuild: "5.0.1145604",
    regions: [
      {
        id: "white-orchard",
        manifest: "data/regions/white-orchard/manifest.0123456789abcdef.json",
        nameStringIds: [],
        worlds: [
          "levels/prolog_village/prolog_village.w2w",
          "levels/prolog_village_winter/prolog_village.w2w",
        ],
      },
    ],
    locales: [],
    coverage: "data/coverage.0123456789abcdef.json",
    legend: "data/legend.0123456789abcdef.json",
  };
  const decoded = Schema.decodeUnknownSync(AtlasEntry)(entry);
  expect(Schema.encodeSync(AtlasEntry)(decoded)).toEqual(entry);
});

test("a wrong field type fails and names the field", () => {
  const bad = { ...feature, position: { x: "1446.26", y: -328.7, z: 9.93 } };
  expect(() => Schema.decodeUnknownSync(Feature)(bad)).toThrow(/position/);
});

test("an unknown layer tag and an unknown schema version fail", () => {
  expect(() => Schema.decodeUnknownSync(TileLayer)({ _tag: "Pending", kind: "outdoor" })).toThrow(
    /"_tag": "Available".*"_tag": "Unavailable"/,
  );
  expect(() =>
    Schema.decodeUnknownSync(AtlasEntry)({
      schemaVersion: 2,
      gameBuild: "x",
      regions: [],
      locales: [],
      coverage: "c.json",
      legend: "l.json",
    }),
  ).toThrow(/schemaVersion/);
});

test.each([-1, 0.5])("a record index of %d fails", (recordIndex) => {
  const bad = { ...feature, source: { ...feature.source, recordIndex } };
  expect(() => Schema.decodeUnknownSync(Feature)(bad)).toThrow(/recordIndex/);
});

test.each([0, -512, 511.5])("a tile size of %d fails", (tileSize) => {
  expect(() => Schema.decodeUnknownSync(TileLayer)({ ...availableLayer, tileSize })).toThrow(
    /tileSize/,
  );
});

test.each([0, -8])("a resolution of %d fails", (resolution) => {
  expect(() =>
    Schema.decodeUnknownSync(TileLayer)({ ...availableLayer, resolutions: [resolution, 4] }),
  ).toThrow(/resolutions/);
});

test("a layer without resolutions fails", () => {
  expect(() => Schema.decodeUnknownSync(TileLayer)({ ...availableLayer, resolutions: [] })).toThrow(
    /resolutions/,
  );
});

test.each([
  ["ascending", [4, 8]],
  ["an equal pair", [8, 4, 4]],
])("resolutions that are not coarsest first fail: %s", (_, resolutions) => {
  expect(() => Schema.decodeUnknownSync(TileLayer)({ ...availableLayer, resolutions })).toThrow(
    /each resolution must be smaller than the one before it[\s\S]*resolutions/,
  );
});

test("the published Velen resolutions are accepted", () => {
  for (const resolutions of [
    [8.4228515625, 2.105712890625, 1.0528564453125, 0.52642822265625],
    [23.4375, 11.71875, 5.859375, 2.9296875, 1.46484375, 0.732421875, 0.3662109375],
  ]) {
    expect(Schema.decodeUnknownSync(TileLayer)({ ...availableLayer, resolutions })).toMatchObject({
      resolutions,
    });
  }
});

test("bounds whose minimum is past their maximum fail, on each axis", () => {
  const bounds = manifest.bounds;
  expect(() =>
    Schema.decodeUnknownSync(RegionManifest)({ ...manifest, bounds: { ...bounds, minX: 2001 } }),
  ).toThrow(/minX must not be greater than maxX[\s\S]*minX/);
  expect(() =>
    Schema.decodeUnknownSync(RegionManifest)({ ...manifest, bounds: { ...bounds, maxY: -2001 } }),
  ).toThrow(/minY must not be greater than maxY[\s\S]*minY/);
});

test("bounds with zero area are accepted", () => {
  const bounds = { minX: 5, minY: -3, maxX: 5, maxY: -3 };
  expect(Schema.decodeUnknownSync(RegionManifest)({ ...manifest, bounds }).bounds).toEqual(bounds);
});

test("a resolution need not be a whole number", () => {
  const layer = { ...availableLayer, resolutions: [8.4228515625, 0.52642822265625] };
  expect(Schema.encodeSync(TileLayer)(Schema.decodeUnknownSync(TileLayer)(layer))).toEqual(layer);
});

test.each([-1, 0.5])("a level index of %d fails", (z) => {
  const level = { ...firstLevel, z };
  expect(() => Schema.decodeUnknownSync(TileLayer)({ ...availableLayer, levels: [level] })).toThrow(
    /"z"/,
  );
});

test("a tile coordinate is a whole number", () => {
  expect(() => Schema.decodeSync(TileCoord)(0.5)).toThrow(/integer/);
  expect(() =>
    Schema.decodeUnknownSync(TileLayer)({
      ...availableLayer,
      levels: [{ ...firstLevel, absent: [{ x: 0.5, y: 0 }] }],
    }),
  ).toThrow(/absent/);
});

test("a level without tiles has the empty box from 0 to -1", () => {
  const level = { ...firstLevel, maxX: -1, maxY: -1 };
  const layer = { ...availableLayer, levels: [level] };
  expect(Schema.encodeSync(TileLayer)(Schema.decodeUnknownSync(TileLayer)(layer))).toEqual(layer);
});

test("layers are matched exhaustively", () => {
  const describe = (layer: TileLayer): string =>
    TileLayer.match(layer, {
      Available: (a) => `tiles ${a.tileSize}`,
      Unavailable: (u) => `none: ${u.reason}`,
    });
  const [first, second] = Schema.decodeUnknownSync(RegionManifest)(manifest).layers;
  expect(describe(first!)).toBe("tiles 512");
  expect(describe(second!)).toBe("none: not-in-build");
});

test("brands do not mix", () => {
  expectTypeOf<FeatureId>().not.toExtend<RegionId>();
  expectTypeOf<LayerPixels>().not.toExtend<WorldMetres>();
});

test("no brand accepts its unbranded base type", () => {
  expectTypeOf<string>().not.toExtend<RegionId>();
  expectTypeOf<string>().not.toExtend<FeatureId>();
  expectTypeOf<string>().not.toExtend<FloorId>();
  expectTypeOf<string>().not.toExtend<StringId>();
  expectTypeOf<string>().not.toExtend<QuestId>();
  expectTypeOf<string>().not.toExtend<ObjectiveId>();
  expectTypeOf<string>().not.toExtend<LocaleTag>();
  expectTypeOf<number>().not.toExtend<WorldMetres>();
  expectTypeOf<number>().not.toExtend<LayerPixels>();
  expectTypeOf<number>().not.toExtend<TileCoord>();
});

test("a StringId holds a decimal text ID", () => {
  expect(Schema.decodeSync(StringId)("1079710")).toBe("1079710");
});

test.each(["abc", "", "12a", "-5"])("a StringId rejects %j", (input) => {
  expect(Schema.is(StringId)(input)).toBe(false);
});

test("a strings file with a key that is not a StringId fails", () => {
  expect(() =>
    Schema.decodeSync(StringsFile)({ locale: "en", strings: { abc: "Novigrad" } }),
  ).toThrow(/\["strings"\]\["abc"\]/);
});

test("a strings file round-trips", () => {
  const file = { locale: "en", strings: { "1053361": "Novigrad" } };
  expect(Schema.encodeSync(StringsFile)(Schema.decodeSync(StringsFile)(file))).toEqual(file);
  expect(Schema.decodeSync(StringsFile)({ locale: "en", strings: {} })).toEqual({
    locale: "en",
    strings: {},
  });
});

test("the strings table is indexed by StringId only", () => {
  const { strings } = Schema.decodeSync(StringsFile)({
    locale: "en",
    strings: { "1053361": "Novigrad" },
  });
  const id = Schema.decodeSync(StringId)("1053361");
  expectTypeOf(strings[id]).toEqualTypeOf<string | undefined>();
  expectTypeOf<string>().not.toExtend<keyof typeof strings>();
  expect(strings[id]).toBe("Novigrad");
});

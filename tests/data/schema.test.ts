import { Schema } from "effect";
import { expect, expectTypeOf, test } from "vitest";
import {
  AtlasEntry,
  Feature,
  FeatureId,
  LayerPixels,
  RegionId,
  RegionManifest,
  StringId,
  StringsFile,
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

const manifest = {
  id: "velen-novigrad",
  gameWorld: "novigrad",
  bounds: { minX: -2000, minY: -2000, maxX: 2000, maxY: 2000 },
  layers: [
    {
      _tag: "Available",
      kind: "outdoor",
      urlTemplate: "tiles/outdoor-0123456789abcdef/{z}/{x}/{y}.webp",
      tileSize: 512,
      origin: { x: -2000, y: 2000 },
      resolutions: [8, 4],
      levels: [
        { z: 0, minX: 0, maxX: 0, minY: 0, maxY: 0, absent: [] },
        { z: 1, minX: 0, maxX: 1, minY: 0, maxY: 1, absent: [{ x: 1, y: 1 }] },
      ],
    },
    { _tag: "Unavailable", kind: "regional", reason: "not-in-build" },
  ],
  controlPoints: [],
  files: { features: "features.ba7816bf8f01cfea.json" },
};

test("a feature round-trips through decode and encode", () => {
  const decoded = Schema.decodeUnknownSync(Feature)(feature);
  expect(Schema.encodeSync(Feature)(decoded)).toEqual(feature);
  expect("teleportPosition" in decoded).toBe(false);
});

test("a region manifest round-trips, with both layer variants", () => {
  const decoded = Schema.decodeUnknownSync(RegionManifest)(manifest);
  expect(Schema.encodeSync(RegionManifest)(decoded)).toEqual(manifest);
  expect(decoded.layers.map((layer) => layer._tag)).toEqual(["Available", "Unavailable"]);
});

test("a wrong field type fails and names the field", () => {
  const bad = { ...feature, position: { x: "1446.26", y: -328.7, z: 9.93 } };
  expect(() => Schema.decodeUnknownSync(Feature)(bad)).toThrow(/position/);
});

test("an unknown layer tag and an unknown schema version fail", () => {
  expect(() => Schema.decodeUnknownSync(TileLayer)({ _tag: "Pending", kind: "outdoor" })).toThrow();
  expect(() =>
    Schema.decodeUnknownSync(AtlasEntry)({
      schemaVersion: 2,
      gameBuild: "x",
      regions: [],
      locales: [],
      coverage: "c.json",
    }),
  ).toThrow(/schemaVersion/);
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
  const region: RegionId = Schema.decodeSync(RegionId)("velen-novigrad");
  const metres: WorldMetres = Schema.decodeSync(WorldMetres)(12.5);
  // @ts-expect-error a FeatureId is not a RegionId
  const wrongId: RegionId = Schema.decodeSync(FeatureId)("velen-novigrad/RoadSign/x");
  // @ts-expect-error pixels are not metres
  const wrongUnit: WorldMetres = Schema.decodeSync(LayerPixels)(12.5);
  // @ts-expect-error a plain string is not a RegionId
  const plain: RegionId = "velen-novigrad";
  expect([region, metres, wrongId, wrongUnit, plain]).toHaveLength(5);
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
  const plainKey: string = "1053361";
  // @ts-expect-error a plain string does not index the strings table
  const byPlainKey = strings[plainKey];
  expect([strings[id], byPlainKey]).toEqual(["Novigrad", "Novigrad"]);
});

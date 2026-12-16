import { Schema } from "effect";
import { expect, expectTypeOf, test } from "vitest";
import { CoverageReport, FeatureId, LocaleTag, RegionId } from "../../src/data/schema.ts";
import { type Json, stableJson } from "../../tools/extract/json.ts";
import { buildCoverage, createCoverage } from "../../tools/extract/report.ts";
import { caught } from "./helpers.ts";

/** `stableJson` of `value`, decoded, for a readable comparison. */
const json = (value: Json): string => new TextDecoder().decode(stableJson(value));
const region = (id: string): RegionId => Schema.decodeSync(RegionId)(id);

test("stableJson sorts keys at every depth and keeps array order", () => {
  expect(json({ b: 1, a: { d: [3, { z: 1, y: 2 }], c: "x" } })).toBe(
    '{"a":{"c":"x","d":[3,{"y":2,"z":1}]},"b":1}',
  );
  expect(json({ a: 1, Z: 2, "9": 3, "10": 4 })).toBe('{"10":4,"9":3,"Z":2,"a":1}');
  expect(json({ a: undefined, b: null, c: "é" })).toBe('{"b":null,"c":"é"}');
});

test("stableJson orders keys by code unit, not by locale", () => {
  expect(json({ é: 1, z: 2, a: 3, B: 4, "\u{1F43A}": 5, "￿": 6 })).toBe(
    '{"B":4,"a":3,"z":2,"é":1,"\u{1F43A}":5,"￿":6}',
  );
});

test("stableJson escapes strings and keys as JSON.stringify does", () => {
  expect(json({ 'q"\\': 'line\nbreak\t"\u0001', s: "\uD800" })).toBe(
    '{"q\\"\\\\":"line\\nbreak\\t\\"\\u0001","s":"\\ud800"}',
  );
});

test("stableJson writes -0 as 0 and keeps an own __proto__ key", () => {
  expect(json({ a: -0 })).toBe('{"a":0}');
  expect(json(JSON.parse('{"z":1,"__proto__":{"b":2,"a":1}}'))).toBe(
    '{"__proto__":{"a":1,"b":2},"z":1}',
  );
});

test("stableJson refuses a number JSON cannot hold", () => {
  expect(() => stableJson({ a: Number.NaN })).toThrow();
  expect(() => stableJson([Number.POSITIVE_INFINITY])).toThrow();
  expect(() => stableJson({ a: { b: [1, Number.NEGATIVE_INFINITY] } })).toThrow(
    "-Infinity is not a finite number",
  );
});

test("stableJson refuses a hole in an array and a value that reached it untyped", () => {
  const items: Array<Json> = [1, 2];
  items.length = 3;
  expect(() => stableJson({ items })).toThrow("item 2 of an array is undefined");
  const withFunction: { [key: string]: Json } = { a: 1 };
  Object.defineProperty(withFunction, "f", { value: () => 0, enumerable: true });
  expect(() => stableJson(withFunction)).toThrow("a function is not JSON data");
  const withSymbol: Array<Json> = [];
  Object.defineProperty(withSymbol, 0, { value: Symbol("s"), enumerable: true });
  expect(() => stableJson(withSymbol)).toThrow("a symbol is not JSON data");
});

test("values that are not JSON data are not Json", () => {
  expectTypeOf<Map<string, number>>().not.toExtend<Json>();
  expectTypeOf<{ a: Date }>().not.toExtend<Json>();
  expectTypeOf<Uint8Array>().not.toExtend<Json>();
  expectTypeOf<ReadonlyArray<bigint>>().not.toExtend<Json>();
  expectTypeOf<() => number>().not.toExtend<Json>();
  expectTypeOf<ReadonlyArray<undefined>>().not.toExtend<Json>();
  expectTypeOf<CoverageReport>().toExtend<Json>();
});

const input = {
  gameBuild: "5.0.0.1145604",
  sources: [
    { family: "pins", region: region("skellige"), found: 308, emitted: 308 },
    {
      family: "pins",
      region: region("velen-novigrad"),
      found: 419,
      emitted: 417,
      skipped: [{ reason: "no position", count: 2 }],
    },
    { family: "pin-types", found: 31, emitted: 31 },
    { family: "strings", found: 10, emitted: 9, skipped: [{ reason: "missing in en", count: 1 }] },
  ],
  collisions: [],
  unresolved: [],
  encodings: [],
};

test("each family gets a total row with the expected count for a known build", () => {
  const report = buildCoverage(input);
  expect(report.sources).toEqual([
    { family: "pin-types", found: 31, emitted: 31, expected: 35, skipped: [] },
    {
      family: "pins",
      found: 727,
      emitted: 725,
      expected: 1060,
      skipped: [{ reason: "no position", count: 2 }],
    },
    { family: "pins", region: "skellige", found: 308, emitted: 308, skipped: [] },
    {
      family: "pins",
      region: "velen-novigrad",
      found: 419,
      emitted: 417,
      skipped: [{ reason: "no position", count: 2 }],
    },
    { family: "strings", found: 10, emitted: 9, skipped: [{ reason: "missing in en", count: 1 }] },
  ]);
  expect(() => Schema.encodeSync(CoverageReport)(report)).not.toThrow();
});

test("the report includes the documented tile, interior and quest counts for a known build", () => {
  const counts = {
    "regional-tiles": 838,
    "outdoor-tiles": 1610,
    "interior-textures": 1025,
    quests: 416,
    "quest-objectives": 3380,
    "quest-pins": 4715,
    "quest-starts": 326,
  };
  const report = buildCoverage({
    ...input,
    sources: Object.keys(counts).map((family) => ({ family, found: 0, emitted: 0 })),
  });
  expect(
    Object.fromEntries(report.sources.map(({ family, expected }) => [family, expected])),
  ).toEqual(counts);
});

test("an unknown build has no expected counts", () => {
  const report = buildCoverage({ ...input, gameBuild: "0.0.0.1" });
  expect(report.sources.every((source) => !("expected" in source))).toBe(true);
});

test("a family named like a key of every object has no expected count", () => {
  const report = buildCoverage({
    ...input,
    sources: [
      { family: "constructor", found: 1, emitted: 1 },
      { family: "toString", found: 1, emitted: 1 },
    ],
  });
  expect(report.sources.every((source) => !("expected" in source))).toBe(true);
  expect(buildCoverage({ ...input, gameBuild: "__proto__" }).sources[0]).not.toHaveProperty(
    "expected",
  );
});

test("the report does not depend on the order of its input", () => {
  const reversed = { ...input, sources: input.sources.toReversed() };
  expect(json(buildCoverage(reversed))).toBe(json(buildCoverage(input)));
});

test("an empty report has empty lists", () => {
  expect(
    buildCoverage({
      gameBuild: "0.0.0.1",
      sources: [],
      collisions: [],
      unresolved: [],
      encodings: [],
    }),
  ).toEqual({ gameBuild: "0.0.0.1", sources: [], collisions: [], unresolved: [], encodings: [] });
});

test("skipped reasons are merged across rows, sorted by code unit, and a zero count is left out", () => {
  const report = buildCoverage({
    ...input,
    sources: [
      {
        family: "areas",
        found: 5,
        emitted: 1,
        skipped: [
          { reason: "world file not in the build", count: 1 },
          { reason: "Unnamed", count: 1 },
        ],
      },
      {
        family: "areas",
        found: 2,
        emitted: 0,
        skipped: [
          { reason: "world file not in the build", count: 1 },
          { reason: "no name", count: 1 },
          { reason: "world file not in the build", count: 1 },
          { reason: "nothing skipped", count: 0 },
        ],
      },
    ],
  });
  expect(report.sources).toEqual([
    {
      family: "areas",
      found: 7,
      emitted: 1,
      skipped: [
        { reason: "Unnamed", count: 1 },
        { reason: "no name", count: 1 },
        { reason: "world file not in the build", count: 3 },
      ],
    },
  ]);
});

const featureId = (id: string): FeatureId => Schema.decodeSync(FeatureId)(id);
const twins = (regionName: string, kind: string, sourceTag: string) => ({
  region: region(regionName),
  kind,
  sourceTag,
  ids: [
    featureId(`${regionName}/${kind}/${sourceTag}~1`),
    featureId(`${regionName}/${kind}/${sourceTag}~2`),
  ],
});
const details = {
  collisions: [
    twins("velen-novigrad", "Whetstone", "Whetstone"),
    twins("skellige", "RoadSign", "b"),
    twins("skellige", "Harbor", "z"),
  ],
  unresolved: [
    { kind: "string", reference: "9", reason: "not in the English table" },
    {
      kind: "pin-custom-name",
      reference: "game/hub_pins/b.w2em#4",
      reason: "string 2147483713 is not in the English table",
    },
    {
      kind: "pin-custom-name",
      reference: "game/hub_pins/a.w2em#25",
      reason: "string 2147484470 is not in the English table",
    },
  ],
  encodings: [
    {
      region: region("velen-novigrad"),
      layer: "regional" as const,
      setting: "webp q90",
      bytes: 2000,
    },
    {
      region: region("velen-novigrad"),
      layer: "outdoor" as const,
      setting: "webp q90",
      bytes: 1000,
    },
    {
      region: region("skellige"),
      layer: "regional" as const,
      setting: "webp lossless",
      bytes: 3000,
    },
  ],
};

test("collisions, unresolved rows and encodings are sorted", () => {
  const report = buildCoverage({ ...input, ...details });
  expect(
    report.collisions.map((collision) => [collision.region, collision.kind, collision.sourceTag]),
  ).toEqual([
    ["skellige", "Harbor", "z"],
    ["skellige", "RoadSign", "b"],
    ["velen-novigrad", "Whetstone", "Whetstone"],
  ]);
  expect(report.unresolved.map((row) => [row.kind, row.reference])).toEqual([
    ["pin-custom-name", "game/hub_pins/a.w2em#25"],
    ["pin-custom-name", "game/hub_pins/b.w2em#4"],
    ["string", "9"],
  ]);
  expect(report.encodings.map((row) => [row.region, row.layer, row.bytes])).toEqual([
    ["skellige", "regional", 3000],
    ["velen-novigrad", "outdoor", 1000],
    ["velen-novigrad", "regional", 2000],
  ]);
  expect(() => Schema.encodeSync(CoverageReport)(report)).not.toThrow();
});

test("the collector builds the same report from rows added one at a time", () => {
  const coverage = createCoverage();
  for (const row of details.encodings) coverage.encoding(row);
  for (const row of input.sources.toReversed()) coverage.source(row);
  for (const row of details.unresolved) coverage.unresolved(row);
  for (const row of details.collisions) coverage.collision(row);
  expect(coverage.build("5.0.0.1145604")).toEqual(buildCoverage({ ...input, ...details }));
  expect(coverage.build("0.0.0.1")).toEqual(
    buildCoverage({ ...input, ...details, gameBuild: "0.0.0.1" }),
  );
});

test("a report the collector built does not change when rows are added later", () => {
  const coverage = createCoverage();
  coverage.source({ family: "strings", found: 1, emitted: 1 });
  const first = coverage.build("0.0.0.1");
  coverage.source({ family: "areas", found: 2, emitted: 2 });
  coverage.unresolved({ kind: "string", reference: "9", reason: "not in the English table" });
  expect(first.sources).toEqual([{ family: "strings", found: 1, emitted: 1, skipped: [] }]);
  expect(first.unresolved).toEqual([]);
  expect(coverage.build("0.0.0.1").sources).toEqual([
    { family: "areas", found: 2, emitted: 2, skipped: [] },
    { family: "strings", found: 1, emitted: 1, skipped: [] },
  ]);
});

test("the collector refuses a second row for the same family and region, or region and layer", () => {
  const coverage = createCoverage();
  coverage.source({ family: "strings", found: 1, emitted: 1 });
  coverage.source({ family: "pins", region: region("skellige"), found: 1, emitted: 1 });
  coverage.source({ family: "pins", region: region("spiral"), found: 1, emitted: 1 });
  const [encoding] = details.encodings;
  if (encoding === undefined) throw new Error("details has an encoding");
  coverage.encoding(encoding);
  coverage.encoding({ ...encoding, layer: "outdoor" });
  for (const add of [
    () => coverage.source({ family: "strings", found: 2, emitted: 2 }),
    () => coverage.source({ family: "pins", region: region("skellige"), found: 2, emitted: 2 }),
    () => coverage.encoding({ ...encoding, bytes: 1 }),
  ]) {
    const error = caught(add);
    expect(error).toBeInstanceOf(Error);
  }
  // The rows added before the refusals: strings, the pins total, and pins in each of two regions.
  expect(coverage.build("0.0.0.1").sources).toHaveLength(4);
  expect(coverage.build("0.0.0.1").encodings).toHaveLength(2);
});

test("a family with only regional rows gets a total row that sums them", () => {
  const report = buildCoverage({
    ...input,
    gameBuild: "0.0.0.1",
    sources: [
      { family: "pins", region: region("spiral"), found: 2, emitted: 1 },
      { family: "pins", region: region("skellige"), found: 3, emitted: 3 },
    ],
  });
  expect(report.sources).toEqual([
    { family: "pins", found: 5, emitted: 4, skipped: [] },
    { family: "pins", region: "skellige", found: 3, emitted: 3, skipped: [] },
    { family: "pins", region: "spiral", found: 2, emitted: 1, skipped: [] },
  ]);
});

test("a regionless row of a family that also has regional rows counts only in the total", () => {
  const report = buildCoverage({
    ...input,
    gameBuild: "0.0.0.1",
    sources: [
      { family: "pins", region: region("spiral"), found: 2, emitted: 2 },
      { family: "pins", found: 7, emitted: 6, skipped: [{ reason: "x", count: 1 }] },
    ],
  });
  expect(report.sources).toEqual([
    { family: "pins", found: 9, emitted: 8, skipped: [{ reason: "x", count: 1 }] },
    { family: "pins", region: "spiral", found: 2, emitted: 2, skipped: [] },
  ]);
});

const tag = (value: string) => Schema.decodeSync(LocaleTag)(value);
const localeRow = (table: string, fallbacks = 0) => ({
  table,
  tag: tag(table),
  files: [`content/content0/${table}.w3strings`],
  shipped: table === "en",
  fallbacks: { strings: fallbacks, itemStrings: 0 },
});

test("locale rows are sorted by table, refused twice for one table, and absent when there are none", () => {
  const coverage = createCoverage();
  coverage.locale(localeRow("ru", 3));
  coverage.locale(localeRow("en"));
  expect(caught(() => coverage.locale(localeRow("ru")))).toBeInstanceOf(Error);
  const report = coverage.build("0.0.0.1");
  expect(report.locales?.map((row) => row.table)).toEqual(["en", "ru"]);
  expect(Schema.decodeSync(CoverageReport)(report)).toEqual(report);
  expect(createCoverage().build("0.0.0.1")).not.toHaveProperty("locales");
});

test("the coverage schema accepts a report without locales and refuses a locale row without its fallbacks", () => {
  const decode = Schema.decodeUnknownSync(CoverageReport);
  const report = createCoverage().build("0.0.0.1");
  expect(decode(report)).toEqual(report);
  const { fallbacks: _, ...withoutFallbacks } = localeRow("ru");
  expect(() => decode({ ...report, locales: [withoutFallbacks] })).toThrow(/fallbacks/);
  expect(() =>
    decode({ ...report, locales: [{ ...localeRow("ru"), fallbacks: { strings: 1 } }] }),
  ).toThrow(/itemStrings/);
});

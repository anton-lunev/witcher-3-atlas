import { Schema } from "effect";
import { expect, test } from "vitest";
import { CoverageReport, FeatureId, RegionId } from "../../src/data/schema.ts";
import { stableJson } from "../../tools/extract/json.ts";
import { EXPECTED, buildCoverage, createCoverage } from "../../tools/extract/report.ts";
import { text } from "./helpers.ts";

/** `stableJson` of `value`, decoded, for a readable comparison. */
const json = (value: unknown): string => new TextDecoder().decode(stableJson(value));
const region = (id: string): RegionId => Schema.decodeSync(RegionId)(id);

test("stableJson sorts keys at every depth and keeps array order", () => {
  expect(json({ b: 1, a: { d: [3, { z: 1, y: 2 }], c: "x" } })).toBe(
    '{"a":{"c":"x","d":[3,{"y":2,"z":1}]},"b":1}',
  );
  expect(json({ a: 1, Z: 2, "9": 3, "10": 4 })).toBe('{"10":4,"9":3,"Z":2,"a":1}');
  expect(json({ a: undefined, b: null, c: "é" })).toBe('{"b":null,"c":"é"}');
});

test("stableJson writes UTF-8 without whitespace or a trailing newline", () => {
  expect(stableJson({ c: "é", a: [true, false] })).toEqual(text('{"a":[true,false],"c":"é"}'));
  expect(json([])).toBe("[]");
  expect(json({})).toBe("{}");
});

test("stableJson orders keys by code unit, not by locale", () => {
  expect(json({ é: 1, z: 2, a: 3, B: 4, "\u{1F43A}": 5, "￿": 6 })).toBe(
    '{"B":4,"a":3,"z":2,"é":1,"\u{1F43A}":5,"￿":6}',
  );
});

test("stableJson sorts the keys of objects inside nested arrays", () => {
  expect(json([[{ b: 1, a: 2 }], [], [{ d: [{ f: 1, e: 2 }] }]])).toBe(
    '[[{"a":2,"b":1}],[],[{"d":[{"e":2,"f":1}]}]]',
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
  expect(json(Object.assign(Object.create(null), { b: 1, a: 2 }))).toBe('{"a":2,"b":1}');
});

test("stableJson refuses a number JSON cannot hold", () => {
  expect(() => stableJson({ a: Number.NaN })).toThrow();
  expect(() => stableJson([Number.POSITIVE_INFINITY])).toThrow();
  expect(() => stableJson({ a: { b: [1, Number.NEGATIVE_INFINITY] } })).toThrow("a.b[1]");
});

test("stableJson refuses values that are not JSON data", () => {
  for (const value of [
    undefined,
    [undefined],
    10n,
    Symbol("s"),
    () => 1,
    new Map([["a", 1]]),
    new Set([1]),
    new Date(0),
    new Uint8Array([1]),
    { [Symbol("s")]: 1 },
  ]) {
    expect(() => stableJson([value])).toThrow(Error);
  }
  expect(() => stableJson(undefined)).toThrow(Error);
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
    { family: "pin-types", found: 31, emitted: 31, expected: 32, skipped: [] },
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

test("an unknown build has no expected counts", () => {
  const report = buildCoverage({ ...input, gameBuild: "0.0.0.1" });
  expect(report.sources.every((source) => !("expected" in source))).toBe(true);
  expect(Object.keys(EXPECTED)).toEqual(["5.0.0.1145604"]);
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

test("EXPECTED holds the counts of the data sources document", () => {
  expect(EXPECTED).toEqual({
    "5.0.0.1145604": {
      pins: 1060,
      "pin-types": 32,
      "regional-tiles": 838,
      "outdoor-tiles": 1610,
      "interior-textures": 1025,
    },
  });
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

test("a family with only a regional row gets a total row too", () => {
  const report = buildCoverage({
    ...input,
    sources: [{ family: "regional-tiles", region: region("skellige"), found: 40, emitted: 38 }],
  });
  expect(report.sources).toEqual([
    { family: "regional-tiles", found: 40, emitted: 38, expected: 838, skipped: [] },
    { family: "regional-tiles", region: "skellige", found: 40, emitted: 38, skipped: [] },
  ]);
});

test("skipped reasons are merged across rows and sorted by code unit", () => {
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

test("two rows of one family and region are merged into one", () => {
  const rows = [
    { family: "pins", region: region("skellige"), found: 3, emitted: 3 },
    {
      family: "pins",
      region: region("skellige"),
      found: 2,
      emitted: 1,
      skipped: [{ reason: "no position", count: 1 }],
    },
  ];
  const forward = buildCoverage({ ...input, sources: rows });
  expect(forward.sources).toEqual([
    {
      family: "pins",
      found: 5,
      emitted: 4,
      expected: 1060,
      skipped: [{ reason: "no position", count: 1 }],
    },
    {
      family: "pins",
      region: "skellige",
      found: 5,
      emitted: 4,
      skipped: [{ reason: "no position", count: 1 }],
    },
  ]);
  expect(buildCoverage({ ...input, sources: rows.toReversed() })).toEqual(forward);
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
  coverage.source({ family: "strings", found: 2, emitted: 2 });
  coverage.unresolved({ kind: "string", reference: "9", reason: "not in the English table" });
  expect(first.sources).toEqual([{ family: "strings", found: 1, emitted: 1, skipped: [] }]);
  expect(first.unresolved).toEqual([]);
  expect(coverage.build("0.0.0.1").sources).toEqual([
    { family: "strings", found: 3, emitted: 3, skipped: [] },
  ]);
});

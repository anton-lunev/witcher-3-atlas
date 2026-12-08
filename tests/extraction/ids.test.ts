import { Schema } from "effect";
import { expect, test } from "vitest";
import { Feature, RegionId } from "../../src/data/schema.ts";
import { type RawFeature, assignFeatureIds, encodeTag } from "../../tools/extract/ids.ts";
import { caught } from "./helpers.ts";

const region = Schema.decodeSync(RegionId)("fixture-land");

const raw = (
  pinType: string,
  sourceTag: string,
  depotPath: string,
  recordIndex: number,
  x: number,
  y = 0,
  z = 0,
): RawFeature => {
  const { id: _id, ...rest } = Schema.decodeSync(Feature)({
    id: "placeholder",
    sourceTag,
    kind: "pin",
    pinType,
    position: { x, y, z },
    expansion: depotPath.startsWith("dlc/") ? "hearts-of-stone" : "base",
    source: { bundle: "fixture.bundle", depotPath, recordIndex, contentHash: "0000000000000000" },
  });
  return rest;
};
const BASE = "game/hub_pins/fixture_land.w2em";
const DLC = "dlc/ep1/data/game/hub_pins/fixture_land.w2em";

test("encodeTag keeps the safe characters and escapes the rest as UTF-8", () => {
  expect(encodeTag("nml_mp_sb11-a")).toBe("nml_mp_sb11-a");
  expect(encodeTag("Repair Table")).toBe("Repair%20Table");
  expect(encodeTag(" harbor_district_noticeboard")).toBe("%20harbor_district_noticeboard");
  expect(encodeTag("a/b~c.d%")).toBe("a%2Fb%7Ec%2Ed%25");
  expect(encodeTag("żółw")).toBe("%C5%BC%C3%B3%C5%82w");
  expect(encodeTag("\u{1F43A}")).toBe("%F0%9F%90%BA");
  expect(encodeTag("")).toBe("");
});

test("no records give no features and no collisions", () => {
  expect(assignFeatureIds(region, [])).toEqual({ features: [], collisions: [] });
});

test("a record alone in its group gets a plain ID and keeps its tag exact", () => {
  const { features, collisions } = assignFeatureIds(region, [
    raw("RoadSign", "Vyzima castle entrance", BASE, 0, 1),
  ]);
  expect(features.map((feature) => feature.id)).toEqual([
    "fixture-land/RoadSign/Vyzima%20castle%20entrance",
  ]);
  expect(features[0]?.sourceTag).toBe("Vyzima castle entrance");
  expect(collisions).toEqual([]);
});

test("the same tag under two pin types is not a collision", () => {
  const { features, collisions } = assignFeatureIds(region, [
    raw("RoadSign", "bald_mountain", BASE, 0, 961.5),
    raw("Harbor", "bald_mountain", BASE, 1, 946.8),
  ]);
  expect(features.map((feature) => feature.id)).toEqual([
    "fixture-land/Harbor/bald_mountain",
    "fixture-land/RoadSign/bald_mountain",
  ]);
  expect(collisions).toEqual([]);
});

test("a shared tag is numbered by depot path, then position, then record", () => {
  const { features, collisions } = assignFeatureIds(region, [
    raw("Whetstone", "Whetstone", BASE, 7, 598.7, 1704.6),
    raw("Whetstone", "Whetstone", BASE, 3, 1455.2, -1208.4),
    raw("Whetstone", "Whetstone", DLC, 9, 2048.3, 1168.9),
    raw("Whetstone", "Whetstone", BASE, 8, 598.7, 1704.6),
    raw("Whetstone", "whetstone", BASE, 1, 0),
  ]);
  const byId = new Map<string, Feature>(features.map((feature) => [feature.id, feature]));
  expect([...byId.keys()]).toEqual([
    "fixture-land/Whetstone/Whetstone~1",
    "fixture-land/Whetstone/Whetstone~2",
    "fixture-land/Whetstone/Whetstone~3",
    "fixture-land/Whetstone/Whetstone~4",
    "fixture-land/Whetstone/whetstone",
  ]);
  expect(byId.get("fixture-land/Whetstone/Whetstone~1")?.source.depotPath).toBe(DLC);
  expect(byId.get("fixture-land/Whetstone/Whetstone~2")?.source.recordIndex).toBe(7);
  expect(byId.get("fixture-land/Whetstone/Whetstone~3")?.source.recordIndex).toBe(8);
  expect(byId.get("fixture-land/Whetstone/Whetstone~4")?.position.x).toBe(1455.2);
  expect(collisions).toEqual([
    {
      region: "fixture-land",
      kind: "Whetstone",
      sourceTag: "Whetstone",
      ids: [
        "fixture-land/Whetstone/Whetstone~1",
        "fixture-land/Whetstone/Whetstone~2",
        "fixture-land/Whetstone/Whetstone~3",
        "fixture-land/Whetstone/Whetstone~4",
      ],
    },
  ]);
});

test("a shared tag at one depot path and X is numbered by Y, and at one Y by Z", () => {
  const { features } = assignFeatureIds(region, [
    raw("Rift", "y", BASE, 1, 5, 2),
    raw("Rift", "y", BASE, 2, 5, -1),
    raw("Rift", "z", BASE, 3, 5, 0, 9),
    raw("Rift", "z", BASE, 4, 5, 0, -3),
  ]);
  expect(features.map((feature) => [feature.id, feature.source.recordIndex])).toEqual([
    ["fixture-land/Rift/y~1", 2],
    ["fixture-land/Rift/y~2", 1],
    ["fixture-land/Rift/z~1", 4],
    ["fixture-land/Rift/z~2", 3],
  ]);
});

// Two shared tags of one pin type, one of another and one tag alone, given out of order.
const MIXED = [
  raw("Whetstone", "Whetstone", BASE, 1, 5),
  raw("Bed", "b", BASE, 3, 1),
  raw("Whetstone", "Whetstone", BASE, 2, 3),
  raw("Bed", "a", BASE, 4, 2),
  raw("Bed", "b", DLC, 5, 0),
  raw("Bed", "a", BASE, 6, 1),
  raw("Bed", "c", BASE, 7, 1),
];

test("each shared tag is one collision, sorted by kind and then source tag", () => {
  const { collisions } = assignFeatureIds(region, MIXED);
  expect(collisions).toEqual([
    {
      region: "fixture-land",
      kind: "Bed",
      sourceTag: "a",
      ids: ["fixture-land/Bed/a~1", "fixture-land/Bed/a~2"],
    },
    {
      region: "fixture-land",
      kind: "Bed",
      sourceTag: "b",
      ids: ["fixture-land/Bed/b~1", "fixture-land/Bed/b~2"],
    },
    {
      region: "fixture-land",
      kind: "Whetstone",
      sourceTag: "Whetstone",
      ids: ["fixture-land/Whetstone/Whetstone~1", "fixture-land/Whetstone/Whetstone~2"],
    },
  ]);
});

test("the result does not depend on the order of the input", () => {
  const forward = assignFeatureIds(region, MIXED);
  const backward = assignFeatureIds(region, MIXED.toReversed());
  expect(backward).toEqual(forward);
  expect(forward.collisions).toHaveLength(3);
});

test("every assigned ID decodes as a FeatureId and is unique", () => {
  const records = Array.from({ length: 50 }, (_, index) =>
    raw("Rift", index % 2 === 0 ? "twin" : `solo ${index}`, BASE, index, index),
  );
  const { features } = assignFeatureIds(region, records);
  expect(new Set(features.map((feature) => feature.id)).size).toBe(50);
  expect(() =>
    Schema.decodeSync(Schema.Array(Feature))(Schema.encodeSync(Schema.Array(Feature))(features)),
  ).not.toThrow();
});

test("two tags that encode to the same text stop the build, naming the ID and both records", () => {
  // `TextEncoder` writes every lone surrogate as U+FFFD, so both tags encode to `%EF%BF%BD`.
  const error = caught(() =>
    assignFeatureIds(region, [raw("Rift", "\uD800", BASE, 4, 1), raw("Rift", "\uDBFF", DLC, 7, 2)]),
  );
  if (!(error instanceof Error)) {
    throw new Error(`expected an Error, got ${String(error)}`);
  }
  expect(error.message).toContain("fixture-land/Rift/%EF%BF%BD");
  expect(error.message).toContain(`${BASE} record 4`);
  expect(error.message).toContain(`${DLC} record 7`);
});

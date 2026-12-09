import { Schema } from "effect";
import { expect, test } from "vitest";
import {
  categoryName,
  featureLabel,
  pinTypeName,
  regionName,
  textOf,
} from "../../src/data/names.ts";
import { AtlasEntry, LegendFile, StringsFile } from "../../src/data/schema.ts";
import { feature } from "../builders.ts";

const strings = Schema.decodeSync(StringsFile)({
  locale: "en",
  strings: { "1053361": "Novigrad", "1079778": "Velen - No Man's Land" },
});
const entry = Schema.decodeSync(AtlasEntry)({
  schemaVersion: 1,
  gameBuild: "0.0.0.1",
  regions: [
    { id: "velen-novigrad", manifest: "m.json", nameStringIds: ["1053361", "1079778"] },
    { id: "spiral", manifest: "s.json", nameStringIds: ["42"] },
    { id: "nameless", manifest: "n.json", nameStringIds: [] },
  ],
  locales: [],
  coverage: "c.json",
  legend: "l.json",
});
const [velen, spiral, nameless] = entry.regions;

test("a region shows every name it has, and its ID when it has none", () => {
  expect(regionName(velen!, strings)).toBe("Novigrad · Velen - No Man's Land");
  expect(regionName(spiral!, strings)).toBe("spiral");
  expect(regionName(nameless!, strings)).toBe("nameless");
  expect(regionName(velen!, undefined)).toBe("velen-novigrad");
});

test("a text is looked up by its ID", () => {
  expect(textOf(strings, velen!.nameStringIds[0])).toBe("Novigrad");
  expect(textOf(strings, spiral!.nameStringIds[0])).toBeUndefined();
  expect(textOf(strings, undefined)).toBeUndefined();
  expect(textOf(undefined, velen!.nameStringIds[0])).toBeUndefined();
});

const legend = Schema.decodeSync(LegendFile)({
  pinTypes: [
    { pinType: "RoadSign", nameStringId: "9000201" },
    { pinType: "Whetstone" },
    { pinType: "Entrance", nameStringId: "77" },
  ],
  categories: [
    { id: "general", nameStringId: "9000210" },
    { id: "exploration", nameStringId: "78" },
    { id: "other" },
  ],
});
const legendStrings = Schema.decodeSync(StringsFile)({
  locale: "en",
  strings: { "9000001": "Fixture Crossing", "9000201": "Signpost", "9000210": "General" },
});
const pin = (pinType: string, tag: string, nameStringId?: string) =>
  feature(tag, pinType, 0, 0, nameStringId === undefined ? {} : { nameStringId });

test("a feature is labelled with its own name, else its type's name, else its tag", () => {
  expect(featureLabel(pin("RoadSign", "fixture_crossing", "9000001"), legendStrings, legend)).toBe(
    "Fixture Crossing",
  );
  expect(featureLabel(pin("RoadSign", "unnamed_sign"), legendStrings, legend)).toBe("Signpost");
  expect(featureLabel(pin("RoadSign", "lost_name", "55"), legendStrings, legend)).toBe("Signpost");
  expect(featureLabel(pin("Whetstone", "Whetstone"), legendStrings, legend)).toBe("Whetstone");
  expect(featureLabel(pin("Entrance", "cave_door"), legendStrings, legend)).toBe("cave_door");
  expect(featureLabel(pin("Zeppelin", "zeppelin_1"), legendStrings, legend)).toBe("zeppelin_1");
});

test("while the strings or the legend are loading the label is the tag", () => {
  expect(featureLabel(pin("RoadSign", "fixture_crossing", "9000001"), undefined, legend)).toBe(
    "fixture_crossing",
  );
  expect(featureLabel(pin("RoadSign", "unnamed_sign"), legendStrings, undefined)).toBe(
    "unnamed_sign",
  );
});

test("pin types and categories have the game's name when the legend and the strings hold it", () => {
  expect([
    pinTypeName("RoadSign", legendStrings, legend),
    pinTypeName("Whetstone", legendStrings, legend),
    pinTypeName("Entrance", legendStrings, legend),
  ]).toEqual(["Signpost", undefined, undefined]);
  expect([
    categoryName("general", legendStrings, legend),
    categoryName("exploration", legendStrings, legend),
    categoryName("other", legendStrings, legend),
    categoryName("buffs", legendStrings, legend),
  ]).toEqual(["General", undefined, undefined, undefined]);
  expect([
    pinTypeName("RoadSign", undefined, legend),
    categoryName("general", legendStrings, undefined),
  ]).toEqual([undefined, undefined]);
});

import { Schema } from "effect";
import { expect, test } from "vitest";
import { regionName, textOf } from "../../src/data/names.ts";
import { AtlasEntry, StringsFile } from "../../src/data/schema.ts";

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

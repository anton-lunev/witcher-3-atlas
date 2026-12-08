import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { Schema } from "effect";
import { expect, test } from "vitest";
import {
  AtlasEntry,
  CoverageReport,
  type Feature,
  FeaturesFile,
  RegionManifest,
  StringsFile,
} from "../../src/data/schema.ts";
import { openBundle } from "../../tools/extract/bundles.ts";
import { openGame } from "../../tools/extract/game.ts";
import { runExtract } from "../../tools/extract/run.ts";
import { buildFixtureGame } from "../../tools/fixtures/build.ts";
import { contentHash } from "../../tools/hash.ts";
import { filesOf, readJson } from "./helpers.ts";

const fixtureGame = (parent = mkdtempSync(join(tmpdir(), "atlas-run-"))): string => {
  const root = join(parent, "game");
  buildFixtureGame(root);
  return root;
};
const emptyDir = (): string => mkdtempSync(join(tmpdir(), "atlas-out-"));
const extract = (gameRoot: string, out: string): Promise<AtlasEntry> =>
  runExtract({ gameRoot, out, detailRegions: ["fixture-land"] });
const load = (out: string) => {
  const atlas = Schema.decodeUnknownSync(AtlasEntry)(readJson(join(out, "atlas.json")));
  const manifestFile = join(out, atlas.regions[0]!.manifest);
  const manifest = Schema.decodeUnknownSync(RegionManifest)(readJson(manifestFile));
  const features = Schema.decodeUnknownSync(FeaturesFile)(
    readJson(join(dirname(manifestFile), manifest.files.features)),
  );
  const strings = Schema.decodeUnknownSync(StringsFile)(
    readJson(join(out, atlas.locales[0]!.strings)),
  );
  const coverage = Schema.decodeUnknownSync(CoverageReport)(readJson(join(out, atlas.coverage)));
  return { atlas, manifest, features, strings, coverage };
};

const BASE_PINS = "game/hub_pins/fixture_land.w2em";
const EXPANSION_PINS = "dlc/ep1/data/game/hub_pins/fixture_land.w2em";
const HASH = /^[0-9a-f]{16}$/;

// One run that the read-only tests share.
const gameRoot = fixtureGame();
const out = emptyDir();
const entry = await extract(gameRoot, out);
const data = load(out);
const featureById = new Map<string, Feature>(
  data.features.features.map((feature) => [feature.id, feature]),
);

test("the output is atlas.json and hashed files under data", () => {
  expect(filesOf(out).map((name) => name.replace(/\.[0-9a-f]{16}\./, ".<hash>."))).toEqual([
    "atlas.json",
    "data/coverage.<hash>.json",
    "data/regions/fixture-land/features.<hash>.json",
    "data/regions/fixture-land/manifest.<hash>.json",
    "data/strings/en.<hash>.json",
  ]);
  for (const name of filesOf(out).filter((file) => file.startsWith("data/"))) {
    expect(name, name).toContain(`.${contentHash(readFileSync(join(out, name)))}.`);
  }
  expect(data.atlas).toEqual(entry);
  expect(readJson(join(out, "atlas.json"))).toEqual({
    schemaVersion: 1,
    gameBuild: "0.0.0.1",
    regions: [
      {
        id: "fixture-land",
        manifest: expect.stringMatching(
          /^data\/regions\/fixture-land\/manifest\.[0-9a-f]{16}\.json$/,
        ),
        nameStringIds: ["9000000"],
      },
    ],
    locales: [
      {
        tag: "en",
        table: "en",
        strings: expect.stringMatching(/^data\/strings\/en\.[0-9a-f]{16}\.json$/),
      },
    ],
    coverage: expect.stringMatching(/^data\/coverage\.[0-9a-f]{16}\.json$/),
  });
});

test("the region manifest has the pins' bounds and both layers unavailable", () => {
  expect(data.manifest).toEqual({
    id: "fixture-land",
    gameWorld: "fixture_land",
    bounds: { minX: -20, minY: -70, maxX: 100, maxY: 50 },
    layers: [
      { _tag: "Unavailable", kind: "regional", reason: "not-extracted" },
      { _tag: "Unavailable", kind: "outdoor", reason: "not-extracted" },
    ],
    controlPoints: [],
    files: { features: expect.stringMatching(/^features\.[0-9a-f]{16}\.json$/) },
  });
  expect(data.features.region).toBe("fixture-land");
});

test("the two same-named pins become ~1 and ~2 with different sources and one collision entry", () => {
  expect([...featureById.keys()]).toEqual([
    "fixture-land/ArmorRepairTable/Repair%20Table",
    "fixture-land/RoadSign/fixture_crossing",
    "fixture-land/Whetstone/Whetstone~1",
    "fixture-land/Whetstone/Whetstone~2",
  ]);
  expect(featureById.get("fixture-land/Whetstone/Whetstone~1")).toMatchObject({
    sourceTag: "Whetstone",
    position: { x: 60, y: -70, z: 3 },
    expansion: "hearts-of-stone",
    source: { bundle: "ep1.bundle", depotPath: EXPANSION_PINS, recordIndex: 0 },
  });
  expect(featureById.get("fixture-land/Whetstone/Whetstone~2")).toMatchObject({
    sourceTag: "Whetstone",
    position: { x: -20, y: 30, z: 2 },
    expansion: "base",
    source: { bundle: "startup.bundle", depotPath: BASE_PINS, recordIndex: 1 },
  });
  expect(data.coverage.collisions).toEqual([
    {
      region: "fixture-land",
      kind: "Whetstone",
      sourceTag: "Whetstone",
      ids: ["fixture-land/Whetstone/Whetstone~1", "fixture-land/Whetstone/Whetstone~2"],
    },
  ]);
});

test("the signpost keeps its position, its teleport position, its name and its source", () => {
  const game = openGame(gameRoot);
  expect(featureById.get("fixture-land/RoadSign/fixture_crossing")).toEqual({
    id: "fixture-land/RoadSign/fixture_crossing",
    sourceTag: "fixture_crossing",
    kind: "pin",
    pinType: "RoadSign",
    position: { x: 100, y: 50, z: 5 },
    teleportPosition: { x: 102, y: 48, z: 5.5 },
    nameStringId: "9000001",
    expansion: "base",
    source: {
      bundle: "startup.bundle",
      depotPath: BASE_PINS,
      recordIndex: 0,
      contentHash: contentHash(game.read(BASE_PINS)),
    },
  });
  game.close();
});

test("a tag with a space and capitals is escaped in the ID and exact in sourceTag", () => {
  const table = featureById.get("fixture-land/ArmorRepairTable/Repair%20Table");
  expect(table).toMatchObject({
    sourceTag: "Repair Table",
    pinType: "ArmorRepairTable",
    source: { depotPath: BASE_PINS, recordIndex: 2 },
  });
  expect(table?.source.contentHash).toMatch(HASH);
  expect(table !== undefined && "nameStringId" in table).toBe(false);
  expect(data.coverage.unresolved).toEqual([
    {
      kind: "pin-custom-name",
      reference: `${BASE_PINS}#2`,
      reason: "string 2147483700 is not in the English table",
    },
  ]);
});

test("the strings file holds only the strings a manifest refers to", () => {
  expect(data.strings).toEqual({
    locale: "en",
    strings: { "9000000": "Fixture Land", "9000001": "Fixture Crossing" },
  });
});

test("the coverage report counts every family", () => {
  expect(data.coverage.gameBuild).toBe("0.0.0.1");
  expect(data.coverage.sources).toEqual([
    { family: "areas", found: 1, emitted: 1, skipped: [] },
    { family: "pin-types", found: 3, emitted: 3, skipped: [] },
    { family: "pins", found: 4, emitted: 4, skipped: [] },
    { family: "pins", region: "fixture-land", found: 4, emitted: 4, skipped: [] },
    { family: "strings", found: 2, emitted: 2, skipped: [] },
  ]);
  expect(data.coverage.encodings).toEqual([]);
});

test("a second run is byte-identical", async () => {
  const again = emptyDir();
  await extract(gameRoot, again);
  expect(filesOf(again)).toEqual(filesOf(out));
  for (const name of filesOf(out)) {
    expect(
      Buffer.compare(readFileSync(join(again, name)), readFileSync(join(out, name))),
      name,
    ).toBe(0);
  }
});

test("a rerun removes what the last run left and keeps other files", async () => {
  const target = emptyDir();
  await extract(gameRoot, target);
  const expected = [...filesOf(target), "robots.txt"].toSorted();
  mkdirSync(join(target, "data", "regions", "old-region"), { recursive: true });
  writeFileSync(
    join(target, "data", "regions", "old-region", "features.0000000000000000.json"),
    "{}",
  );
  writeFileSync(join(target, "data", "strings", "en.0000000000000000.json"), "{}");
  writeFileSync(join(target, "robots.txt"), "User-agent: *\n");
  await extract(gameRoot, target);
  expect(filesOf(target)).toEqual(expected);
});

test("a stage that fails leaves no atlas.json", async () => {
  const root = fixtureGame();
  const target = emptyDir();
  await extract(root, target);
  expect(existsSync(join(target, "atlas.json"))).toBe(true);
  // Damage the stored bytes of the expansion pin file. Discovering the regions only looks the file up;
  // the features stage is the first to read it, after the old output has been deleted.
  const file = join(root, "content", "content0", "bundles", "ep1.bundle");
  const bundle = openBundle(file);
  const stored = bundle.find(EXPANSION_PINS)!;
  bundle.close();
  const bytes = readFileSync(file);
  bytes[stored.offset + 8] = bytes[stored.offset + 8]! ^ 0xff;
  writeFileSync(file, bytes);
  await expect(extract(root, target)).rejects.toMatchObject({
    _tag: "CorruptInput",
    offset: stored.offset,
  });
  expect(existsSync(join(target, "atlas.json"))).toBe(false);
});

test("an output folder that overlaps the game root is refused before anything is deleted", async () => {
  const root = fixtureGame();
  const inside = join(root, "public");
  mkdirSync(inside);
  writeFileSync(join(inside, "atlas.json"), "old");
  await expect(extract(root, inside)).rejects.toMatchObject({
    _tag: "UnsafeOutput",
    out: resolve(inside),
    gameRoot: resolve(root),
  });
  await expect(extract(root, root)).rejects.toMatchObject({ _tag: "UnsafeOutput" });
  await expect(extract(root, join(root, "content", "..", "bin"))).rejects.toMatchObject({
    _tag: "UnsafeOutput",
  });
  expect(readFileSync(join(inside, "atlas.json"), "utf8")).toBe("old");
  // The game root inside <out>/data would be deleted by step 2.
  const outer = emptyDir();
  const nested = fixtureGame(join(outer, "data"));
  await expect(extract(nested, outer)).rejects.toMatchObject({ _tag: "UnsafeOutput" });
  expect(existsSync(join(nested, ".atlas-fixture"))).toBe(true);
});

test("a detail region the game does not have is named", async () => {
  const target = emptyDir();
  const run = runExtract({
    gameRoot,
    out: target,
    detailRegions: ["fixture-land", "velen-novigrad"],
  });
  await expect(run).rejects.toMatchObject({
    _tag: "UnknownRegion",
    region: "velen-novigrad",
    known: ["fixture-land"],
  });
  expect(existsSync(join(target, "atlas.json"))).toBe(false);
});

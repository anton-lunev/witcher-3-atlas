import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Schema } from "effect";
import { expect, test } from "vitest";
import { CoverageReport } from "../../src/data/schema.ts";
import { coverageNotice, describeFailure, isSystemError } from "../../tools/extract/cli.ts";
import {
  CorruptInput,
  ForeignOutput,
  GameNotFound,
  MissingResource,
  UnknownRegion,
  UnsafeOutput,
  UnsupportedVersion,
} from "../../tools/extract/errors.ts";
import { gamePaths } from "../../tools/extract/game.ts";
import { FIXTURE_PARTS } from "../../tools/fixtures/build.ts";
import { WORLD_CLASS, emptyResource, worldDescription } from "../../tools/fixtures/regions.ts";
import { caught, emptyDir, fixtureGame, loadAtlas } from "./helpers.ts";

const cli = (args: ReadonlyArray<string>) =>
  spawnSync(process.execPath, ["tools/extract/cli.ts", ...args], { encoding: "utf8" });

test("each typed error has one line that names what to look at", () => {
  expect(
    describeFailure(
      new UnsupportedVersion({ file: "en.w3strings", found: "163", supported: "164" }),
    ),
  ).toBe("en.w3strings has layout 163; this extractor reads 164");
  expect(
    describeFailure(
      new CorruptInput({ file: "a.bundle", offset: 8, reason: "recorded size differs" }),
    ),
  ).toBe("a.bundle is damaged at offset 8: recorded size differs");
  expect(describeFailure(new MissingResource({ depotPath: "game/world.w2am" }))).toBe(
    "game/world.w2am is not in the game data",
  );
  expect(describeFailure(new UnsafeOutput({ out: "/game/public", gameRoot: "/game" }))).toBe(
    "refusing to write to /game/public: it overlaps the game root /game",
  );
  expect(
    describeFailure(new UnknownRegion({ region: "velen", known: ["skellige", "velen-novigrad"] })),
  ).toBe("no region named velen; the game has: skellige, velen-novigrad");
  const gameRoot = join("games", "witcher");
  expect(describeFailure(new GameNotFound({ gameRoot }))).toBe(
    `no game found at ${gameRoot}: there is no folder ${gamePaths(gameRoot).bundles}`,
  );
  expect(describeFailure(new ForeignOutput({ out: "/site" }))).toBe(
    "/site holds an atlas.json or a data folder that this extractor did not write, so nothing was deleted; choose another --out, or remove atlas.json and data there by hand",
  );
});

const report = (
  gameBuild: string,
  rows: ReadonlyArray<{ family: string; found: number; expected?: number }>,
): CoverageReport =>
  Schema.decodeSync(CoverageReport)({
    gameBuild,
    sources: rows.map((row) => ({ ...row, emitted: row.found, skipped: [] })),
    collisions: [],
    unresolved: [],
    encodings: [],
  });

test("a run whose measured counts differ is told so in one warning line", () => {
  const differing = report("5.0.0.1145604", [
    { family: "areas", found: 11 },
    { family: "pin-types", found: 31, expected: 32 },
    { family: "pins", found: 1060, expected: 1060 },
    { family: "regional-tiles", found: 830, expected: 838 },
  ]);
  expect(coverageNotice(differing, "public/data/coverage.1.json")).toBe(
    "warning: build 5.0.0.1145604 differs from its measured counts: pin-types found 31, expected 32; regional-tiles found 830, expected 838; see public/data/coverage.1.json",
  );
});

test("a build without measured counts gets a note, and one whose counts agree gets nothing", () => {
  const unmeasured = report("0.0.0.1", [{ family: "pins", found: 4 }]);
  expect(coverageNotice(unmeasured, "out/data/coverage.2.json")).toBe(
    "note: build 0.0.0.1 has no measured counts, so its coverage was not compared; see out/data/coverage.2.json",
  );
  const agreeing = report("5.0.0.1145604", [
    { family: "areas", found: 11 },
    { family: "pins", found: 1060, expected: 1060 },
  ]);
  expect(coverageNotice(agreeing, "out/data/coverage.3.json")).toBeUndefined();
});

test("a failed system call is told apart from other errors", () => {
  const missing = caught(() => readFileSync(join(emptyDir(), "none.txt")));
  expect(isSystemError(missing)).toBe(true);
  expect(isSystemError(Object.assign(new Error("busy"), { code: "EBUSY", syscall: "rm" }))).toBe(
    true,
  );
  expect(isSystemError(new Error("plain"))).toBe(false);
  expect(isSystemError(Object.assign(new Error("numbered"), { code: 5, syscall: "rm" }))).toBe(
    false,
  );
  // Node's own argument errors carry a code and no system call: a defect, not a failed call.
  expect(isSystemError(caught(() => Buffer.alloc(-1)))).toBe(false);
  expect(isSystemError({ code: "EACCES", message: "not an Error" })).toBe(false);
  expect(isSystemError(new MissingResource({ depotPath: "a.w2em" }))).toBe(false);
});

test(
  "the command extracts the fixture game and notes the unmeasured build",
  { timeout: 30_000 },
  () => {
    const out = emptyDir();
    const result = cli([
      "--game-root",
      fixtureGame(),
      "--out",
      out,
      "--detail-regions",
      "fixture-land",
    ]);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain(`atlas.json written to ${out} (build 0.0.0.1, regions: 1)`);
    expect(existsSync(join(out, "atlas.json"))).toBe(true);
    expect(result.stderr).toMatch(
      /^note: build 0\.0\.0\.1 has no measured counts, so its coverage was not compared; see .*coverage\.[0-9a-f]{16}\.json\r?\n$/,
    );
  },
);

test("a failed system call prints one line and exits with 1", { timeout: 30_000 }, () => {
  // An output folder that is a file: creating <out>/data fails in the operating system.
  const file = join(emptyDir(), "a-file");
  writeFileSync(file, "");
  const result = cli([
    "--game-root",
    fixtureGame(),
    "--out",
    file,
    "--detail-regions",
    "fixture-land",
  ]);
  expect(result.status).toBe(1);
  expect(result.stderr).toMatch(/^extract failed: E[A-Z]+: [^\n]*\r?\n$/);
});

test("a typed failure prints one line and exits with 1", { timeout: 30_000 }, () => {
  const out = emptyDir();
  const noGame = cli(["--game-root", emptyDir(), "--out", out]);
  expect(noGame.status).toBe(1);
  expect(noGame.stderr).toMatch(/^extract failed: no game found at .*bundles\r?\n$/);
  const foreign = emptyDir();
  writeFileSync(join(foreign, "atlas.json"), "mine");
  const refused = cli(["--game-root", fixtureGame(), "--out", foreign]);
  expect(refused.status).toBe(1);
  expect(refused.stderr).toContain("so nothing was deleted");
  expect(readFileSync(join(foreign, "atlas.json"), "utf8")).toBe("mine");
  const wrongRegion = cli([
    "--game-root",
    fixtureGame(),
    "--out",
    out,
    "--detail-regions",
    "velen-novigrad",
  ]);
  expect(wrongRegion.status).toBe(1);
  expect(wrongRegion.stderr).toContain(
    "extract failed: no region named velen-novigrad; the game has: fixture-land",
  );
  expect(existsSync(join(out, "atlas.json"))).toBe(false);
});

test(
  "omitting --detail-regions extracts every discovered region in detail, and a subset flag narrows it",
  { timeout: 60_000 },
  () => {
    const twoRegions = fixtureGame(undefined, [
      ...FIXTURE_PARTS,
      {
        resources: [
          {
            bundle: "second.bundle",
            path: "dlc/second/activation_second.reddlc",
            compression: 0,
            bytes: worldDescription(
              "AN_Second",
              "dlc\\second\\levels\\second_land\\second_land.w2w",
              "map_location_second",
            ),
          },
          {
            bundle: "second.bundle",
            path: "dlc/second/levels/second_land/second_land.w2w",
            compression: 0,
            bytes: emptyResource(WORLD_CLASS),
          },
        ],
        textures: [],
        strings: [],
      },
    ]);

    const allOut = emptyDir();
    const allRun = cli(["--game-root", twoRegions, "--out", allOut]);
    expect(allRun.status, allRun.stderr).toBe(0);
    expect(allRun.stdout).toContain(`atlas.json written to ${allOut} (build 0.0.0.1, regions: 2)`);
    const allFixture = loadAtlas(allOut, "fixture-land");
    expect(allFixture.atlas.regions.map((region) => region.id)).toEqual([
      "fixture-land",
      "second-land",
    ]);
    expect(allFixture.manifest.layers.map((layer) => layer._tag)).toEqual([
      "Available",
      "Available",
    ]);
    expect(allFixture.manifest.files.interiors).toBeDefined();
    expect(allFixture.manifest.files.quests).toBeDefined();
    expect(loadAtlas(allOut, "second-land").manifest.files.quests).toBeDefined();

    const subsetOut = emptyDir();
    const subsetRun = cli([
      "--game-root",
      twoRegions,
      "--out",
      subsetOut,
      "--detail-regions",
      "fixture-land",
    ]);
    expect(subsetRun.status, subsetRun.stderr).toBe(0);
    expect(loadAtlas(subsetOut, "fixture-land").manifest.files.quests).toBeDefined();
    expect(loadAtlas(subsetOut, "second-land").manifest.files.quests).toBeUndefined();

    const noneOut = emptyDir();
    const noneRun = cli(["--game-root", twoRegions, "--out", noneOut, "--detail-regions", ""]);
    expect(noneRun.status, noneRun.stderr).toBe(0);
    const bareFixture = loadAtlas(noneOut, "fixture-land");
    expect(bareFixture.manifest.layers).toEqual([
      { _tag: "Unavailable", kind: "regional", reason: "not-extracted" },
      { _tag: "Unavailable", kind: "outdoor", reason: "not-extracted" },
    ]);
    expect(bareFixture.manifest.files.interiors).toBeUndefined();
    expect(bareFixture.manifest.files.quests).toBeUndefined();
    expect(loadAtlas(noneOut, "second-land").manifest.files.quests).toBeUndefined();
  },
);

test("a missing --game-root is a usage error", { timeout: 30_000 }, () => {
  const result = cli(["--out", emptyDir()]);
  expect(result.status).toBe(1);
  expect(result.stdout + result.stderr).toContain("--game-root");
});

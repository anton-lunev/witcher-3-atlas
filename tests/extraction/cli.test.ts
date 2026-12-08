import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { describeFailure } from "../../tools/extract/cli.ts";
import {
  CorruptInput,
  MissingResource,
  UnknownRegion,
  UnsafeOutput,
  UnsupportedVersion,
} from "../../tools/extract/errors.ts";
import { buildFixtureGame } from "../../tools/fixtures/build.ts";

const cli = (args: ReadonlyArray<string>) =>
  spawnSync(process.execPath, ["tools/extract/cli.ts", ...args], { encoding: "utf8" });
const fixtureGame = (): string => {
  const root = join(mkdtempSync(join(tmpdir(), "atlas-cli-")), "game");
  buildFixtureGame(root);
  return root;
};
const emptyDir = (): string => mkdtempSync(join(tmpdir(), "atlas-cli-out-"));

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
});

test("the command extracts the fixture game", { timeout: 30_000 }, () => {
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
});

test("a typed failure prints one line and exits with 1", { timeout: 30_000 }, () => {
  const out = emptyDir();
  const noGame = cli(["--game-root", emptyDir(), "--out", out]);
  expect(noGame.status).toBe(1);
  expect(noGame.stderr).toMatch(/extract failed: .* is not in the game data/);
  // --detail-regions defaults to velen-novigrad, which the fixture game does not have.
  const wrongRegion = cli(["--game-root", fixtureGame(), "--out", out]);
  expect(wrongRegion.status).toBe(1);
  expect(wrongRegion.stderr).toContain(
    "extract failed: no region named velen-novigrad; the game has: fixture-land",
  );
  expect(existsSync(join(out, "atlas.json"))).toBe(false);
});

test("a missing --game-root is a usage error", { timeout: 30_000 }, () => {
  const result = cli(["--out", emptyDir()]);
  expect(result.status).toBe(1);
  expect(result.stdout + result.stderr).toContain("--game-root");
});

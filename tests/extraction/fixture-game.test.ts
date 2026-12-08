import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { openGame } from "../../tools/extract/game.ts";
import { decodeStringTable, keyHash } from "../../tools/extract/locales.ts";
import { discoverRegions } from "../../tools/extract/regions.ts";
import { openTextureCache } from "../../tools/extract/textures.ts";
import { buildFixtureGame } from "../../tools/fixtures/build.ts";
import { filesOf } from "./helpers.ts";

test("the fixture game root opens like an installed game", () => {
  const root = join(mkdtempSync(join(tmpdir(), "atlas-fixture-")), "game");
  buildFixtureGame(root);
  const game = openGame(root);
  expect(game.build).toBe("0.0.0.1");
  expect(game.bundles).toEqual(["ep1.bundle", "startup.bundle"]);
  expect(
    game
      .list(".w2em")
      .map((resource) => [resource.bundle, resource.entry.path, resource.entry.compression]),
  ).toEqual([
    ["ep1.bundle", "dlc/ep1/data/game/hub_pins/fixture_land.w2em", 1],
    ["startup.bundle", "game/hub_pins/fixture_land.w2em", 1],
  ]);
  expect(discoverRegions(game)).toEqual([
    {
      id: "fixture-land",
      gameWorld: "fixture_land",
      worldDirs: ["fixture_land"],
      areaNames: ["AN_FixtureLand"],
      nameKeys: ["map_location_fixture_land"],
      pinFiles: [
        { depotPath: "dlc/ep1/data/game/hub_pins/fixture_land.w2em", expansion: "hearts-of-stone" },
        { depotPath: "game/hub_pins/fixture_land.w2em", expansion: "base" },
      ],
      questPinFiles: [],
    },
  ]);
  const cache = openTextureCache(game.textureCache);
  expect(cache.entries).toEqual([]);
  cache.close();
  game.close();
});

test("the fixture has an obfuscated English table and a plain second table", () => {
  const root = join(mkdtempSync(join(tmpdir(), "atlas-fixture-")), "game");
  buildFixtureGame(root);
  const game = openGame(root);
  const en = decodeStringTable(readFileSync(game.stringTable("en")), "en.w3strings");
  const ar = decodeStringTable(readFileSync(game.stringTable("ar")), "ar.w3strings");
  expect([en.languageKey, ar.languageKey]).toEqual([0x43975139, 0]);
  expect([...en.strings]).toEqual([
    [9000000, "Fixture Land"],
    [9000001, "Fixture Crossing"],
    [9000002, "Unused Text"],
  ]);
  expect([...ar.strings]).toEqual([...en.strings]);
  expect(en.keys.get(keyHash("map_location_fixture_land"))).toBe(9000000);
  expect(en.keys.get(keyHash("map_location_fixture_crossing"))).toBe(9000001);
  expect(en.keys.size).toBe(2);
  game.close();
});

test("building twice gives the same bytes, and a folder that is not a fixture is left alone", () => {
  const first = join(mkdtempSync(join(tmpdir(), "atlas-fixture-")), "game");
  const second = join(mkdtempSync(join(tmpdir(), "atlas-fixture-")), "game");
  buildFixtureGame(first);
  buildFixtureGame(second);
  buildFixtureGame(second);
  expect(filesOf(first)).toEqual([
    ".atlas-fixture",
    "bin/x64/witcher3.exe",
    "content/content0/ar.w3strings",
    "content/content0/bundles/ep1.bundle",
    "content/content0/bundles/startup.bundle",
    "content/content0/en.w3strings",
    "content/content0/texture.cache",
  ]);
  expect(filesOf(second)).toEqual(filesOf(first));
  for (const name of filesOf(first)) {
    expect(
      Buffer.compare(readFileSync(join(first, name)), readFileSync(join(second, name))),
      name,
    ).toBe(0);
  }
  const foreign = mkdtempSync(join(tmpdir(), "atlas-foreign-"));
  writeFileSync(join(foreign, "keep.txt"), "mine");
  expect(() => buildFixtureGame(foreign)).toThrow(/atlas-foreign-/);
  expect(readFileSync(join(foreign, "keep.txt"), "utf8")).toBe("mine");
});

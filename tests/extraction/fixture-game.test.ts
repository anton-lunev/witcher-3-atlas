import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import {
  ENGLISH_LANGUAGE_KEY,
  PLAIN_LANGUAGE_KEY,
  keyHash,
  readStringTable,
} from "../../tools/extract/locales.ts";
import { discoverRegions } from "../../tools/extract/regions.ts";
import { openTextureCache } from "../../tools/extract/textures.ts";
import { FIXTURE_PARTS, type FixturePart, buildFixtureGame } from "../../tools/fixtures/build.ts";
import {
  RUSSIAN_LANGUAGE_KEY,
  RUSSIAN_MISSING,
  RUSSIAN_TEXTS,
} from "../../tools/fixtures/locales.ts";
import { pinsPart } from "../../tools/fixtures/pins.ts";
import { contentsOf, emptyDir, filesOf, fixtureGame, openFixture, tempDir } from "./helpers.ts";

// The fixture that the read-only tests share.
const root = fixtureGame();
const game = openFixture(root);
const en = readStringTable(game.stringTable("en"));

test("the fixture game root opens like an installed game", () => {
  expect(game.build).toBe("0.0.0.1");
  expect(game.bundles).toEqual(["ep1.bundle", "startup.bundle"]);
  expect(
    game
      .list(".w2em")
      .map((resource) => [resource.bundle, resource.entry.path, resource.entry.compression]),
  ).toEqual([
    ["ep1.bundle", "dlc/ep1/data/game/hub_pins/fixture_land.w2em", 1],
    ["startup.bundle", "dlc/fixturequests/data/game/hub_pins/fixture_land.w2em", 1],
    ["startup.bundle", "game/hub_pins/fixture_land.w2em", 1],
  ]);
  expect(discoverRegions(game)).toEqual([
    {
      id: "fixture-land",
      gameWorld: "fixture_land",
      worldDirs: ["fixture_land", "fixture_land_winter"],
      worlds: [
        "levels/fixture_land/fixture_land.w2w",
        "levels/fixture_land_winter/fixture_land.w2w",
      ],
      areaNames: ["AN_FixtureLand"],
      nameKeys: ["map_location_fixture_land"],
      pinFiles: [
        { depotPath: "dlc/ep1/data/game/hub_pins/fixture_land.w2em", expansion: "hearts-of-stone" },
        { depotPath: "dlc/fixturequests/data/game/hub_pins/fixture_land.w2em", expansion: "base" },
        { depotPath: "game/hub_pins/fixture_land.w2em", expansion: "base" },
      ],
      questPinFiles: ["game/hub_pins/fixture_land.w2qm"],
    },
  ]);
  const cache = openTextureCache(game.textureCache);
  expect(
    cache.entries.filter(
      (entry) => entry.path.includes("/maps/") || entry.path.includes("/minimaps/"),
    ),
  ).toHaveLength(8);
  cache.close();
});

test("the fixture has an obfuscated English table and a plain second table", () => {
  const ar = readStringTable(game.stringTable("ar"));
  expect([en.languageKey, ar.languageKey]).toEqual([ENGLISH_LANGUAGE_KEY, PLAIN_LANGUAGE_KEY]);
  const expected = FIXTURE_PARTS.flatMap((part) => part.strings)
    .toSorted((a, b) => a.id - b.id)
    .map(({ id, text }) => [id, text]);
  expect([...en.strings]).toEqual(expected);
  expect([...ar.strings]).toEqual([...en.strings]);
  expect(en.keys.get(keyHash("map_location_fixture_land"))).toBe(9000000);
  expect(en.keys.get(keyHash("map_location_fixture_crossing"))).toBe(9000001);
  expect(en.keys.get(keyHash("gwint_card_tooltip_agile_title"))).toBe(9000917);
  expect(en.keys.size).toBe(107);
});

test("the fixture's obfuscated ru table translates a few texts and lacks the missing ones", () => {
  const ru = readStringTable(game.stringTable("ru"));
  expect(ru.languageKey).toBe(RUSSIAN_LANGUAGE_KEY);
  expect([...ru.strings.keys()]).toEqual(
    [...en.strings.keys()].filter((id) => !RUSSIAN_MISSING.has(id)),
  );
  for (const [id, text] of RUSSIAN_TEXTS) expect(ru.strings.get(id)).toBe(text);
  expect(ru.strings.get(9000002)).toBe(en.strings.get(9000002));
  expect([...ru.keys]).toEqual([...en.keys]);
});

test("building twice gives the same bytes, and a folder that is not a fixture is left alone", () => {
  const second = fixtureGame();
  buildFixtureGame(second);
  expect(filesOf(root)).toEqual([
    ".atlas-fixture",
    "bin/x64/witcher3.exe",
    "content/content0/ar.w3strings",
    "content/content0/bundles/ep1.bundle",
    "content/content0/bundles/startup.bundle",
    "content/content0/en.w3strings",
    "content/content0/ru.w3strings",
    "content/content0/scripts/game/components/inventoryComponent.ws",
    "content/content0/scripts/game/gameParams.ws",
    "content/content0/scripts/game/gameplay/containers/container.ws",
    "content/content0/scripts/game/gameplay/effects/effectTypes.ws",
    "content/content0/scripts/game/npc/npc.ws",
    "content/content0/scripts/game/player/playerWitcher.ws",
    "content/content0/scripts/game/types.ws",
    "content/content0/texture.cache",
    "saves/fixture-64-no-playthrough.sav",
    "saves/fixture-64.sav",
    "saves/fixture-66.sav",
    "saves/fixture-68.sav",
    "saves/fixture-other-playthrough.sav",
    "saves/fixture-truncated.sav",
  ]);
  expect(contentsOf(second)).toEqual(contentsOf(root));
  const foreign = emptyDir();
  writeFileSync(join(foreign, "keep.txt"), "mine");
  expect(() => buildFixtureGame(foreign)).toThrow(foreign);
  expect(readFileSync(join(foreign, "keep.txt"), "utf8")).toBe("mine");
});

test("parts that share a depot path, a texture path or a string ID are a plain error that writes nothing", () => {
  const texture = { path: "t/a.xbm", width: 4, height: 4, format: 0, rgba: new Uint8Array(64) };
  const withTexture: FixturePart = { resources: [], textures: [texture], strings: [] };
  const withString: FixturePart = { resources: [], textures: [], strings: [{ id: 7, text: "a" }] };
  const [first] = pinsPart.resources;
  for (const [parts, shared] of [
    [[pinsPart, pinsPart], `the depot path ${first?.path ?? ""}`],
    [[withTexture, withTexture], "the texture path t/a.xbm"],
    [[withString, withString], "the string ID 7"],
  ] as const) {
    const out = emptyDir();
    expect(() => buildFixtureGame(out, parts)).toThrow(`the fixture parts hold ${shared} twice`);
    expect(filesOf(out)).toEqual([]);
  }
});

const build = (...args: ReadonlyArray<string>) =>
  spawnSync(process.execPath, ["tools/fixtures/build.ts", ...args], { encoding: "utf8" });

// Two Node processes: about 0.5 s each alone, up to 3 s each under the full suite's load (measured).
test(
  "the build command writes the fixture to --out, and without it prints its usage",
  {
    timeout: 30_000,
  },
  () => {
    const out = join(tempDir("atlas-build-"), "game");
    const built = build("--out", out);
    expect([built.status, built.stderr]).toEqual([0, ""]);
    expect(contentsOf(out)).toEqual(contentsOf(root));
    const usage = build();
    expect(usage.status).toBe(1);
    expect(usage.stderr).toMatch(/^usage: node tools\/fixtures\/build\.ts --out <dir>\r?\n$/);
  },
);

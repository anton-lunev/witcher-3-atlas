import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { openGame } from "../../tools/extract/game.ts";
import {
  ENGLISH_LANGUAGE_KEY,
  PLAIN_LANGUAGE_KEY,
  keyHash,
  readStringTable,
} from "../../tools/extract/locales.ts";
import { discoverRegions } from "../../tools/extract/regions.ts";
import { openTextureCache } from "../../tools/extract/textures.ts";
import { type FixturePart, buildFixtureGame } from "../../tools/fixtures/build.ts";
import {
  RUSSIAN_LANGUAGE_KEY,
  RUSSIAN_MISSING,
  RUSSIAN_TEXTS,
} from "../../tools/fixtures/locales.ts";
import { pinsPart } from "../../tools/fixtures/pins.ts";
import { contentsOf, emptyDir, filesOf, fixtureGame, tempDir } from "./helpers.ts";

// The fixture that the read-only tests share.
const root = fixtureGame();

test("the fixture game root opens like an installed game", () => {
  const game = openGame(root);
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
  game.close();
});

test("the fixture has an obfuscated English table and a plain second table", () => {
  const game = openGame(root);
  const en = readStringTable(game.stringTable("en"));
  const ar = readStringTable(game.stringTable("ar"));
  expect([en.languageKey, ar.languageKey]).toEqual([ENGLISH_LANGUAGE_KEY, PLAIN_LANGUAGE_KEY]);
  expect([...en.strings]).toEqual([
    [175619, "Innkeeper"],
    [1065949, "Filters"],
    [1065955, "World Map"],
    [9000000, "Fixture Land"],
    [9000001, "Fixture Crossing"],
    [9000002, "Unused Text"],
    [9000200, "Entrance"],
    [9000201, "Signpost"],
    [9000210, "General"],
    [9000211, "Exploration"],
    [9000212, "Buffs"],
    [9000400, "The Fixture Errand"],
    [9000401, "Read the notice at the crossing."],
    [9000402, "Search the old orchard."],
    [9000403, "Side with the miller."],
    [9000404, "Side with the baker."],
    [9000405, "Find the strongbox in the vault."],
    [9000406, "Wait until dusk."],
    [9000407, "Talk to the courier."],
    [9000408, "Follow the wandering trader."],
    [9000409, "Open the sealed door."],
    [9000410, "Report to the outpost."],
    [9000411, "Check the ferry landing."],
    [9000413, "The Fixture Contract"],
    [9000414, "Track the beast."],
    [9000415, "The Wide World"],
    [9000416, "Travel on."],
    [9000417, "A notice at the crossing<br>asks for a helping hand."],
    [9000418, "The miller and the baker each want the orchard."],
    [9000419, "Something has been taking sheep."],
    [9000420, "Suggested level"],
    [9000600, "Honeycomb"],
    [9000601, "Something may be stored inside."],
    [9000602, "Two fixture roads meet here.<br><font color='#ffffff'>Travel</font> starts here."],
    [9000603, "A place to travel from."],
    [9000700, "Fixture Root"],
    [9000701, "Fixture Moss"],
    [9000702, "Fixture Sword"],
    [9000703, "Fixture Map"],
    [9000704, "Fixture Coin"],
    [9000705, "Fixture Bread"],
    [9000706, "Fixture Wine"],
    [9000707, "Fixture Bolt"],
    [9000708, "Fixture Lute"],
    [9000709, "Diagram: Fixture Sword"],
    [9000710, "A loaf for the road."],
    [9000711, "Slashing damage"],
    [9000712, "Critical hit chance"],
    [9000713, "Weight"],
    [9000714, "Required Level"],
    [9000715, "Steel Sword"],
    [9000716, "Crafting Diagram"],
    [9000717, "Relic"],
    [9000718, "Fixture Seal"],
    [9000719, "A new shield may form by $S$% for each piece. Current chance is: $S$%."],
    [9000720, "Shield damage rises by $S$%."],
    [9000721, "Upgrade the piece to unlock its bonuses."],
    [9000722, "Fixture Treasure Chest"],
    [9000723, "Armor"],
    [9000740, "Fixture Gryphon Armor"],
    [9000741, "Diagram: Fixture Gryphon Armor"],
    [9000742, "Fixture Trophy"],
    [9000743, "A grateful errand-giver's token."],
    [9000744, "Fixture Crossbow"],
    [9000745, "Diagram: Fixture Crossbow"],
    [9000746, "Fixture Blade"],
    [9000750, "Fixture Essence"],
    [9000751, "Werewolf"],
    [9000753, "Fixture Fang"],
    [9000754, "Fixture Pouch"],
    [9000760, "Fixture Bandit"],
    [9000761, "Fixture Letter"],
    [9000762, "Fixture Cudgel"],
    [9000763, "Fixture Halberd"],
    [9000764, "Diagram: Fixture Thread"],
    [9000765, "Diagram: Fixture Ingot"],
    [9000766, "Diagram: Fixture Sword (New Game+)"],
    [9000767, "Fixture Saddle"],
    [9000768, "Fixture Lotus"],
    [9000769, "Fixture Pike"],
    [9000770, "Fixture Mongrel"],
    [9000771, "Fixture Pelt"],
    [9000772, "Fixture Warg"],
    [9000773, "Fixture Badge"],
    [9000774, "Fixture Blinders"],
    [9000780, "Fixture Towel"],
    [9000781, "Fixture Ring"],
    [9000782, "Fixture Lantern"],
    [9000783, "Fixture Notice"],
    [9000784, "Fixture Medal"],
    [9000785, "Fixture Spear"],
    [9000786, "Fixture Cup"],
    [9000787, "Fixture Pebble"],
    [9000788, "Fixture Bell"],
    [9000789, "Fixture Rope"],
    [9000790, "Fixture Trinket"],
    [9000791, "Fixture Club"],
    [9000800, "Fixture Smith"],
    [9000801, "Fixture Armorer"],
    [9000802, "Fixture Herbalist"],
    [9000803, "Fixture Innkeeper"],
    [9000810, "Shopkeeper"],
    [9000811, "Buys and sells goods."],
    [9000812, "Blacksmith"],
    [9000813, "Archmaster"],
    [9000814, "Herbalist"],
    [9000815, "Sells herbs and potions."],
    [9000900, "Fixture Lute Card"],
    [9000901, "Fixture Bolt Card"],
    [9000902, "Fixture Hero"],
    [9000903, "Fixture Spy"],
    [9000904, "Fixture King"],
    [9000905, "Nilfgaardian Empire"],
    [9000906, "Northern Realms"],
    [9000907, "Gwent"],
    [9000908, '"A fixture of every table."'],
    [9000909, "Hero"],
    [9000910, "No special card or ability touches this one."],
    [9000911, "Spy"],
    [9000912, "Goes to the rival's side of the table; you draw two more."],
    [9000913, "Faction"],
    [9000914, "Fixture Card Strength"],
    [9000915, "Long Range<br>"],
    [9000916, "Card type"],
    [9001100, "Fixture Beasts"],
    [9001101, "Fixture Wolf"],
    [9001102, "Fixture Hound"],
    [9001103, "Fixture Bat"],
    [9001104, "Fixture Orphan"],
    [9001105, "Fixture Empty Family"],
    [9001110, "The fixture wolf hunts in packs."],
    [9001111, "Later in the story, more about the fixture wolf."],
    [9001112, "A hound a contract asks for."],
    [9001113, "A bat of the add-on."],
    [9001114, "A creature no family lists."],
    [9001120, "Wolf"],
    [9001121, "Bandit"],
    [9001130, "Igni"],
    [9001131, "Aard"],
    [9001132, "Knock-down"],
    [9001133, "Essence"],
    [9001140, "Fixture Beast Oil"],
    [9001141, "Enhanced Fixture Beast Oil"],
    [9001142, "Fixture Vampire Oil"],
    [9001143, "Fixture wolf trophy"],
    [9001144, "Fixture bat mutagen"],
  ]);
  expect([...ar.strings]).toEqual([...en.strings]);
  expect(en.keys.get(keyHash("map_location_fixture_land"))).toBe(9000000);
  expect(en.keys.get(keyHash("map_location_fixture_crossing"))).toBe(9000001);
  expect(en.keys.size).toBe(106);
  game.close();
});

test("the fixture's obfuscated ru table translates a few texts and lacks the missing ones", () => {
  const game = openGame(root);
  const en = readStringTable(game.stringTable("en"));
  const ru = readStringTable(game.stringTable("ru"));
  expect(ru.languageKey).toBe(RUSSIAN_LANGUAGE_KEY);
  expect([...ru.strings.keys()]).toEqual(
    [...en.strings.keys()].filter((id) => !RUSSIAN_MISSING.has(id)),
  );
  for (const [id, text] of RUSSIAN_TEXTS) expect(ru.strings.get(id)).toBe(text);
  expect(ru.strings.get(9000002)).toBe(en.strings.get(9000002));
  expect([...ru.keys]).toEqual([...en.keys]);
  game.close();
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

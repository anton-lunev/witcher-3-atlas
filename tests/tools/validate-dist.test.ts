import { cpSync, existsSync, mkdirSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { Schema } from "effect";
import { beforeAll, expect, test } from "vitest";
import { SceneManifest } from "../../src/data/scene-schema.ts";
import { AtlasEntry, InteriorIndex, RegionId, RegionManifest } from "../../src/data/schema.ts";
import { isListedTile, tilePath } from "../../src/map/tile-path.ts";
import { stableJson } from "../../tools/extract/json.ts";
import { EXPORT_MARKER, runExtract } from "../../tools/extract/run.ts";
import { UI_ELEMENTS, buildUiElements } from "../../tools/extract/ui-elements.ts";
import { FIXTURE_PARTS } from "../../tools/fixtures/build.ts";
import { WOLF_GUID } from "../../tools/fixtures/bestiary.ts";
import { uiElementsPart } from "../../tools/fixtures/ui-elements.ts";
import { writeHashed } from "../../tools/hash.ts";
import { writeRoutePages } from "../../tools/route-pages.ts";
import { packScene } from "../../tools/scene/pack.ts";
import { shareSceneFiles } from "../../tools/scene/stage.ts";
import {
  HOSTING_LIMITS,
  UNDEFINED_STOCK,
  checkSiteOrigin,
  checkWorkerConfig,
  checkWorkerName,
  validateDist,
} from "../../tools/validate-dist.ts";
import {
  emptyDir,
  filesOf,
  fixtureGame,
  readJson,
  tempDir,
  withStageContext,
} from "../extraction/helpers.ts";
import { source } from "../scene/source.ts";

let built: string;
beforeAll(async () => {
  built = emptyDir();
  const atlas = await runExtract({
    gameRoot: fixtureGame(undefined, [...FIXTURE_PARTS, uiElementsPart]),
    out: built,
    detailRegions: ["fixture-land"],
  });
  const frameInput = UI_ELEMENTS.find(({ name }) => name === "frameInput");
  if (frameInput === undefined) throw new Error("missing frameInput extraction rule");
  // The fixture movie has a 10 × 10 frame, so it needs its own expected size.
  const uiElements = await withStageContext(
    {},
    async (context) => {
      const file = await buildUiElements(context, [{ ...frameInput, size: [10, 10] }]);
      if (file === undefined)
        throw new Error("the fixture did not produce an interface elements file");
      cpSync(context.dataDir, join(built, "data"), { recursive: true });
      return `data/${file}`;
    },
    [uiElementsPart],
  );
  writeFileSync(
    join(built, "atlas.json"),
    stableJson(Schema.encodeSync(AtlasEntry)({ ...atlas, uiElements })),
  );
  writeFileSync(join(built, "index.html"), "<!doctype html>");
  writeFileSync(
    join(built, "_headers"),
    "/data/*\n  Cache-Control: public, max-age=31536000, immutable\n",
  );
  writeRoutePages(built);
}, 120_000);

const goodDist = (): string => {
  const copy = join(tempDir("atlas-validate-copy-"), "dist");
  cpSync(built, copy, { recursive: true });
  return copy;
};
const entryOf = (dist: string): AtlasEntry =>
  Schema.decodeUnknownSync(AtlasEntry)(readJson(join(dist, "atlas.json")));
const manifestOf = (path: string): RegionManifest =>
  Schema.decodeUnknownSync(RegionManifest)(readJson(path));
const manifestPathOf = (dist: string): string => join(dist, entryOf(dist).regions[0]!.manifest);
const firstTile = (dist: string): string => {
  const manifestPath = manifestPathOf(dist);
  const layer = manifestOf(manifestPath).layers.flatMap((candidate) =>
    candidate._tag === "Available" ? [candidate] : [],
  )[0]!;
  const level = layer.levels[0]!;
  for (let x = level.minX; x <= level.maxX; x++) {
    for (let y = level.minY; y <= level.maxY; y++) {
      if (!isListedTile(layer, level.z, x, y)) continue;
      return join(dirname(manifestPath), tilePath(layer.urlTemplate, level.z, x, y));
    }
  }
  throw new Error("the fixture has no tile");
};

test("the fixture build is clean and within the hosting limits", () => {
  expect(HOSTING_LIMITS).toEqual({ maxFiles: 20000, maxFileBytes: 26214400 });
  expect(existsSync(join(built, "data", EXPORT_MARKER))).toBe(true);
  expect(validateDist(built)).toEqual([]);
});

test("scene validation follows shared materials, detail chunks and distant models", () => {
  const dist = goodDist();
  const entry = entryOf(dist);
  const dir = join(dist, "scenes/fixture-land");
  mkdirSync(dir, { recursive: true });
  const packed = packScene(source(), { splitDetails: true });
  for (const [file, bytes] of packed.files) writeFileSync(join(dir, file), bytes);
  const scene = Schema.decodeUnknownSync(SceneManifest)(readJson(join(dir, packed.manifest)));
  const preview = writeHashed(dir, "distant", "bin", packed.files.get(scene.libraries[0]!.file)!);
  const publish = (value: SceneManifest) => {
    const file = writeHashed(dir, "scene", "json", Buffer.from(JSON.stringify(value)));
    const regions = entry.regions.map((region) =>
      region.id === scene.region ? { ...region, scene: `scenes/fixture-land/${file}` } : region,
    );
    writeFileSync(
      join(dist, "atlas.json"),
      stableJson(Schema.encodeSync(AtlasEntry)({ ...entry, regions })),
    );
    return `scenes/fixture-land/${file}`;
  };
  const bad = publish({
    ...scene,
    region: RegionId.make("another-land"),
    ground: "../../atlas.json",
  });
  expect(validateDist(dist)).toEqual([
    `invalid scene asset: ../../atlas.json in ${bad}`,
    "scene of fixture-land names another-land",
  ]);
  publish({ ...scene, libraries: scene.libraries.map((library) => ({ ...library, preview })) });
  shareSceneFiles(dist);
  expect(validateDist(dist)).toEqual([]);
  const roof = scene.materials.roof.files[0]!;
  const detail = scene.details![0]!.file;
  rmSync(join(dist, "scenes/shared", roof));
  rmSync(join(dir, detail));
  rmSync(join(dir, preview));
  expect(validateDist(dist)).toEqual([
    `missing file: scenes/fixture-land/${detail}`,
    `missing file: scenes/fixture-land/${preview}`,
    `missing file: scenes/shared/${roof}`,
  ]);
});

test("a missing data file, tile, page and headers file are each reported", () => {
  const dist = goodDist();
  const manifestPath = manifestPathOf(dist);
  rmSync(firstTile(dist));
  rmSync(join(dist, entryOf(dist).coverage));
  rmSync(join(dirname(manifestPath), manifestOf(manifestPath).files.interiors!));
  rmSync(join(dist, "about.html"));
  rmSync(join(dist, "fixture-land.html"));
  rmSync(join(dist, "_headers"));
  expect(validateDist(dist)).toEqual([
    "missing file: _headers",
    expect.stringMatching(/^missing file: data\/coverage\.[0-9a-f]{16}\.json$/),
    expect.stringMatching(
      /^missing file: data\/regions\/fixture-land\/interiors\.[0-9a-f]{16}\.json$/,
    ),
    "missing page: about.html",
    "missing page: fixture-land.html",
    expect.stringMatching(/^missing tile: data\/regions\/fixture-land\/tiles\//),
  ]);
});

test("a deployed build accepts the README media that tools/readme-media.ts writes", () => {
  const dist = goodDist();
  mkdirSync(join(dist, "readme"));
  for (const name of ["world-view.webp", "phone.webp", "demo.webp", "demo.webm"])
    writeFileSync(join(dist, "readme", name), "media");
  rmSync(join(dist, "design.html"));
  expect(validateDist(dist, HOSTING_LIMITS, { design: false })).toEqual([]);
  truncateSync(join(dist, "readme", "demo.webm"), HOSTING_LIMITS.maxFileBytes + 1);
  expect(validateDist(dist, HOSTING_LIMITS, { design: false })).toEqual([
    `too large: readme/demo.webm (${HOSTING_LIMITS.maxFileBytes + 1} bytes)`,
  ]);
});

test("a deployed build needs no Design page and must not carry one", () => {
  const dist = goodDist();
  expect(validateDist(dist, HOSTING_LIMITS, { design: false })).toEqual([
    "design page in a deployed build",
  ]);
  rmSync(join(dist, "design.html"));
  expect(validateDist(dist, HOSTING_LIMITS, { design: false })).toEqual([]);
});

test("a missing pin picture, frame file and interface elements file are each reported", () => {
  const dist = goodDist();
  const elements = entryOf(dist).uiElements!;
  const picture = filesOf(join(dist, "data/pins")).find((name) =>
    name.startsWith("Entrance-map."),
  )!;
  const frame = filesOf(join(dist, "data/ui")).find((name) => name.startsWith("frameInput"))!;
  rmSync(join(dist, "data/pins", picture));
  rmSync(join(dist, "data/ui", frame));
  expect(validateDist(dist)).toEqual(
    [`missing file: data/pins/${picture}`, `missing file: data/ui/${frame}`].toSorted(),
  );
  rmSync(join(dist, elements));
  expect(validateDist(dist)).toEqual(
    [`missing file: data/pins/${picture}`, `missing file: ${elements}`].toSorted(),
  );
});

test("a missing world view picture is reported, and so is a hub that still ships hover art", () => {
  const dist = goodDist();
  const worldPath = join(dist, entryOf(dist).worldView!);
  const world = readJson(worldPath) as { hubs: Array<Record<string, unknown>> };
  const rest = filesOf(join(dist, "data/ui")).find((name) =>
    name.startsWith("world-fixture_land-rest."),
  )!;
  rmSync(join(dist, "data/ui", rest));
  writeFileSync(
    worldPath,
    JSON.stringify({ ...world, hubs: world.hubs.map((hub) => ({ ...hub, hover: hub["rest"] })) }),
  );
  expect(validateDist(dist)).toEqual(
    [`missing file: data/ui/${rest}`, "world view hover art: fixture_land"].toSorted(),
  );
});

test("a hub's totals must match its region's places and quests", () => {
  const dist = goodDist();
  const worldPath = join(dist, entryOf(dist).worldView!);
  const world = readJson(worldPath) as {
    hubs: Array<{ totals?: { places: number; quests?: number } }>;
  };
  expect(world.hubs[0]?.totals).toBeDefined();
  expect(validateDist(dist)).toEqual([]);
  writeFileSync(
    worldPath,
    JSON.stringify({
      ...world,
      hubs: world.hubs.map((hub) => ({ ...hub, totals: { places: 0 } })),
    }),
  );
  expect(validateDist(dist)).toEqual([
    "world view places total: fixture_land",
    "world view quests total: fixture_land",
  ]);
});

test("the completion totals and keys must match the region's files and ship together", () => {
  const dist = goodDist();
  const entry = entryOf(dist);
  const totalsPath = join(dist, entry.completion!);
  const keysPath = join(dist, entry.completionKeys!);
  const totals = readJson(totalsPath) as {
    regions: Array<{ groups: Array<{ group: string; total: number }> }>;
  };
  const keys = readJson(keysPath) as {
    regions: Array<{ groups: Array<{ group: string; keys: Array<string> }> }>;
  };
  writeFileSync(
    totalsPath,
    JSON.stringify({
      regions: totals.regions.map((region) => ({
        ...region,
        groups: region.groups.map((group) => ({ ...group, total: group.total + 1 })),
      })),
    }),
  );
  writeFileSync(
    keysPath,
    JSON.stringify({
      regions: keys.regions.map((region) => ({
        ...region,
        groups: region.groups.map((group) => ({ ...group, keys: group.keys.slice(1) })),
      })),
    }),
  );
  expect(validateDist(dist)).toEqual([
    "completion keys: fixture-land",
    "completion totals: fixture-land",
  ]);
  const { completionKeys: _keys, ...withoutKeys } = entry;
  writeFileSync(join(dist, "atlas.json"), stableJson(Schema.encodeSync(AtlasEntry)(withoutKeys)));
  expect(validateDist(dist)).toEqual(["completion totals and keys must ship together"]);
});

test("a region listed twice in the completion files is reported", () => {
  const dist = goodDist();
  const totalsPath = join(dist, entryOf(dist).completion!);
  const totals = readJson(totalsPath) as { regions: Array<unknown> };
  writeFileSync(totalsPath, JSON.stringify({ regions: [...totals.regions, ...totals.regions] }));
  expect(validateDist(dist)).toEqual(["completion totals: duplicate region fixture-land"]);
});

test("an objective flagged as unordered must come after the ordered ones", () => {
  const dist = goodDist();
  const manifestPath = entryOf(dist).regions[0]!.manifest;
  const questsPath = join(
    dist,
    posix.dirname(manifestPath),
    manifestOf(join(dist, manifestPath)).files.quests!,
  );
  const file = readJson(questsPath) as {
    quests: Array<{
      objectives: Array<{ id: string; playOrder?: number; orderUnknown?: true }>;
    }>;
  };
  const quest = file.quests.find(({ objectives }) =>
    objectives.some(({ orderUnknown }) => orderUnknown === true),
  )!;
  expect(validateDist(dist)).toEqual([]);
  const flagged = quest.objectives.find(({ orderUnknown }) => orderUnknown === true)!;
  flagged.playOrder = 0;
  writeFileSync(questsPath, JSON.stringify(file));
  expect(validateDist(dist)).toEqual([
    `objective with an unknown order not after the ordered ones: ${flagged.id}`,
  ]);
});

test("catalogue projections must be present and match their schemas", () => {
  const dist = goodDist();
  const manifestPath = manifestPathOf(dist);
  const floors = manifestOf(manifestPath).files.containerFloors!;
  writeFileSync(join(dirname(manifestPath), floors), "{}");
  const problems = validateDist(dist);
  expect(problems.some((problem) => problem.includes(floors))).toBe(true);
});

test("a tile outside every level's range is a stray", () => {
  const dist = goodDist();
  const stray = join(dirname(dirname(dirname(firstTile(dist)))), "9", "0", "0.webp");
  mkdirSync(dirname(stray), { recursive: true });
  writeFileSync(stray, "x");
  const problems = validateDist(dist);
  expect(problems).toHaveLength(1);
  expect(problems[0]).toMatch(
    /^stray tile: data\/regions\/fixture-land\/tiles\/[a-z]+-[0-9a-f]{16}\/9\/0\/0\.webp$/,
  );
});

test("game files, oversized files and too many files are reported", () => {
  const dist = goodDist();
  writeFileSync(join(dist, "data", "startup.bundle"), "x");
  writeFileSync(join(dist, "data", "pins.w2em"), "x");
  writeFileSync(join(dist, "data", "AutoSave_1.sav"), "x");
  writeFileSync(join(dist, "big.bin"), "");
  truncateSync(join(dist, "big.bin"), 30_000_000);
  const problems = validateDist(dist);
  expect(problems.filter((problem) => problem.startsWith("game file:"))).toEqual([
    "game file: data/AutoSave_1.sav",
    "game file: data/pins.w2em",
    "game file: data/startup.bundle",
  ]);
  expect(problems).toContain("too large: big.bin (30000000 bytes)");
  expect(problems).toHaveLength(4);
  expect(
    validateDist(dist, { maxFiles: 5, maxFileBytes: 26214400 }).filter((problem) =>
      /^too many files: \d+, the limit is 5$/.test(problem),
    ),
  ).toHaveLength(1);
});

test("a broken atlas.json is one problem and ends the check", () => {
  const dist = goodDist();
  writeFileSync(join(dist, "atlas.json"), "{");
  expect(validateDist(dist)).toEqual([expect.stringMatching(/^atlas\.json: .+/)]);
  writeFileSync(join(dist, "atlas.json"), '{"schemaVersion":2}');
  expect(validateDist(dist)).toEqual([
    expect.stringMatching(/^atlas\.json: [^\r\n]*schemaVersion[^\r\n]*$/),
  ]);
});

test.each(["missing", "a file"])("the validator names a build directory that is %s", (kind) => {
  const path = join(tempDir("atlas-validate-"), "dist");
  if (kind === "a file") writeFileSync(path, "x");
  expect(validateDist(path)).toEqual([
    `build directory: could not read ${path.replaceAll("\\", "/")}`,
  ]);
});

test("a missing atlas.json is one problem and ends the check", () => {
  expect(validateDist(emptyDir())).toEqual(["atlas.json: missing file"]);
});

test("a region manifest that does not decode is reported", () => {
  const dist = goodDist();
  const path = entryOf(dist).regions[0]!.manifest;
  writeFileSync(join(dist, path), "{}");
  expect(validateDist(dist)).toEqual([`bad manifest: ${path}`]);
});

test("a features, quests, merchants, strings or legend file that does not decode is reported", () => {
  const dist = goodDist();
  const entry = entryOf(dist);
  const manifestPath = entry.regions[0]!.manifest;
  const { features, quests, merchants } = manifestOf(join(dist, manifestPath)).files;
  const paths = [
    posix.join(posix.dirname(manifestPath), features),
    posix.join(posix.dirname(manifestPath), quests!),
    posix.join(posix.dirname(manifestPath), merchants!),
    entry.locales[0]!.strings,
    entry.legend,
  ];
  for (const path of paths) writeFileSync(join(dist, path), "{}");
  expect(validateDist(dist)).toEqual(paths.map((path) => `bad manifest: ${path}`).toSorted());
});

test("a merchant stock name that the loot file does not define is reported, except the known one", () => {
  const dist = goodDist();
  const manifestPath = entryOf(dist).regions[0]!.manifest;
  const merchants = posix.join(
    posix.dirname(manifestPath),
    manifestOf(join(dist, manifestPath)).files.merchants!,
  );
  const file = readJson(join(dist, merchants)) as {
    merchants: Array<{ stock: Array<string> }>;
  };
  file.merchants[0]!.stock = ["_store__LW_DLC_Enchanter", "fixture_unknown_table"];
  writeFileSync(join(dist, merchants), JSON.stringify(file));
  expect(UNDEFINED_STOCK).toEqual(new Set(["_store__LW_DLC_Enchanter"]));
  expect(validateDist(dist)).toEqual([`unknown loot table: fixture_unknown_table in ${merchants}`]);
});

test("a Gwent card source or player pin that the other files do not ship is reported", () => {
  const dist = goodDist();
  const path = entryOf(dist).gwent!;
  const file = readJson(join(dist, path)) as {
    cards: Array<{ sources: Array<Record<string, unknown>> }>;
    players: Array<{
      features: Array<string>;
      games: Array<{ rewards: Array<string>; deck: string }>;
    }>;
    games: Array<{ deck: string }>;
  };
  file.cards[0]!.sources = [
    {
      _tag: "Stock",
      table: "fixture_unknown_table",
      merchants: ["fixture-land/Shopkeeper/nobody"],
    },
    { _tag: "Won", player: "nobody", deck: "FixtureDeck" },
  ];
  // The innkeeper's pin and merchant pair now name a pin the player no longer has.
  file.players[0]!.features = ["fixture-land/GwentPlayer/nobody"];
  file.players[0]!.games[0]!.rewards = ["fixture_nothing"];
  // A deck no file ships is reported, except the one the game itself lacks.
  file.players[0]!.games[0]!.deck = "FixtureMissing";
  file.games[0]!.deck = "Nml_Medium";
  writeFileSync(join(dist, path), JSON.stringify(file));
  expect(validateDist(dist)).toEqual([
    `Gwent merchant pair on a pin of another player: fixture-land/GwentPlayer/fixture_innkeeper in ${path}`,
    "Gwent player pin without a player: fixture-land/GwentPlayer/fixture_innkeeper",
    `unknown Gwent card: fixture_nothing in ${path}`,
    `unknown Gwent deck: FixtureMissing in ${path}`,
    `unknown Gwent player pin: fixture-land/GwentPlayer/nobody in ${path}`,
    `unknown Gwent player: nobody in ${path}`,
    `unknown loot table: fixture_unknown_table in ${path}`,
    `unknown merchant: fixture-land/Shopkeeper/nobody in ${path}`,
  ]);
});

test("item icons, card art and tooltip shards must exist, match their hashes and be named", () => {
  const dist = goodDist();
  const lootPath = entryOf(dist).loot!;
  const loot = readJson(join(dist, lootPath)) as {
    items: Array<{ id: string; icon?: string; questId?: string }>;
    details: Array<string>;
  };
  const sword = loot.items.find((item) => item.id === "Fixture Sword")!.icon!;
  const gwentPath = entryOf(dist).gwent!;
  const gwent = readJson(join(dist, gwentPath)) as {
    cards: Array<{ picture?: { small: string; large: string } }>;
  };
  const large = gwent.cards.flatMap((card) => card.picture?.large ?? [])[0]!;
  // A changed file, a missing file, a stray file and a quest the loot file lists no title for.
  writeFileSync(join(dist, sword), "not the icon");
  rmSync(join(dist, large));
  rmSync(join(dist, loot.details[0]!));
  writeFileSync(join(dist, "data/items/stray.0000000000000000.webp"), "");
  loot.items.find((item) => item.id === "Fixture Map")!.questId =
    "A0000000-00000000-00000000-00000009";
  writeFileSync(join(dist, lootPath), JSON.stringify(loot));
  expect(validateDist(dist)).toEqual([
    `content hash does not match: ${sword}`,
    "file no data file names: data/items/stray.0000000000000000.webp",
    `missing file: ${large}`,
    `missing file: ${loot.details[0]}`,
    `quest without a title entry: A0000000-00000000-00000000-00000009 in ${lootPath}`,
  ]);
});

test("a missing floor picture is reported relative to the region manifest's folder", () => {
  const dist = goodDist();
  const manifestPath = entryOf(dist).regions[0]!.manifest;
  const interiorsPath = posix.join(
    posix.dirname(manifestPath),
    manifestOf(join(dist, manifestPath)).files.interiors!,
  );
  const index = Schema.decodeUnknownSync(InteriorIndex)(readJson(join(dist, interiorsPath)));
  const image = index.interiors
    .flatMap(({ floors }) => floors)
    .find((floor) => floor.image !== undefined)!.image!;
  const path = posix.join(posix.dirname(manifestPath), image.path);
  rmSync(join(dist, path));
  expect(validateDist(dist)).toEqual([`missing file: ${path}`]);
});

test("the worker name is lowercase letters, digits and hyphens", () => {
  expect(checkWorkerName("witcher3-map")).toBeUndefined();
  for (const name of ["TheWitcher3", "Atlas Map", "atlas_map", ""]) {
    expect(checkWorkerName(name), name).toMatch(/^worker name: /);
  }
});

test("the worker name is one DNS label: no leading or trailing dash, at most 63 characters", () => {
  expect(checkWorkerName("-continent-atlas")).toMatch(/^worker name: /);
  expect(checkWorkerName("continent-atlas-")).toMatch(/^worker name: /);
  expect(checkWorkerName("a".repeat(64))).toMatch(/^worker name: /);
  expect(checkWorkerName("a".repeat(63))).toBeUndefined();
});

test("a deployment needs a configuration that states a valid name", () => {
  const dir = tempDir("atlas-worker-");
  const config = (value: unknown): string => {
    const file = join(dir, "wrangler.json");
    writeFileSync(file, typeof value === "string" ? value : JSON.stringify(value));
    return file;
  };
  expect(
    checkWorkerConfig(
      config({
        name: "witcher3-map",
        compatibility_date: "2026-12-07",
        assets: { directory: "./dist" },
      }),
    ),
  ).toBeUndefined();
  expect(
    checkWorkerConfig(
      config({ compatibility_date: "2026-12-07", assets: { directory: "./dist" } }),
    ),
  ).toMatch(/^worker name: /);
  expect(checkWorkerConfig(config({ name: 7 }))).toMatch(/^worker name: /);
  expect(checkWorkerConfig(config({ name: "Witcher 3 Atlas" }))).toMatch(/^worker name: /);
  expect(checkWorkerConfig(config("{ // a comment\n }"))).toMatch(/^worker name: /);
  expect(checkWorkerConfig(join(dir, "absent.json"))).toMatch(/^worker name: /);
});

test("a deployment needs the deployed https origin, while a fixture build may keep the placeholder", () => {
  const dist = (origin: string): string => {
    const dir = tempDir("atlas-origin-");
    mkdirSync(join(dir, "pages"));
    writeFileSync(join(dir, "pages/site.json"), JSON.stringify({ origin }));
    return dir;
  };
  for (const origin of [
    "https://atlas.example",
    "https://atlas.example/",
    "https://ATLAS.EXAMPLE:443",
    "https://atlas.example.",
    "http://continent-atlas.example.workers.dev",
    "https://continent-atlas.example.workers.dev/path",
    "https://",
  ]) {
    expect(checkSiteOrigin(dist(origin), true), origin).toMatch(/^site origin: /);
  }
  expect(
    checkSiteOrigin(dist("https://continent-atlas.example.workers.dev"), true),
  ).toBeUndefined();
  expect(checkSiteOrigin(dist("https://atlas.example"), false)).toBeUndefined();
  expect(checkSiteOrigin(dist("HTTPS://CONTINENT.EXAMPLE/"), true)).toBeUndefined();
});

test("a container name the strings file lacks and a featured total that is not the full count are reported", () => {
  const dist = goodDist();
  const manifestPath = entryOf(dist).regions[0]!.manifest;
  const { containers, featuredContainers } = manifestOf(join(dist, manifestPath)).files;
  const full = posix.join(posix.dirname(manifestPath), containers!);
  const featured = posix.join(posix.dirname(manifestPath), featuredContainers!);
  const fullFile = readJson(join(dist, full)) as { templates: Array<{ nameStringId?: string }> };
  fullFile.templates[0]!.nameStringId = "9999999";
  writeFileSync(join(dist, full), JSON.stringify(fullFile));
  const featuredFile = readJson(join(dist, featured)) as { total: number };
  featuredFile.total += 1;
  writeFileSync(join(dist, featured), JSON.stringify(featuredFile));
  expect(validateDist(dist)).toEqual([
    `the featured containers' total is not the full file's count in ${manifestPath}`,
    `unknown string: 9999999 in ${full}`,
  ]);
});

test("a locale tag listed twice is reported", () => {
  const dist = goodDist();
  const entry = entryOf(dist);
  const ru = entry.locales.find((locale) => locale.tag === "ru")!;
  writeFileSync(
    join(dist, "atlas.json"),
    stableJson(Schema.encodeSync(AtlasEntry)({ ...entry, locales: [...entry.locales, ru] })),
  );
  expect(validateDist(dist)).toEqual(["locale listed twice: ru"]);
});

test("every listed locale must hold the English string IDs in its own two files", () => {
  const dist = goodDist();
  const ru = entryOf(dist).locales.find((locale) => locale.tag === "ru");
  if (ru?.itemStrings === undefined) throw new Error("the fixture ships ru with item strings");
  const stringsPath = join(dist, ru.strings);
  const itemsPath = join(dist, ru.itemStrings);
  const strings = readJson(stringsPath) as { strings: Record<string, string> };
  const items = readJson(itemsPath) as { strings: Record<string, string> };
  const [dropped] = Object.keys(strings.strings);
  const [moved] = Object.keys(items.strings);
  if (dropped === undefined || moved === undefined) throw new Error("the ru files hold texts");
  const { [dropped]: _, ...fewer } = strings.strings;
  writeFileSync(stringsPath, JSON.stringify({ locale: "en", strings: { ...fewer, [moved]: "x" } }));
  expect(validateDist(dist)).toEqual(
    [
      "strings file of ru names en",
      `item string also in the strings file of ru: ${moved}`,
      "strings file of ru does not hold the English string IDs",
    ].toSorted(),
  );
  rmSync(itemsPath);
  writeFileSync(stringsPath, JSON.stringify(strings));
  expect(validateDist(dist)).toEqual([`missing file: ${ru.itemStrings}`]);
});

test("a quest-placed table must be marked placed, be a quest's, and be named by a container", () => {
  const dist = goodDist();
  const manifestPath = entryOf(dist).regions[0]!.manifest;
  const { containers } = manifestOf(join(dist, manifestPath)).files;
  const full = posix.join(posix.dirname(manifestPath), containers!);
  const lootPath = entryOf(dist).loot!;
  const loot = readJson(join(dist, lootPath)) as {
    tables: Array<{ id: string; placed?: true; giver?: unknown }>;
  };
  const [plain, marked] = loot.tables;
  marked!.placed = true;
  marked!.giver = { _tag: "Quest" };
  writeFileSync(join(dist, lootPath), JSON.stringify(loot));
  const fullFile = readJson(join(dist, full)) as { containers: Array<{ placed?: Array<string> }> };
  fullFile.containers[0]!.placed = [plain!.id];
  writeFileSync(join(dist, full), JSON.stringify(fullFile));
  expect(validateDist(dist)).toEqual([
    `placed table no container names: ${marked!.id} in ${lootPath}`,
    `placed table without placed: true and a quest giver: ${plain!.id} in ${full}`,
  ]);
});

test("the bestiary's art, names and every locale's descriptions are checked", () => {
  const dist = goodDist();
  const entry = entryOf(dist);
  const bestiary = readJson(join(dist, entry.bestiary!)) as {
    entries: Array<{ icon?: string; nameStringId?: string }>;
  };
  const icon = bestiary.entries.find(({ icon }) => icon !== undefined)!.icon!;
  rmSync(join(dist, icon));
  writeFileSync(join(dist, "data/bestiary/stray.0000000000000000.webp"), "");
  bestiary.entries[0]!.nameStringId = "123";
  writeFileSync(join(dist, entry.bestiary!), JSON.stringify(bestiary));
  const russian = entry.locales.find(({ tag }) => tag === "ru")!.bestiaryStrings!;
  writeFileSync(join(dist, russian), JSON.stringify({ locale: "ru", strings: {} }));
  const problems = validateDist(dist);
  expect(problems).toContain(`missing file: ${icon}`);
  expect(problems).toContain("file no data file names: data/bestiary/stray.0000000000000000.webp");
  expect(problems).toContain(`unknown string: 123 in ${entry.bestiary}`);
  expect(problems).toContain("bestiary strings of ru do not hold the bestiary's paragraphs");
});

test("trait labels must resolve in the main strings file", () => {
  const dist = goodDist();
  const file = entryOf(dist).bestiary!;
  const path = join(dist, file);
  const labels = {
    effects: [{ effect: "Burning", nameStringId: "123" }],
    health: [{ type: "Essence", nameStringId: "124" }],
  };
  writeFileSync(path, JSON.stringify({ ...(readJson(path) as object), labels }));
  expect(validateDist(dist)).toEqual(
    ["123", "124"].map((id) => `unknown string: ${id} in ${file}`),
  );
});

test("spawns and search rows link to existing entries, appropriate pins and known drops", () => {
  const dist = goodDist();
  const entry = entryOf(dist);
  const manifestPath = entry.regions[0]!.manifest;
  const monsters = posix.join(
    posix.dirname(manifestPath),
    manifestOf(join(dist, manifestPath)).files.monsters!,
  );
  const spawn = {
    id: "fixture-land/Encounter/fixture_wolves",
    position: { x: 0, y: 0, z: 0 },
    across: 100,
    entries: [{ entry: WOLF_GUID }, { entry: "FFFFFFFF-00000000-00000000-00000001" }],
    conditions: [],
    availability: "new-game",
    nest: "fixture-land/MonsterNest/none",
    guards: ["fixture-land/GwentPlayer/fixture_innkeeper"],
    expansion: "base",
    source: { _tag: "Encounter", bundle: "b", depotPath: "p", chunk: 1 },
  };
  writeFileSync(join(dist, monsters), JSON.stringify({ region: "fixture-land", spawns: [spawn] }));
  const bestiary = entry.bestiary!;
  const bestiaryFile = readJson(join(dist, bestiary)) as {
    entries: Array<{ id: string; drops: Array<string> }>;
  };
  bestiaryFile.entries[0]!.drops.push("fixture_unknown_table");
  writeFileSync(join(dist, bestiary), JSON.stringify(bestiaryFile));
  const search = readJson(join(dist, entry.search!)) as { monsters?: Array<unknown> };
  search.monsters = [
    { entry: "FFFFFFFF-00000000-00000000-00000002", nameStringId: "9001101", spawns: [] },
  ];
  writeFileSync(join(dist, entry.search!), JSON.stringify(search));
  expect(validateDist(dist)).toEqual([
    `unknown bestiary entry: FFFFFFFF-00000000-00000000-00000001 in ${monsters}`,
    `unknown bestiary entry: FFFFFFFF-00000000-00000000-00000002 in ${entry.search}`,
    `unknown guarded treasure pin: fixture-land/GwentPlayer/fixture_innkeeper in ${monsters}`,
    `unknown loot table: fixture_unknown_table in ${bestiary}`,
    `unknown nest pin: fixture-land/MonsterNest/none in ${monsters}`,
  ]);
});

test("an entry's uncertain drops must be among its drops", () => {
  const dist = goodDist();
  const bestiary = entryOf(dist).bestiary!;
  const bestiaryFile = readJson(join(dist, bestiary)) as {
    entries: Array<{ id: string; drops: Array<string>; uncertainDrops?: Array<string> }>;
  };
  const first = bestiaryFile.entries.find(({ drops }) => drops.length > 0)!;
  first.uncertainDrops = [first.drops[0]!, "fixture_elsewhere"];
  writeFileSync(join(dist, bestiary), JSON.stringify(bestiaryFile));
  expect(validateDist(dist)).toEqual([
    `uncertain drop not in drops: fixture_elsewhere of ${first.id} in ${bestiary}`,
  ]);
});

test("a spawn's drops must be its entry's, and its uncertain drops its own", () => {
  const dist = goodDist();
  const entry = entryOf(dist);
  const manifestPath = entry.regions[0]!.manifest;
  const monsters = posix.join(
    posix.dirname(manifestPath),
    manifestOf(join(dist, manifestPath)).files.monsters!,
  );
  const file = readJson(join(dist, monsters)) as {
    spawns: Array<{ id: string; entries: Array<{ entry: string }> }>;
  };
  const spawn = file.spawns.find(({ entries }) =>
    entries.some((each) => each.entry === WOLF_GUID),
  )!;
  spawn.entries = spawn.entries.map((each) =>
    each.entry === WOLF_GUID
      ? {
          ...each,
          drops: ["_monster__Fixture_other"],
          uncertainDrops: ["_monster__Fixture_wolf"],
        }
      : each,
  );
  writeFileSync(join(dist, monsters), JSON.stringify(file));
  const at = `${spawn.id} in ${monsters}`;
  expect(validateDist(dist)).toEqual([
    `drop table not in its entry: _monster__Fixture_other of ${at}`,
    `uncertain drop table not in the spawn's drops: _monster__Fixture_wolf of ${at}`,
  ]);
});

test("hasHerbs and pairedMerchants mismatches are reported", () => {
  const dist = goodDist();
  const entry = entryOf(dist);
  const manifestPath = entry.regions[0]!.manifest;
  const manifest = readJson(join(dist, manifestPath)) as Record<string, unknown>;
  delete manifest["hasHerbs"];
  writeFileSync(join(dist, manifestPath), JSON.stringify(manifest));

  const featuresPath = posix.join(
    posix.dirname(manifestPath),
    manifestOf(join(dist, manifestPath)).files.features,
  );
  const features = readJson(join(dist, featuresPath)) as {
    region: string;
    features: Array<{ id: string; pairedMerchants?: Array<string> }>;
  };
  for (const feature of features.features) {
    if (feature.id === "fixture-land/GwentPlayer/fixture_innkeeper") {
      delete feature.pairedMerchants;
    }
  }
  writeFileSync(join(dist, featuresPath), JSON.stringify(features));

  expect(validateDist(dist)).toEqual([
    "hasHerbs: fixture-land",
    "missing pairedMerchants on feature: fixture-land/GwentPlayer/fixture_innkeeper",
  ]);
});

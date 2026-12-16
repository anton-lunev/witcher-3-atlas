import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { inspect } from "node:util";
import { Schema } from "effect";
import sharp from "sharp";
import { afterAll, expect } from "vitest";
import {
  AtlasEntry,
  CoverageReport,
  FeaturesFile,
  RegionId,
  RegionManifest,
  StringsFile,
} from "../../src/data/schema.ts";
import { tilePath } from "../../src/map/tile-path.ts";
import { CorruptInput } from "../../tools/extract/errors.ts";
import { type Game, openGame } from "../../tools/extract/game.ts";
import { readStringTable } from "../../tools/extract/locales.ts";
import { createCoverage } from "../../tools/extract/report.ts";
import type { RegionSource } from "../../tools/extract/regions.ts";
import type { ExtractContext } from "../../tools/extract/run.ts";
import { type DecodedTexture, openTextureCache } from "../../tools/extract/textures.ts";
import { FIXTURE_PARTS, type FixturePart, buildFixtureGame } from "../../tools/fixtures/build.ts";
import type { FixtureValue } from "../../tools/fixtures/write-resource.ts";
import { contentHash } from "../../tools/hash.ts";

/** Handles to the chunks at `indices`. */
export const handles = (indices: ReadonlyArray<number>): FixtureValue =>
  indices.map((chunk) => ({ chunk }));
/** An entity placed at `x`, `y` on the ground. */
export const at = (x: number, y: number) => ({ transform: { position: { x, y, z: 0 } } });

/** What `run` throws, or `undefined` when it returns. */
export const caught = (run: () => unknown): unknown => {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
};

/** The `CorruptInput` that `run` throws; anything else is a plain error naming what it got. */
export const corruptInput = (run: () => unknown): CorruptInput => {
  const error = caught(run);
  if (error instanceof CorruptInput) {
    return error;
  }
  throw new Error(`expected CorruptInput, got ${inspect(error)}`);
};

/** `value` rounded to six decimals, `-0` as `0`, so a computed coordinate compares exactly. */
export const round = (value: number): number => Math.round(value * 1e6) / 1e6 + 0;

/** The bytes written in hex in `text`, which may hold whitespace anywhere. */
export const hex = (text: string): Uint8Array =>
  Uint8Array.from(Buffer.from(text.replaceAll(/\s/g, ""), "hex"));

/** `bytes` in lower-case hex, for a readable comparison of two byte strings. */
export const toHex = (bytes: Uint8Array): string => Buffer.from(bytes).toString("hex");

/** The UTF-8 bytes of `value`. */
export const text = (value: string): Uint8Array => new TextEncoder().encode(value);

export const fixtureRegion: RegionSource = {
  id: Schema.decodeSync(RegionId)("fixture-land"),
  gameWorld: "fixture_land",
  worldDirs: ["fixture_land"],
  worlds: ["levels/fixture_land/fixture_land.w2w"],
  areaNames: [],
  nameKeys: [],
  pinFiles: [],
  questPinFiles: [],
};

const madeDirs: Array<string> = [];
const openedGames: Array<Game> = [];

// Vitest evaluates this module once per test file, so the hook belongs to the file that imports it.
afterAll(() => {
  for (const game of openedGames.splice(0)) {
    game.close();
  }
  for (const dir of madeDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
});

/** A new, empty folder in the system temp folder, named from `prefix`; it is removed when the test file ends. */
export const tempDir = (prefix = "atlas-"): string => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  madeDirs.push(dir);
  return dir;
};

/** Writes `bytes` to a file in a new temporary folder and returns its path. */
export const save = (bytes: Uint8Array): string => {
  const file = join(tempDir(), "game.file");
  writeFileSync(file, bytes);
  return file;
};

/** Every file under `dir`, relative to it in forward slashes, sorted by code unit. */
export const filesOf = (dir: string): ReadonlyArray<string> =>
  readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((name) => statSync(join(dir, name)).isFile())
    .map((name) => name.replaceAll("\\", "/"))
    .toSorted();

/** Each of `filesOf(dir)` with the `contentHash` of its bytes, to compare two folders file by file. */
export const contentsOf = (dir: string): ReadonlyArray<readonly [string, string]> =>
  filesOf(dir).map((name) => [name, contentHash(readFileSync(join(dir, name)))] as const);

/** The parsed JSON of `file`, to be decoded with a schema. */
export const readJson = (file: string): unknown => JSON.parse(readFileSync(file, "utf8"));

/**
 * Builds the fixture game root of `parts` in `<parent>/game`, a new temporary
 * folder by default, and returns its path.
 */
export const fixtureGame = (
  parent = tempDir("atlas-fixture-"),
  parts: ReadonlyArray<FixturePart> = FIXTURE_PARTS,
): string => {
  const root = join(parent, "game");
  buildFixtureGame(root, parts);
  return root;
};

export const openFixture = (root = fixtureGame()): Game => {
  const game = openGame(root);
  openedGames.push(game);
  return game;
};

/** A game that holds exactly `resources`, with no textures or strings; closed when the test file ends. */
export const gameOf = (resources: FixturePart["resources"]): Game => {
  return openFixture(fixtureGame(undefined, [{ resources, textures: [], strings: [] }]));
};

/** A game that holds exactly these depot files, in one bundle, `world.bundle`. */
export const gameWith = (files: Readonly<Record<string, Uint8Array>>): Game =>
  gameOf(
    Object.entries(files).map(([path, bytes]) => ({
      bundle: "world.bundle",
      path,
      bytes,
      compression: 1 as const,
    })),
  );

/** A new, empty temporary folder, removed when the test file ends. */
export const emptyDir = (): string => tempDir("atlas-out-");

/**
 * `run` with the context a stage gets for a new fixture game: its texture
 * cache and English table, `<new empty folder>/data`, an empty collector and
 * string lookups that find nothing, each replaced by `overrides`. The game is
 * built from `parts`. The game and the cache are closed afterwards.
 */
export const withStageContext = async <T>(
  overrides: Partial<Pick<ExtractContext, "english" | "useString">>,
  run: (context: ExtractContext) => T | Promise<T>,
  parts: ReadonlyArray<FixturePart> = FIXTURE_PARTS,
): Promise<T> => {
  const game = openGame(fixtureGame(undefined, parts));
  try {
    const textures = openTextureCache(game.textureCache);
    try {
      return await run({
        game,
        textures,
        english: readStringTable(game.stringTable("en")),
        dataDir: join(emptyDir(), "data"),
        coverage: createCoverage(),
        useString: () => undefined,
        useKey: () => undefined,
        ...overrides,
      });
    } finally {
      textures.close();
    }
  } finally {
    game.close();
  }
};

/**
 * The decoded files of the extraction in `out`: the entry manifest, the
 * manifest and features of the region `regionId` (the first region when it is
 * omitted) and the folder they are in, the English strings and the coverage
 * report. A named region that the entry manifest lacks is an `Error`.
 */
export const loadAtlas = (out: string, regionId?: string) => {
  const atlas = Schema.decodeUnknownSync(AtlasEntry)(readJson(join(out, "atlas.json")));
  const region =
    regionId === undefined ? atlas.regions[0] : atlas.regions.find(({ id }) => id === regionId);
  if (region === undefined) {
    throw new Error(`the extraction in ${out} has no region ${regionId ?? "at all"}`);
  }
  const manifestFile = join(out, region.manifest);
  const regionDir = dirname(manifestFile);
  const manifest = Schema.decodeUnknownSync(RegionManifest)(readJson(manifestFile));
  const features = Schema.decodeUnknownSync(FeaturesFile)(
    readJson(join(regionDir, manifest.files.features)),
  );
  const strings = Schema.decodeUnknownSync(StringsFile)(
    readJson(join(out, atlas.locales[0]!.strings)),
  );
  const coverage = Schema.decodeUnknownSync(CoverageReport)(readJson(join(out, atlas.coverage)));
  return { atlas, manifest, regionDir, features, strings, coverage };
};

/** The source row of `family` for `region`, or the family's total row when `region` is `undefined`. */
export const sourceRow = (report: CoverageReport, family: string, region: string | undefined) =>
  report.sources.find((source) => source.family === family && source.region === region);

/** The file of tile (`z`, `x`, `y`) of `layer`, whose URL template is relative to `regionDir`. */
export const tileFile = (
  regionDir: string,
  layer: { readonly urlTemplate: string },
  z: number,
  x: number,
  y: number,
): string => join(regionDir, tilePath(layer.urlTemplate, z, x, y));

/** The RGBA pixels of the WebP `file`, as a plain `Uint8Array`: `toEqual` never equates a `Buffer` with one. */
export const decodeWebp = async (file: string): Promise<DecodedTexture> => {
  const { data, info } = await sharp(readFileSync(file))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  expect(info.channels).toBe(4);
  return {
    width: info.width,
    height: info.height,
    rgba: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
  };
};

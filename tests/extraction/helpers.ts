import { mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { inspect } from "node:util";
import { Schema } from "effect";
import {
  AtlasEntry,
  CoverageReport,
  FeaturesFile,
  RegionManifest,
  StringsFile,
} from "../../src/data/schema.ts";
import { CorruptInput } from "../../tools/extract/errors.ts";
import { buildFixtureGame } from "../../tools/fixtures/build.ts";
import { contentHash } from "../../tools/hash.ts";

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

/** The bytes written in hex in `text`, which may hold whitespace anywhere. */
export const hex = (text: string): Uint8Array =>
  Uint8Array.from(Buffer.from(text.replaceAll(/\s/g, ""), "hex"));

/** `bytes` in lower-case hex, for a readable comparison of two byte strings. */
export const toHex = (bytes: Uint8Array): string => Buffer.from(bytes).toString("hex");

/** The UTF-8 bytes of `value`. */
export const text = (value: string): Uint8Array => new TextEncoder().encode(value);

/** Writes `bytes` to a file in a new temporary folder and returns its path. */
export const save = (bytes: Uint8Array): string => {
  const file = join(mkdtempSync(join(tmpdir(), "atlas-")), "game.file");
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

/** Builds the fixture game root in `<parent>/game`, a new temporary folder by default, and returns its path. */
export const fixtureGame = (parent = mkdtempSync(join(tmpdir(), "atlas-fixture-"))): string => {
  const root = join(parent, "game");
  buildFixtureGame(root);
  return root;
};

/** A new, empty temporary folder. */
export const emptyDir = (): string => mkdtempSync(join(tmpdir(), "atlas-out-"));

/**
 * The decoded files of the extraction in `out`: the entry manifest, the first
 * region's manifest and features, the English strings and the coverage report.
 */
export const loadAtlas = (out: string) => {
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

import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { Array as Arr, Order } from "effect";
import { keyHash } from "../extract/locales.ts";
import { pinsPart } from "./pins.ts";
import { writeBundle } from "./write-bundle.ts";
import { writeStringTable } from "./write-string-table.ts";
import { type TextureFixture, writeTextureCache } from "./write-texture-cache.ts";

/** What one topic of the fixture set adds to the fixture game root. */
export interface FixturePart {
  readonly resources: ReadonlyArray<{
    readonly bundle: string;
    /** A depot path in forward slashes. */
    readonly path: string;
    readonly bytes: Uint8Array;
    readonly compression: 0 | 1;
  }>;
  readonly textures: ReadonlyArray<TextureFixture>;
  readonly strings: ReadonlyArray<{
    readonly id: number;
    readonly text: string;
    readonly key?: string;
  }>;
}

/** Every part of the fixture set; Plans 03 to 05 each add one. */
export const FIXTURE_PARTS: ReadonlyArray<FixturePart> = [pinsPart];

/** The empty file that marks a folder as one `buildFixtureGame` may replace. */
const MARKER = ".atlas-fixture";
const ENGLISH_LANGUAGE_KEY = 0x43975139;
const PLAIN_LANGUAGE_KEY = 0;
const BUILD = "0.0.0.1(fixture)";

const byPath = Order.mapInput(Order.String, (item: { readonly path: string }) => item.path);
const byId = Order.mapInput(Order.Number, (item: { readonly id: number }) => item.id);
const byHash = Order.mapInput(Order.Number, (item: { readonly hash: number }) => item.hash);

/** `items` unchanged; a plain error naming the first value of `key` that two items share. */
function distinct<T>(
  items: ReadonlyArray<T>,
  key: (item: T) => string | number,
  what: string,
): ReadonlyArray<T> {
  const seen = new Set<string | number>();
  for (const item of items) {
    const value = key(item);
    if (seen.has(value)) {
      throw new Error(`the fixture parts hold ${what} ${value} twice`);
    }
    seen.add(value);
  }
  return items;
}

const zeros = (count: number): Uint8Array => new Uint8Array(count);
const utf16z = (text: string): Uint8Array => Uint8Array.from(Buffer.from(`${text}\0`, "utf16le"));

/** An executable that holds only the `FileVersion` text, laid out where `readGameBuild` looks for its value. */
function fixtureExecutable(): Uint8Array {
  const parts = [zeros(2), utf16z("FileVersion"), zeros(2), utf16z(BUILD), zeros(8)];
  return Uint8Array.from(parts.flatMap((part) => [...part]));
}

function writeFile(file: string, bytes: Uint8Array): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, bytes);
}

/**
 * Writes the fixture game root of `FIXTURE_PARTS` to `outDir`: the bundles,
 * the texture cache, an obfuscated English table, a plain `ar` table with the
 * same strings, an executable whose build is `0.0.0.1`, and the marker file.
 * Bundle entries and textures are sorted by path, strings by ID, keys by hash.
 *
 * Throws a plain `Error` naming `outDir`, and deletes nothing, when `outDir`
 * is a folder that is not empty and has no marker. Otherwise it removes
 * `outDir` and writes it again, creating the folders above it. A depot path,
 * texture path or string ID that two parts share is a plain `Error`.
 */
export function buildFixtureGame(outDir: string): void {
  const resources = distinct(
    FIXTURE_PARTS.flatMap((part) => part.resources),
    (resource) => resource.path,
    "the depot path",
  );
  const textures = distinct(
    FIXTURE_PARTS.flatMap((part) => part.textures),
    (texture) => texture.path,
    "the texture path",
  ).toSorted(byPath);
  const strings = distinct(
    FIXTURE_PARTS.flatMap((part) => part.strings),
    (entry) => entry.id,
    "the string ID",
  ).toSorted(byId);
  const keys = strings
    .flatMap(({ id, key }) => (key === undefined ? [] : [{ hash: keyHash(key), id }]))
    .toSorted(byHash);

  if (existsSync(outDir) && readdirSync(outDir).length > 0 && !existsSync(join(outDir, MARKER))) {
    throw new Error(
      `${outDir} is not empty and has no ${MARKER}, so it is not a fixture game root; nothing was deleted`,
    );
  }
  rmSync(outDir, { recursive: true, force: true });

  const content = join(outDir, "content", "content0");
  const bundles = Arr.groupBy(resources, (resource) => resource.bundle);
  for (const [bundle, entries] of Object.entries(bundles)) {
    writeFile(join(content, "bundles", bundle), writeBundle(entries.toSorted(byPath)));
  }
  writeFile(join(content, "texture.cache"), writeTextureCache(textures));
  writeFile(
    join(content, "en.w3strings"),
    writeStringTable({ languageKey: ENGLISH_LANGUAGE_KEY, strings, keys }),
  );
  writeFile(
    join(content, "ar.w3strings"),
    writeStringTable({ languageKey: PLAIN_LANGUAGE_KEY, strings, keys }),
  );
  writeFile(join(outDir, "bin", "x64", "witcher3.exe"), fixtureExecutable());
  writeFile(join(outDir, MARKER), zeros(0));
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { out: { type: "string" } } });
  if (values.out === undefined) {
    console.error("usage: node tools/fixtures/build.ts --out <dir>");
    process.exitCode = 1;
  } else {
    buildFixtureGame(values.out);
  }
}

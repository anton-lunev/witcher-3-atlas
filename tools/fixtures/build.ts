import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { Array as Arr, Order } from "effect";
import { gamePaths } from "../extract/game.ts";
import { ENGLISH_LANGUAGE_KEY, PLAIN_LANGUAGE_KEY, keyHash } from "../extract/locales.ts";
import { byPath } from "../hash.ts";
import { bestiaryPart } from "./bestiary.ts";
import { collectiblesPart } from "./collectibles.ts";
import { denseLabelsPart } from "./dense-labels.ts";
import { gwentPart } from "./gwent.ts";
import { interiorsPart } from "./interiors.ts";
import { inventoriesPart } from "./inventories.ts";
import { merchantsPart } from "./merchants.ts";
import { GAME_UI_FIXTURE, gameUiPart } from "./game-ui.ts";
import { RUSSIAN_LANGUAGE_KEY, RUSSIAN_MISSING, RUSSIAN_TEXTS } from "./locales.ts";
import { lootPart } from "./loot.ts";
import { pinSymbolsPart } from "./pin-symbols.ts";
import { pinsPart } from "./pins.ts";
import { questGiversPart } from "./quest-givers.ts";
import { questsPart } from "./quests.ts";
import { fixtureSaves } from "./save.ts";
import { denseTilesPart, tilesPart } from "./tiles.ts";
import { writeBundle } from "./write-bundle.ts";
import { writeExecutable } from "./write-executable.ts";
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
  /** Loose scripts, by their path under `content/content0/scripts`. */
  readonly scripts?: ReadonlyArray<{ readonly path: string; readonly text: string }>;
}

/** Every part of the fixture set; Plans 03 to 05 each add one. */
export const FIXTURE_PARTS: ReadonlyArray<FixturePart> = [
  pinsPart,
  tilesPart,
  pinSymbolsPart,
  interiorsPart,
  questsPart,
  collectiblesPart,
  merchantsPart,
  lootPart,
  gwentPart,
  inventoriesPart,
  questGiversPart,
  gameUiPart,
  bestiaryPart,
];

const russianText = (id: number): string | undefined =>
  RUSSIAN_TEXTS.get(id) ?? GAME_UI_FIXTURE.find((entry) => entry.id === id)?.russian;

/** The empty file that marks a folder as one `buildFixtureGame` may replace. */
const MARKER = ".atlas-fixture";
const BUILD = "0.0.0.1(fixture)";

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

function writeFile(file: string, bytes: Uint8Array): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, bytes);
}

/**
 * Writes the fixture game root of `parts` to `outDir`: the bundles,
 * the texture cache, an obfuscated English table, a plain `ar` table with the
 * same strings, an obfuscated `ru` table with a few texts translated and one
 * missing (`tools/fixtures/locales.ts`), an executable whose build is `0.0.0.1`, the fixture saves in `saves/`
 * (`tools/fixtures/save.ts`) and the marker file.
 * Bundle entries and textures are sorted by path, strings by ID, keys by hash.
 *
 * Throws a plain `Error` naming `outDir`, and deletes nothing, when `outDir`
 * is a folder that is not empty and has no marker. Otherwise it removes
 * `outDir` and writes it again, creating the folders above it. A depot path,
 * texture path or string ID that two parts share is a plain `Error`, thrown
 * before anything is deleted or written.
 */
export function buildFixtureGame(
  outDir: string,
  parts: ReadonlyArray<FixturePart> = FIXTURE_PARTS,
): void {
  const resources = distinct(
    parts.flatMap((part) => part.resources),
    (resource) => resource.path,
    "the depot path",
  );
  const textures = distinct(
    parts.flatMap((part) => part.textures),
    (texture) => texture.path,
    "the texture path",
  ).toSorted(byPath);
  const strings = distinct(
    parts.flatMap((part) => part.strings),
    (entry) => entry.id,
    "the string ID",
  ).toSorted(byId);
  const scripts = distinct(
    parts.flatMap((part) => part.scripts ?? []),
    (script) => script.path,
    "the script path",
  );
  const keys = strings
    .flatMap(({ id, key }) => (key === undefined ? [] : [{ hash: keyHash(key), id }]))
    .toSorted(byHash);

  if (existsSync(outDir) && readdirSync(outDir).length > 0 && !existsSync(join(outDir, MARKER))) {
    throw new Error(
      `${outDir} is not empty and has no ${MARKER}, so it is not a fixture game root; nothing was deleted`,
    );
  }
  rmSync(outDir, { recursive: true, force: true });

  const paths = gamePaths(outDir);
  const bundles = Arr.groupBy(resources, (resource) => resource.bundle);
  for (const [bundle, entries] of Object.entries(bundles)) {
    writeFile(join(paths.bundles, bundle), writeBundle(entries.toSorted(byPath)));
  }
  writeFile(paths.textureCache, writeTextureCache(textures));
  for (const script of scripts) {
    writeFile(
      join(outDir, "content", "content0", "scripts", script.path),
      new TextEncoder().encode(script.text),
    );
  }
  writeFile(
    paths.stringTable("en"),
    writeStringTable({ languageKey: ENGLISH_LANGUAGE_KEY, strings, keys }),
  );
  writeFile(
    paths.stringTable("ar"),
    writeStringTable({ languageKey: PLAIN_LANGUAGE_KEY, strings, keys }),
  );
  writeFile(
    paths.stringTable("ru"),
    writeStringTable({
      languageKey: RUSSIAN_LANGUAGE_KEY,
      strings: strings
        .filter(({ id }) => !RUSSIAN_MISSING.has(id))
        .map((entry) => ({ ...entry, text: russianText(entry.id) ?? entry.text })),
      keys,
    }),
  );
  const [, x64Executable] = paths.executables;
  writeFile(x64Executable, writeExecutable(BUILD));
  for (const save of fixtureSaves()) writeFile(join(outDir, "saves", save.name), save.bytes);
  writeFile(join(outDir, MARKER), new Uint8Array(0));
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { out: { type: "string" } } });
  if (values.out === undefined) {
    console.error("usage: node tools/fixtures/build.ts --out <dir>");
    process.exitCode = 1;
  } else {
    const parts =
      process.env["ATLAS_DENSE_LABEL_FIXTURE"] === "1"
        ? [
            ...FIXTURE_PARTS.map((part) => (part === tilesPart ? denseTilesPart() : part)),
            denseLabelsPart,
          ]
        : FIXTURE_PARTS;
    buildFixtureGame(values.out, parts);
  }
}

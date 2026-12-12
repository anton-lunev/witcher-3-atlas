import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { Order } from "effect";
import { type Bundle, type BundleEntry, openBundle } from "./bundles.ts";
import { utf8Text } from "./bytes.ts";
import { MissingResource } from "./errors.ts";

/** Where a depot path is stored: a bundle file name and its index record. */
export interface GameResource {
  readonly bundle: string;
  readonly entry: BundleEntry;
}

/** An installed game, with every bundle open until `close`. */
export interface Game extends Pick<GamePaths, "textureCache" | "stringTable"> {
  readonly root: string;
  readonly build: string;
  readonly bundles: ReadonlyArray<string>;
  find(depotPath: string): GameResource | undefined;
  /** The bytes of `depotPath` and the bundle they come from; a missing resource when no bundle holds it. */
  load(depotPath: string): { readonly bundle: string; readonly bytes: Uint8Array };
  read(depotPath: string): Uint8Array;
  list(suffix: string): ReadonlyArray<GameResource>;
  close(): void;
}

export const normalizeDepotPath = (path: string): string =>
  path.replaceAll("\\", "/").toLowerCase();

export function readGameText(game: Game, path: string): string {
  return utf8Text(game.read(path), path);
}

export function cachedByPath<T>(read: (path: string) => T): (path: string) => T {
  const cache = new Map<string, T>();
  return (path) => {
    const cached = cache.get(path);
    if (cached !== undefined || cache.has(path)) return cached as T;
    const value = read(path);
    cache.set(path, value);
    return value;
  };
}

/** Where an installed game keeps the files the extractor reads; the fixture writer uses it too. */
export interface GamePaths {
  readonly bundles: string;
  readonly textureCache: string;
  readonly stringTable: (code: string) => string;
  /** The game executables, in the order `readGameBuild` tries them: DirectX 12 first. */
  readonly executables: readonly [string, string];
}

/** The layout of the game folder at `root`. */
export function gamePaths(root: string): GamePaths {
  const content = join(root, "content", "content0");
  return {
    bundles: join(content, "bundles"),
    textureCache: join(content, "texture.cache"),
    stringTable: (code) => join(content, `${code}.w3strings`),
    executables: [
      join(root, "bin", "x64_dx12", "witcher3.exe"),
      join(root, "bin", "x64", "witcher3.exe"),
    ],
  };
}

/**
 * Opens every `.bundle` file under `<root>/content/content0/bundles` in name
 * order. A depot path stored in several bundles resolves to the first, so the
 * bundle a resource is reported from does not change between runs.
 */
export function openGame(root: string): Game {
  const paths = gamePaths(root);
  const folder = paths.bundles;
  if (statSync(folder, { throwIfNoEntry: false })?.isDirectory() !== true) {
    throw new MissingResource({ depotPath: folder });
  }
  const names = readdirSync(folder)
    .filter((name) => name.endsWith(".bundle"))
    .toSorted(Order.String);
  const build = readGameBuild(root);

  const opened: Array<Bundle> = [];
  const resources = new Map<string, { readonly resource: GameResource; readonly bundle: Bundle }>();
  const closeAll = (): void => {
    for (const bundle of opened) {
      bundle.close();
    }
  };
  try {
    for (const name of names) {
      const bundle = openBundle(join(folder, name));
      opened.push(bundle);
      for (const entry of bundle.entries) {
        if (!resources.has(entry.path)) {
          resources.set(entry.path, { resource: { bundle: name, entry }, bundle });
        }
      }
    }
  } catch (error) {
    closeAll();
    throw error;
  }

  const load: Game["load"] = (depotPath) => {
    const found = resources.get(depotPath);
    if (found === undefined) {
      throw new MissingResource({ depotPath });
    }
    return { bundle: found.resource.bundle, bytes: found.bundle.read(found.resource.entry) };
  };

  return {
    root,
    build,
    bundles: names,
    textureCache: paths.textureCache,
    stringTable: paths.stringTable,
    find: (depotPath) => resources.get(depotPath)?.resource,
    load,
    read: (depotPath) => load(depotPath).bytes,
    list: (suffix) =>
      [...resources.values()]
        .map(({ resource }) => resource)
        .filter((resource) => resource.entry.path.endsWith(suffix))
        .toSorted(byPath),
    close: closeAll,
  };
}

const byPath = Order.mapInput(Order.String, (resource: GameResource) => resource.entry.path);

const FILE_VERSION_TEXT = "FileVersion\0";
const FILE_VERSION = Buffer.from(FILE_VERSION_TEXT, "utf16le");

/**
 * The `FileVersion` key of the executable's version resource, in UTF-16LE with
 * its NUL, as a new buffer on each call; the fixture writer uses it too.
 */
export function fileVersionKey(): Buffer {
  return Buffer.from(FILE_VERSION_TEXT, "utf16le");
}

/**
 * The `FileVersion` text of the game executable up to its first `(`, found
 * without a resource parser: the value follows the key at the next multiple of
 * 4 and ends at a UTF-16 NUL. `unknown` without an executable, without the key,
 * or when no text follows the key.
 */
export function readGameBuild(root: string): string {
  const exe = gamePaths(root).executables.find((file) => existsSync(file));
  if (exe === undefined) {
    return "unknown";
  }
  const bytes = readFileSync(exe);
  const key = bytes.indexOf(FILE_VERSION);
  if (key === -1) {
    return "unknown";
  }
  const start = Math.ceil((key + FILE_VERSION.length) / 4) * 4;
  let end = start;
  while (end + 1 < bytes.length && (bytes[end] !== 0 || bytes[end + 1] !== 0)) {
    end += 2;
  }
  const value = bytes.toString("utf16le", start, end);
  const bracket = value.indexOf("(");
  const build = bracket === -1 ? value : value.slice(0, bracket);
  return build === "" ? "unknown" : build;
}

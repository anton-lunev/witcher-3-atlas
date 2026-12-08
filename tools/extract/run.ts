import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { Order, Schema } from "effect";
import {
  AtlasEntry,
  CoverageReport,
  LocaleTag,
  RegionManifest,
  StringId,
  StringsFile,
} from "../../src/data/schema.ts";
import { writeHashed } from "../hash.ts";
import { UnknownRegion, UnsafeOutput } from "./errors.ts";
import { type RegionFeatures, buildFeatures } from "./features.ts";
import { type Game, openGame } from "./game.ts";
import { type StringTable, decodeStringTable, keyHash } from "./locales.ts";
import { stableJson } from "./json.ts";
import { type RegionSource, discoverRegions, readAreas } from "./regions.ts";
import { type CoverageCollector, createCoverage } from "./report.ts";
import { type TextureCache, openTextureCache } from "./textures.ts";

/** What to extract: the installed game, the folder to write into, and the regions later plans give their detailed stages. */
export interface ExtractOptions {
  readonly gameRoot: string;
  readonly out: string;
  readonly detailRegions: ReadonlyArray<string>;
}

/** What every stage of one run shares. */
export interface ExtractContext {
  readonly game: Game;
  readonly textures: TextureCache;
  readonly english: StringTable;
  /** The absolute path of `<out>/data`. */
  readonly dataDir: string;
  readonly coverage: CoverageCollector;
  /**
   * `id` as a `StringId`, marked for the strings file, when the English table
   * has it; otherwise `undefined`, and the ID is reported as unresolved once.
   */
  useString(id: number): StringId | undefined;
  /** `useString` of the ID the English table's key index holds for `key`; `undefined`, unreported, when it has none. */
  useKey(key: string): StringId | undefined;
}

/** A stage: its first three parameters are the context, the region and the region's folder; it may return a value or a promise. */
type Stage<T> = (
  context: ExtractContext,
  region: RegionSource,
  regionDir: string,
) => T | Promise<T>;

const featuresStage: Stage<RegionFeatures> = buildFeatures;

const ENGLISH = "en";
const DATA = "data";
const ATLAS_FILE = "atlas.json";
const SCHEMA_VERSION = 1;
const NOT_IN_TABLE = "not in the English table";

const byId = Order.mapInput(Order.Number, ([id]: readonly [number, string]) => id);

const decodeStringId = Schema.decodeSync(StringId);
const decodeBounds = Schema.decodeSync(RegionManifest.fields.bounds);
const encodeManifest = Schema.encodeSync(RegionManifest);
const encodeStrings = Schema.encodeSync(StringsFile);
const encodeCoverage = Schema.encodeSync(CoverageReport);
const encodeAtlas = Schema.encodeSync(AtlasEntry);

/** True when `path` is `parent` or inside it; a path on another drive is not. */
function within(parent: string, path: string): boolean {
  const rest = relative(parent, path);
  return rest === "" || (rest !== ".." && !rest.startsWith(`..${sep}`) && !isAbsolute(rest));
}

/**
 * Extracts the atlas from the game at `gameRoot` into `out`: one features file
 * and one manifest per region under `<out>/data/regions/<id>`, the English
 * strings the manifests refer to, the coverage report, and `<out>/atlas.json`
 * last. The output of the last run (`atlas.json` and `data`) is deleted
 * first, so a run that stops leaves no `atlas.json`; nothing else in `out` is
 * touched. The game and the texture cache are closed whether the run succeeds
 * or not.
 *
 * Rejects with `UnsafeOutput`, before anything is opened or deleted, when
 * `out` is the game root or inside it, or the game root is `<out>/data` or
 * inside it; with `UnknownRegion` for the first name in `detailRegions` that
 * is not a region of this game; and with what the readers throw.
 */
export async function runExtract(options: ExtractOptions): Promise<AtlasEntry> {
  const gameRoot = resolve(options.gameRoot);
  const out = resolve(options.out);
  const dataDir = join(out, DATA);
  if (within(gameRoot, out) || within(dataDir, gameRoot)) {
    throw new UnsafeOutput({ out, gameRoot });
  }
  rmSync(join(out, ATLAS_FILE), { force: true });
  rmSync(dataDir, { recursive: true, force: true });

  const game = openGame(gameRoot);
  try {
    const textures = openTextureCache(game.textureCache);
    try {
      return await extractOpened(game, textures, out, options.detailRegions);
    } finally {
      textures.close();
    }
  } finally {
    game.close();
  }
}

/** Steps 3 to 10 of `runExtract`, with the game and the texture cache open. */
async function extractOpened(
  game: Game,
  textures: TextureCache,
  out: string,
  detailRegions: ReadonlyArray<string>,
): Promise<AtlasEntry> {
  const englishFile = game.stringTable(ENGLISH);
  const english = decodeStringTable(readFileSync(englishFile), englishFile);
  const coverage = createCoverage();
  const dataDir = join(out, DATA);
  const asked = new Set<number>();
  const marked = new Map<number, string>();
  const markString = (id: number): StringId | undefined => {
    const firstAsk = !asked.has(id);
    asked.add(id);
    const text = english.strings.get(id);
    if (text !== undefined) {
      marked.set(id, text);
      return decodeStringId(String(id));
    }
    if (firstAsk) {
      coverage.unresolved({ kind: "string", reference: String(id), reason: NOT_IN_TABLE });
    }
    return undefined;
  };
  const context: ExtractContext = {
    game,
    textures,
    english,
    dataDir,
    coverage,
    useString: markString,
    useKey: (key) => {
      const id = english.keys.get(keyHash(key));
      return id === undefined ? undefined : markString(id);
    },
  };

  const regions = discoverRegions(game);
  const known = regions.map((region) => region.id);
  const unknown = detailRegions.find((name) => !known.some((id) => id === name));
  if (unknown !== undefined) {
    throw new UnknownRegion({ region: unknown, known });
  }

  const areas = readAreas(game);
  const areasEmitted = areas.filter((area) => area.worldFound).length;
  const areasSkipped = areas.length - areasEmitted;
  coverage.source({
    family: "areas",
    found: areas.length,
    emitted: areasEmitted,
    skipped:
      areasSkipped > 0 ? [{ reason: "world file not in the build", count: areasSkipped }] : [],
  });

  const pinTypes = new Set<string>();
  const entries: Array<AtlasEntry["regions"][number]> = [];
  for (const region of regions) {
    const regionDir = join(dataDir, "regions", region.id);
    const { file, features } = await featuresStage(context, region, regionDir);
    for (const feature of features) {
      pinTypes.add(feature.pinType);
    }
    const xs = features.map((feature) => feature.position.x);
    const ys = features.map((feature) => feature.position.y);
    const bounds = decodeBounds(
      features.length === 0
        ? { minX: 0, minY: 0, maxX: 0, maxY: 0 }
        : {
            minX: Math.min(...xs),
            minY: Math.min(...ys),
            maxX: Math.max(...xs),
            maxY: Math.max(...ys),
          },
    );
    const manifest: RegionManifest = {
      id: region.id,
      gameWorld: region.gameWorld,
      bounds,
      layers: [
        { _tag: "Unavailable", kind: "regional", reason: "not-extracted" },
        { _tag: "Unavailable", kind: "outdoor", reason: "not-extracted" },
      ],
      controlPoints: [],
      files: { features: file },
    };
    const manifestFile = writeHashed(
      regionDir,
      "manifest",
      "json",
      stableJson(encodeManifest(manifest)),
    );
    entries.push({
      id: region.id,
      manifest: `${DATA}/regions/${region.id}/${manifestFile}`,
      nameStringIds: region.nameKeys.flatMap((key) => {
        const id = context.useKey(key);
        return id === undefined ? [] : [id];
      }),
    });
  }
  coverage.source({ family: "pin-types", found: pinTypes.size, emitted: pinTypes.size });

  const strings: Record<StringId, string> = {};
  for (const [id, text] of [...marked].toSorted(byId)) {
    strings[decodeStringId(String(id))] = text;
  }
  const locale = Schema.decodeSync(LocaleTag)(ENGLISH);
  const stringsFile = writeHashed(
    join(dataDir, "strings"),
    ENGLISH,
    "json",
    stableJson(encodeStrings({ locale, strings })),
  );
  const stringsSkipped = asked.size - marked.size;
  coverage.source({
    family: "strings",
    found: asked.size,
    emitted: marked.size,
    skipped: stringsSkipped > 0 ? [{ reason: NOT_IN_TABLE, count: stringsSkipped }] : [],
  });

  const coverageFile = writeHashed(
    dataDir,
    "coverage",
    "json",
    stableJson(encodeCoverage(coverage.build(game.build))),
  );

  const atlas: AtlasEntry = {
    schemaVersion: SCHEMA_VERSION,
    gameBuild: game.build,
    regions: entries,
    locales: [{ tag: locale, table: ENGLISH, strings: `${DATA}/strings/${stringsFile}` }],
    coverage: `${DATA}/${coverageFile}`,
  };
  writeFileSync(join(out, ATLAS_FILE), stableJson(encodeAtlas(atlas)));
  return atlas;
}

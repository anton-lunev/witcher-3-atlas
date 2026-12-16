// The fetch stub and manifest builder of the tests, in a file of their own so the node tests can
// use them too; `browser.ts` re-exports them.
import { Predicate, Schema } from "effect";
import { vi } from "vitest";
import {
  AtlasEntry,
  FeaturesFile,
  GwentFile,
  MerchantsFile,
  QuestIndex,
  RegionManifest,
  SearchFile,
} from "../src/data/schema.ts";
import { searchIndex } from "../tools/extract/search-index.ts";

/** The URL a `fetch` input names; the input may be a `Request`. */
export const urlOf = (input: RequestInfo | URL): string =>
  input instanceof Request ? input.url : String(input);

/** Where `serve` puts the search index it makes for an atlas.json that names none. */
export const DERIVED_SEARCH = "data/search.0000000000000000.json";

/**
 * The search index the extractor would write for the served regions' pins, quests and
 * merchants and the Gwent file. A file that is not served or does not decode is left out.
 */
const derivedSearch = (files: Readonly<Record<string, unknown>>): unknown => {
  const atlas = Schema.decodeUnknownSync(AtlasEntry)(files["/atlas.json"]);
  const read = <A>(path: string | undefined, decode: (json: unknown) => A): A | undefined => {
    if (path === undefined || !(`/${path}` in files)) return undefined;
    try {
      return decode(files[`/${path}`]);
    } catch {
      return undefined;
    }
  };
  const regions = atlas.regions.flatMap((region) => {
    const manifest = read(region.manifest, Schema.decodeUnknownSync(RegionManifest));
    if (manifest === undefined) return [];
    const dir = region.manifest.slice(0, region.manifest.lastIndexOf("/") + 1);
    const inDir = (name: string | undefined) => (name === undefined ? undefined : dir + name);
    const { features, quests, merchants } = manifest.files;
    return [
      {
        id: region.id,
        features: read(inDir(features), Schema.decodeUnknownSync(FeaturesFile))?.features ?? [],
        quests: read(inDir(quests), Schema.decodeUnknownSync(QuestIndex)),
        merchants: read(inDir(merchants), Schema.decodeUnknownSync(MerchantsFile)),
      },
    ];
  });
  const gwent = read(atlas.gwent, Schema.decodeUnknownSync(GwentFile));
  return Schema.encodeSync(SearchFile)(searchIndex({ regions, gwent }));
};

/**
 * Stubs `fetch`: a URL in `status` answers with that status, a URL in `files`
 * with the file as JSON, and any other URL with 404. An atlas.json that names no search index
 * names `DERIVED_SEARCH`, made from the served files when it is asked for.
 */
export const serve = (
  files: Readonly<Record<string, unknown>>,
  status: Readonly<Record<string, number>> = {},
) =>
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = urlOf(input);
    if (url in status) return new Response("no", { status: status[url]! });
    const atlas = files["/atlas.json"];
    const derives = Predicate.isObject(atlas) && !("search" in atlas);
    if (derives && url === "/atlas.json") {
      return new Response(JSON.stringify({ ...atlas, search: DERIVED_SEARCH }));
    }
    if (derives && url === `/${DERIVED_SEARCH}`) {
      return new Response(JSON.stringify(derivedSearch(files)));
    }
    if (url in files) return new Response(JSON.stringify(files[url]));
    return new Response("no", { status: 404 });
  });

/** The URLs `fetch` was called with, in call order. */
export const requestedUrls = (spy: ReturnType<typeof serve>): Array<string> =>
  spy.mock.calls.map(([input]) => urlOf(input));

/** A region manifest, encoded as the file holds it. */
export const manifestOf = (
  id: string,
  layers: ReadonlyArray<unknown>,
  bounds = { minX: -256, minY: -256, maxX: 256, maxY: 256 },
) => ({
  id,
  gameWorld: id.replaceAll("-", "_"),
  bounds,
  layers,
  controlPoints: [],
  files: { features: "features.0000000000000000.json" },
});

// The map fixture: a 512 m square region whose layers have 64 px tiles at 8
// and 4 m per pixel. Level 1 lists four cells and marks 1/0 (the north-east
// quarter) absent.
export const LEVELS = [
  { z: 0, minX: 0, maxX: 0, minY: 0, maxY: 0, absent: [] },
  { z: 1, minX: 0, maxX: 1, minY: 0, maxY: 1, absent: [{ x: 1, y: 0 }] },
];

/** An available layer of the fixture, encoded as the manifest holds it. */
export const layerOf = (kind: string) => ({
  _tag: "Available",
  kind,
  urlTemplate: `tiles/${kind}-0000000000000000/{z}/{x}/{y}.webp`,
  tileSize: 64,
  origin: { x: -256, y: 256 },
  resolutions: [8, 4],
  levels: LEVELS,
});

/** Both layers unavailable: a region without artwork. */
export const NO_ARTWORK = [
  { _tag: "Unavailable", kind: "regional", reason: "not-extracted" },
  { _tag: "Unavailable", kind: "outdoor", reason: "not-extracted" },
];

/** A settings row with an empty visible rectangle: the bounds are a point. */
export const POINT_BOUNDS = { minX: 100, minY: 50, maxX: 100, maxY: 50 };

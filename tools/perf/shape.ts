import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { parseArgs } from "node:util";

export interface FileShape {
  readonly bytes: number;
  /** Elements of every array, summed per path; `[]` marks an array, `{}` a keyed map. */
  readonly arrays: Readonly<Record<string, number>>;
  /** Keys of every keyed map, summed per path. */
  readonly maps: Readonly<Record<string, number>>;
}

export interface DataShape {
  /** Regions as `R1` (most pins) to `Rn`, so the shape names no place. */
  readonly regions: ReadonlyArray<string>;
  readonly json: Readonly<Record<string, FileShape>>;
  /** Image and other files per folder and extension: count and bytes. */
  readonly media: Readonly<Record<string, { readonly count: number; readonly bytes: number }>>;
  /** Tiles per region, layer and zoom. */
  readonly tiles: Readonly<Record<string, Readonly<Record<string, number>>>>;
  readonly totalBytes: number;
}

const HASH = /[.-][0-9a-f]{16}(?=[./]|$)/g;
// A key that reads as a schema field; anything else (an ID, a text) is a map key.
const FIELD = /^[a-z][A-Za-z]{0,23}$/;

function walk(dir: string): ReadonlyArray<string> {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)],
  );
}

function measure(
  value: unknown,
  path: string,
  arrays: Map<string, number>,
  maps: Map<string, number>,
) {
  if (Array.isArray(value)) {
    const at = `${path}[]`;
    arrays.set(at, (arrays.get(at) ?? 0) + value.length);
    for (const item of value) measure(item, at, arrays, maps);
  } else if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value);
    const keyed = entries.length > 24 || entries.some(([key]) => !FIELD.test(key));
    if (keyed) {
      const at = `${path}{}`;
      maps.set(at, (maps.get(at) ?? 0) + entries.length);
      for (const [, item] of entries) measure(item, at, arrays, maps);
    } else {
      for (const [key, item] of entries) measure(item, `${path}.${key}`, arrays, maps);
    }
  }
}

const sorted = (map: Map<string, number>): Record<string, number> =>
  Object.fromEntries([...map].toSorted(([a], [b]) => (a < b ? -1 : 1)));

/** The shape of the extraction in `out` (its `atlas.json` and `data/`): counts and sizes only. */
export function dataShape(out: string): DataShape {
  const files = walk(join(out, "data")).map((file) => relative(out, file).replaceAll("\\", "/"));
  const regionIds = [
    ...new Set(files.flatMap((file) => /^data\/regions\/([^/]+)\//.exec(file)?.[1] ?? [])),
  ];
  const pinBytes = (region: string) =>
    files
      .filter((file) => file.startsWith(`data/regions/${region}/features.`))
      .reduce((sum, file) => sum + statSync(join(out, file)).size, 0);
  const ranked = regionIds.toSorted((a, b) => pinBytes(b) - pinBytes(a));
  const alias = new Map(ranked.map((region, index) => [region, `R${index + 1}`]));
  const normal = (file: string) =>
    file
      .replace(HASH, "")
      .replace(
        /^data\/regions\/([^/]+)\//,
        (_, region: string) => `data/regions/${alias.get(region)}/`,
      );

  const json: Record<string, FileShape> = {};
  const media = new Map<string, { count: number; bytes: number }>();
  const tiles: Record<string, Record<string, number>> = {};
  let totalBytes = 0;
  for (const file of files) {
    const bytes = statSync(join(out, file)).size;
    totalBytes += bytes;
    const name = normal(file);
    const tile = /^data\/regions\/(R\d+)\/tiles\/([a-z]+)\/(\d+)\//.exec(name);
    if (tile !== null) {
      const [, region, layer, zoom] = tile;
      const key = `${region}/${layer}`;
      const levels = (tiles[key] ??= {});
      levels[`z${zoom}`] = (levels[`z${zoom}`] ?? 0) + 1;
    }
    if (file.endsWith(".json") && !file.includes("/.")) {
      const arrays = new Map<string, number>();
      const maps = new Map<string, number>();
      measure(JSON.parse(readFileSync(join(out, file), "utf8")), "", arrays, maps);
      // Item details come in numbered parts; one entry sums them.
      const key = name.replace(/details-\d+\.json$/, "details-N.json");
      const before = json[key];
      const merge = (a: Readonly<Record<string, number>>, b: Map<string, number>) => {
        for (const [path, count] of Object.entries(a)) b.set(path, (b.get(path) ?? 0) + count);
        return sorted(b);
      };
      json[key] =
        before === undefined
          ? { bytes, arrays: sorted(arrays), maps: sorted(maps) }
          : {
              bytes: before.bytes + bytes,
              arrays: merge(before.arrays, arrays),
              maps: merge(before.maps, maps),
            };
    } else if (tile === null) {
      const folder = name.replace(/\/[^/]*$/, "");
      const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1] ?? "";
      const key = `${folder}/*.${ext}`;
      const entry = media.get(key) ?? { count: 0, bytes: 0 };
      media.set(key, { count: entry.count + 1, bytes: entry.bytes + bytes });
    }
  }
  return {
    regions: ranked.map((region) => alias.get(region) ?? region),
    json: Object.fromEntries(Object.entries(json).toSorted(([a], [b]) => (a < b ? -1 : 1))),
    media: Object.fromEntries([...media].toSorted(([a], [b]) => (a < b ? -1 : 1))),
    tiles,
    totalBytes,
  };
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: { data: { type: "string", default: "public" }, out: { type: "string" } },
  });
  const shape = JSON.stringify(dataShape(values.data), undefined, 2);
  if (values.out === undefined) console.log(shape);
  else writeFileSync(values.out, `${shape}\n`);
}

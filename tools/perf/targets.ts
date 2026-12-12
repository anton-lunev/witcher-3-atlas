import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

// What a dataset's build offers the scenarios: its regions by size, an entry of each published
// type, and the largest region's camera limits and pins.
export interface Targets {
  // Region ids, most pins first; the report names them R1..Rn.
  readonly regions: ReadonlyArray<string>;
  readonly aliases: ReadonlyMap<string, string>;
  readonly bestiaryPath: string | undefined;
  readonly itemPath: string | undefined;
  readonly largest: {
    readonly id: string;
    readonly bounds: {
      readonly minX: number;
      readonly minY: number;
      readonly maxX: number;
      readonly maxY: number;
    };
    readonly finest: number;
    readonly pins: ReadonlyArray<{ readonly id: string; readonly x: number; readonly y: number }>;
    // The interior with the most levels, where the map shows its level picker when near.
    readonly floors: { readonly x: number; readonly y: number } | undefined;
  };
}

const json = (file: string): unknown => JSON.parse(readFileSync(file, "utf8"));

const field = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;

const list = (value: unknown): ReadonlyArray<unknown> => (Array.isArray(value) ? value : []);

const text = (value: unknown): string => (typeof value === "string" ? value : "");

const num = (value: unknown): number => (typeof value === "number" ? value : Number.NaN);

export function readTargets(dist: string): Targets {
  const atlas = json(join(dist, "atlas.json"));
  const regions = list(field(atlas, "regions")).map((region) => {
    const id = text(field(region, "id"));
    const manifestPath = text(field(region, "manifest"));
    const manifest = json(join(dist, manifestPath));
    const base = manifestPath.replace(/[^/]*$/, "");
    const files = field(manifest, "files");
    const features = list(
      field(json(join(dist, base, text(field(files, "features")))), "features"),
    );
    return { id, base, manifest, files, features };
  });
  const ranked = regions.toSorted((a, b) => b.features.length - a.features.length);
  const [largest] = ranked;
  if (largest === undefined) throw new Error("the build has no region");
  const bounds = field(largest.manifest, "bounds");
  const resolutions = list(field(largest.manifest, "layers")).flatMap((layer) =>
    list(field(layer, "resolutions")).map(num),
  );
  const pins = largest.features.map((feature) => {
    const position = field(feature, "position");
    return {
      id: text(field(feature, "id")),
      x: num(field(position, "x")),
      y: num(field(position, "y")),
    };
  });
  const interiorsFile = text(field(largest.files, "interiors"));
  const interiors =
    interiorsFile === ""
      ? []
      : list(field(json(join(dist, largest.base, interiorsFile)), "interiors"));
  const levels = (interior: unknown) =>
    new Set(list(field(interior, "floors")).map((floor) => num(field(floor, "level")))).size;
  const storeyed = interiors
    .filter((interior) => levels(interior) > 1)
    .map((interior) => {
      const position = field(interior, "position");
      return {
        x: num(field(position, "x")),
        y: num(field(position, "y")),
        levels: levels(interior),
      };
    })
    .filter((interior) => Number.isFinite(interior.x))
    .toSorted((a, b) => b.levels - a.levels || a.x - b.x);
  const entry = (type: string): string | undefined => {
    const sitemap = join(dist, `sitemap-en-${type}.xml`);
    if (existsSync(sitemap)) {
      const first = /<loc>[^<]*?(\/[^<]*)<\/loc>/.exec(readFileSync(sitemap, "utf8"))?.[1];
      if (first !== undefined) return new URL(first, "http://x").pathname;
    }
    const folder = join(dist, type);
    if (!existsSync(folder)) return undefined;
    const file = readdirSync(folder)
      .toSorted()
      .find((name) => name.endsWith(".html"));
    return file === undefined ? undefined : `/${type}/${file.replace(/\.html$/, "")}`;
  };
  const floors = storeyed[0];
  return {
    regions: ranked.map((region) => region.id),
    aliases: new Map(ranked.map((region, index) => [region.id, `R${index + 1}`])),
    bestiaryPath: entry("bestiary"),
    itemPath: entry("items"),
    largest: {
      id: largest.id,
      bounds: {
        minX: num(field(bounds, "minX")),
        minY: num(field(bounds, "minY")),
        maxX: num(field(bounds, "maxX")),
        maxY: num(field(bounds, "maxY")),
      },
      finest: Math.min(...resolutions.filter((value) => value > 0)),
      pins,
      floors: floors === undefined ? undefined : { x: floors.x, y: floors.y },
    },
  };
}

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Schema } from "effect";
import { isBuilding, plansOf } from "../../src/interiors/plans.ts";
import { InteriorIndex, RegionManifest } from "../../src/data/schema.ts";
import { viewLimits, zoomOutLimit } from "../../src/map/region.ts";
import { readJson } from "../read-json.ts";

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
    readonly coarsest: number;
    readonly destination:
      | { readonly query: string; readonly spot: number; readonly sel: string }
      | undefined;
    readonly pins: ReadonlyArray<{ readonly id: string; readonly x: number; readonly y: number }>;
    // The quest with the most placed objectives, and the middle of them: a tracked quest's view.
    readonly quest: { readonly id: string; readonly x: number; readonly y: number } | undefined;
    // The interior with the most levels, where the map shows its level picker when near.
    readonly floors:
      | {
          readonly x: number;
          readonly y: number;
          readonly levels: number;
          readonly drawable: boolean;
          readonly floor: string;
        }
      | undefined;
  };
}

const field = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;

const list = (value: unknown): ReadonlyArray<unknown> => (Array.isArray(value) ? value : []);

const text = (value: unknown): string => (typeof value === "string" ? value : "");

const num = (value: unknown): number => (typeof value === "number" ? value : Number.NaN);

export function readTargets(
  dist: string,
  viewport: { width: number; height: number },
  staticOnly = false,
): Targets {
  const atlas = readJson(join(dist, "atlas.json"));
  const regions = list(field(atlas, "regions")).map((region) => {
    const id = text(field(region, "id"));
    const manifestPath = text(field(region, "manifest"));
    const manifest = readJson(join(dist, manifestPath));
    const base = manifestPath.replace(/[^/]*$/, "");
    const files = field(manifest, "files");
    const features = list(
      field(readJson(join(dist, base, text(field(files, "features")))), "features"),
    );
    return { id, base, manifest, files, features };
  });
  const ranked = regions.toSorted((a, b) => b.features.length - a.features.length);
  const [largest] = ranked;
  if (largest === undefined) throw new Error("the build has no region");
  const bounds = field(largest.manifest, "bounds");
  const manifest = Schema.decodeUnknownSync(RegionManifest)(largest.manifest);
  const search = text(field(atlas, "search"));
  const index = search === "" ? undefined : readJson(join(dist, search));
  const region = list(field(index, "regions")).indexOf(largest.id);
  const english = list(field(atlas, "locales")).find((locale) => field(locale, "tag") === "en");
  const strings =
    english === undefined
      ? undefined
      : field(readJson(join(dist, text(field(english, "strings")))), "strings");
  const destination = list(field(index, "spots")).flatMap((spot, i) => {
    const query = text(field(strings, text(field(spot, "name"))));
    return region >= 0 &&
      field(spot, "region") === region &&
      field(spot, "pinType") === "RoadSign" &&
      query.trim() !== ""
      ? [{ query, spot: i, sel: text(field(spot, "sel")) }]
      : [];
  })[0];
  const pins = largest.features.map((feature) => {
    const position = field(feature, "position");
    return {
      id: text(field(feature, "id")),
      x: num(field(position, "x")),
      y: num(field(position, "y")),
    };
  });
  const interiorsFile = text(field(largest.files, "interiors"));
  const finest = viewLimits(manifest).minResolution;
  const plans =
    interiorsFile === ""
      ? []
      : plansOf(
          Schema.decodeUnknownSync(InteriorIndex)(
            readJson(join(dist, largest.base, interiorsFile)),
          ),
        );
  const storeyed = plans
    .flatMap((plan) => {
      const floor = plan.levels[0]?.[0];
      if (plan.levels.length < 2 || floor === undefined) return [];
      // docs/ui.md section 6.17, maximum resolution for buildings and caves.
      const drawable = finest <= (isBuilding(plan) ? 0.5 : 1.5);
      return [{ ...floor.centre, floor: floor.id, levels: plan.levels.length, drawable }];
    })
    .toSorted((a, b) => Number(b.drawable) - Number(a.drawable) || b.levels - a.levels);
  const entry = (type: string): string | undefined => {
    const sitemap = join(dist, `sitemap-en-${type}.xml`);
    if (!staticOnly && existsSync(sitemap)) {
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
  const questsFile = text(field(largest.files, "quests"));
  const quest =
    questsFile === ""
      ? undefined
      : list(field(readJson(join(dist, largest.base, questsFile)), "quests"))
          .map((each) => {
            const spots = list(field(each, "objectives"))
              .flatMap((objective) => list(field(objective, "locations")))
              .map((location) => field(location, "position"))
              .filter((position) => position !== undefined);
            const middle = (axis: string) =>
              spots.map((spot) => num(field(spot, axis))).toSorted((a, b) => a - b)[
                Math.floor(spots.length / 2)
              ] ?? 0;
            return {
              id: text(field(each, "id")),
              x: middle("x"),
              y: middle("y"),
              count: spots.length,
            };
          })
          .toSorted((a, b) => b.count - a.count)
          .map(({ id, x, y }) => ({ id, x, y }))[0];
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
      finest,
      coarsest: zoomOutLimit(manifest, [viewport.width, viewport.height]),
      destination,
      pins,
      quest,
      floors,
    },
  };
}

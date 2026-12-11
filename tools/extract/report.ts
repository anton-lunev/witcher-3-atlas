import { Array as Arr, Option, Order, Record, pipe } from "effect";
import type { CoverageReport, CoverageSource, RegionId } from "../../src/data/schema.ts";
import { type FeatureCollision, byCollision } from "./ids.ts";
import { byKey } from "./json.ts";

/**
 * The counts `docs/data-sources.md` records for a game build, by build and
 * then by source family.
 */
export const EXPECTED: { readonly [build: string]: { readonly [family: string]: number } } = {
  "5.0.0.1145604": {
    pins: 1060,
    "pin-types": 35,
    "regional-tiles": 838,
    "outdoor-tiles": 1610,
    "interior-textures": 1025,
    quests: 416,
    "quest-objectives": 3380,
    "quest-pins": 4715,
    "quest-starts": 326,
  },
};

/** What one stage found, emitted and skipped of a source family, in one region or overall. */
export interface SourceCount {
  readonly family: string;
  readonly region?: RegionId;
  readonly found: number;
  readonly emitted: number;
  readonly skipped?: CoverageSource["skipped"];
}

/** A reference the extractor could not resolve: a row of the coverage report. */
export type UnresolvedRow = CoverageReport["unresolved"][number];

/** The setting and size of the encoded images of one layer of a region: a row of the coverage report. */
export type EncodingRow = CoverageReport["encodings"][number];

/** A text table found and its English fallbacks: a row of the coverage report. */
export type LocaleRow = NonNullable<CoverageReport["locales"]>[number];

/** Everything a coverage report is built from, in any order. */
export interface CoverageInput {
  readonly gameBuild: string;
  readonly sources: ReadonlyArray<SourceCount>;
  readonly collisions: ReadonlyArray<FeatureCollision>;
  readonly unresolved: ReadonlyArray<UnresolvedRow>;
  readonly encodings: ReadonlyArray<EncodingRow>;
  readonly locales?: ReadonlyArray<LocaleRow>;
}

type Counts = Pick<CoverageSource, "found" | "emitted" | "skipped">;

const byRegion = Order.Struct({ region: Order.String });
const byKindReferenceReason = Order.Struct({
  kind: Order.String,
  reference: Order.String,
  reason: Order.String,
});
const byRegionLayer = Order.Struct({ region: Order.String, layer: Order.String });
const byTable = Order.Struct({ table: Order.String });

/**
 * The sums of `rows`' counts, with the counts of each skip reason added up and
 * sorted by reason; a reason whose sum is 0 is left out.
 */
function counts(rows: ReadonlyArray<SourceCount>): Counts {
  const skipped = new Map<string, number>();
  for (const { reason, count } of rows.flatMap((row) => row.skipped ?? [])) {
    skipped.set(reason, (skipped.get(reason) ?? 0) + count);
  }
  return {
    found: rows.reduce((sum, row) => sum + row.found, 0),
    emitted: rows.reduce((sum, row) => sum + row.emitted, 0),
    skipped: [...skipped]
      .filter(([, count]) => count !== 0)
      .toSorted(byKey)
      .map(([reason, count]) => ({ reason, count })),
  };
}

/**
 * The coverage report of `input`. Per family, by code unit: a total row
 * without a region that sums the family's rows and carries `expected` when
 * `EXPECTED` has the build and the family, then the family's rows that have a
 * region, by region. No other row has `expected`, and a difference from it is
 * reported, not thrown. Every row's `skipped` is merged by reason, without a
 * reason whose count is 0, and sorted by reason, empty when nothing was
 * skipped. `collisions` are sorted by region, kind and source tag,
 * `unresolved` by kind, reference and reason, `encodings` by region and layer,
 * `locales` by table and left out when empty.
 * Rows that tie keep their given order; `createCoverage` refuses the source
 * and encoding rows that could tie, so the report it builds is the same for
 * the same rows in any order.
 */
export function buildCoverage(input: CoverageInput): CoverageReport {
  const sources = Object.entries(Arr.groupBy(input.sources, (row) => row.family))
    .toSorted(byKey)
    .flatMap(([family, rows]): ReadonlyArray<CoverageSource> => {
      const expected = pipe(
        Record.get(EXPECTED, input.gameBuild),
        Option.flatMap(Record.get(family)),
        Option.getOrUndefined,
      );
      return [
        { family, ...counts(rows), ...(expected === undefined ? {} : { expected }) },
        ...rows
          .flatMap((row) =>
            row.region === undefined ? [] : [{ family, region: row.region, ...counts([row]) }],
          )
          .toSorted(byRegion),
      ];
    });
  return {
    gameBuild: input.gameBuild,
    sources,
    collisions: input.collisions.toSorted(byCollision),
    unresolved: input.unresolved.toSorted(byKindReferenceReason),
    encodings: input.encodings.toSorted(byRegionLayer),
    ...(input.locales === undefined || input.locales.length === 0
      ? {}
      : { locales: input.locales.toSorted(byTable) }),
  };
}

/** Rows that the pipeline and its stages add in any order, and the report built from them. */
export interface CoverageCollector {
  source(row: SourceCount): void;
  collision(row: FeatureCollision): void;
  unresolved(row: UnresolvedRow): void;
  encoding(row: EncodingRow): void;
  locale(row: LocaleRow): void;
  /** `buildCoverage` of every row added so far; it can be called again after more rows. */
  build(gameBuild: string): CoverageReport;
}

/**
 * A collector with no rows. A second source row with the same family and
 * region (or none), a second encoding with the same region and layer, or a
 * second locale row for one table, is a program mistake: a plain `Error`.
 */
export function createCoverage(): CoverageCollector {
  const sources: Array<SourceCount> = [];
  const collisions: Array<FeatureCollision> = [];
  const unresolved: Array<UnresolvedRow> = [];
  const encodings: Array<EncodingRow> = [];
  const locales: Array<LocaleRow> = [];
  return {
    source: (row) => {
      if (sources.some((other) => other.family === row.family && other.region === row.region)) {
        throw new Error(`coverage: a second row for ${row.family} in ${row.region ?? "no region"}`);
      }
      sources.push(row);
    },
    collision: (row) => {
      collisions.push(row);
    },
    unresolved: (row) => {
      unresolved.push(row);
    },
    encoding: (row) => {
      if (encodings.some((other) => other.region === row.region && other.layer === row.layer)) {
        throw new Error(`coverage: a second encoding for the ${row.layer} layer of ${row.region}`);
      }
      encodings.push(row);
    },
    locale: (row) => {
      if (locales.some((other) => other.table === row.table)) {
        throw new Error(`coverage: a second locale row for the ${row.table} table`);
      }
      locales.push(row);
    },
    build: (gameBuild) =>
      buildCoverage({
        gameBuild,
        sources: [...sources],
        collisions: [...collisions],
        unresolved: [...unresolved],
        encodings: [...encodings],
        locales: [...locales],
      }),
  };
}

import { Array as Arr, Order } from "effect";
import type { CoverageReport, CoverageSource, RegionId } from "../../src/data/schema.ts";
import type { FeatureCollision } from "./ids.ts";

/**
 * The counts `docs/data-sources.md` records for a game build, by build and
 * then by source family.
 */
export const EXPECTED: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  "5.0.0.1145604": {
    pins: 1060,
    "pin-types": 32,
    "regional-tiles": 838,
    "outdoor-tiles": 1610,
    "interior-textures": 1025,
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

/** Everything a coverage report is built from, in any order. */
export interface CoverageInput {
  readonly gameBuild: string;
  readonly sources: ReadonlyArray<SourceCount>;
  readonly collisions: ReadonlyArray<FeatureCollision>;
  readonly unresolved: ReadonlyArray<UnresolvedRow>;
  readonly encodings: ReadonlyArray<EncodingRow>;
}

type Counts = Pick<CoverageSource, "found" | "emitted" | "skipped">;

const byKey = Order.mapInput(Order.String, ([key]: readonly [string, unknown]) => key);

const byRegionKindTag: Order.Order<FeatureCollision> = Order.combine(
  Order.Struct({ region: Order.String, kind: Order.String, sourceTag: Order.String }),
  Order.mapInput(Arr.makeOrder(Order.String), (collision: FeatureCollision) => collision.ids),
);
const byKindReference = Order.Struct({
  kind: Order.String,
  reference: Order.String,
  reason: Order.String,
});
const byRegionLayer = Order.Struct({
  region: Order.String,
  layer: Order.String,
  setting: Order.String,
  bytes: Order.Number,
});

/** The sums of `rows`' counts, with the counts of each skip reason added up and sorted by reason. */
function counts(rows: ReadonlyArray<SourceCount>): Counts {
  const skipped = new Map<string, number>();
  for (const { reason, count } of rows.flatMap((row) => row.skipped ?? [])) {
    skipped.set(reason, (skipped.get(reason) ?? 0) + count);
  }
  return {
    found: rows.reduce((sum, row) => sum + row.found, 0),
    emitted: rows.reduce((sum, row) => sum + row.emitted, 0),
    skipped: [...skipped].toSorted(byKey).map(([reason, count]) => ({ reason, count })),
  };
}

/** The count `EXPECTED` holds for `family` in `gameBuild`; only its own keys, never `Object.prototype`'s. */
function expectedCount(gameBuild: string, family: string): number | undefined {
  const families = Object.hasOwn(EXPECTED, gameBuild) ? EXPECTED[gameBuild] : undefined;
  return families !== undefined && Object.hasOwn(families, family) ? families[family] : undefined;
}

/**
 * The coverage report of `input`, the same for the same rows in any order.
 * Per family, by code unit: a total row without a region that sums the
 * family's rows and carries `expected` when `EXPECTED` has the build and the
 * family, then one row per region, by code unit, that sums the rows of that
 * region. No other row has `expected`, and a difference from it is reported,
 * not thrown. Every row's `skipped` is merged by reason and sorted by reason,
 * empty when nothing was skipped. `collisions` are sorted by region, kind and
 * source tag, `unresolved` by kind and reference, `encodings` by region and
 * layer; the remaining fields break ties.
 */
export function buildCoverage(input: CoverageInput): CoverageReport {
  const sources = Object.entries(Arr.groupBy(input.sources, (row) => row.family))
    .toSorted(byKey)
    .flatMap(([family, rows]): ReadonlyArray<CoverageSource> => {
      const expected = expectedCount(input.gameBuild, family);
      const regional = rows.flatMap((row) =>
        row.region === undefined ? [] : [{ ...row, region: row.region }],
      );
      return [
        { family, ...counts(rows), ...(expected === undefined ? {} : { expected }) },
        ...Object.entries(Arr.groupBy(regional, (row) => row.region))
          .toSorted(byKey)
          .map(([, group]) => ({ family, region: group[0].region, ...counts(group) })),
      ];
    });
  return {
    gameBuild: input.gameBuild,
    sources,
    collisions: input.collisions.toSorted(byRegionKindTag),
    unresolved: input.unresolved.toSorted(byKindReference),
    encodings: input.encodings.toSorted(byRegionLayer),
  };
}

/** Rows that the pipeline and its stages add in any order, and the report built from them. */
export interface CoverageCollector {
  source(row: SourceCount): void;
  collision(row: FeatureCollision): void;
  unresolved(row: UnresolvedRow): void;
  encoding(row: EncodingRow): void;
  /** `buildCoverage` of every row added so far; it can be called again after more rows. */
  build(gameBuild: string): CoverageReport;
}

/** A collector with no rows. */
export function createCoverage(): CoverageCollector {
  const sources: Array<SourceCount> = [];
  const collisions: Array<FeatureCollision> = [];
  const unresolved: Array<UnresolvedRow> = [];
  const encodings: Array<EncodingRow> = [];
  return {
    source: (row) => {
      sources.push(row);
    },
    collision: (row) => {
      collisions.push(row);
    },
    unresolved: (row) => {
      unresolved.push(row);
    },
    encoding: (row) => {
      encodings.push(row);
    },
    build: (gameBuild) =>
      buildCoverage({
        gameBuild,
        sources: [...sources],
        collisions: [...collisions],
        unresolved: [...unresolved],
        encodings: [...encodings],
      }),
  };
}

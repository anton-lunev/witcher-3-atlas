// Small numeric helpers for the performance report.

export const round = (value: number, digits = 1): number => {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
};

export function percentile(values: ReadonlyArray<number>, p: number): number {
  if (values.length === 0) return Number.NaN;
  const sorted = values.toSorted((a, b) => a - b);
  const rank = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[rank] ?? Number.NaN;
}

export const median = (values: ReadonlyArray<number>): number => percentile(values, 50);

export const sum = (values: ReadonlyArray<number>): number =>
  values.reduce((total, value) => total + value, 0);

// The frame budget of a 60 Hz display; a gap of more than 1.5 budgets counts its missed frames.
export const FRAME_MS = 1000 / 60;

export interface FrameStats {
  readonly frames: number;
  readonly p50: number;
  readonly p95: number;
  readonly p99: number;
  readonly longest: number;
  readonly dropped: number;
}

export function frameStats(deltas: ReadonlyArray<number>): FrameStats {
  return {
    frames: deltas.length,
    p50: round(percentile(deltas, 50)),
    p95: round(percentile(deltas, 95)),
    p99: round(percentile(deltas, 99)),
    longest: round(Math.max(0, ...deltas)),
    dropped: sum(
      deltas.map((delta) => (delta > FRAME_MS * 1.5 ? Math.round(delta / FRAME_MS) - 1 : 0)),
    ),
  };
}

// The median of each numeric key over runs; other values come from the first run.
export function medianOf<T extends object>(runs: ReadonlyArray<T>): T {
  const [first] = runs;
  if (first === undefined) throw new Error("no runs to summarise");
  const merged: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(first)) {
    if (typeof value === "number") {
      merged[key] = round(
        median(
          runs
            .map((run) => Object.entries(run).find(([name]) => name === key)?.[1])
            .filter(isNumber),
        ),
      );
    } else if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      merged[key] = medianOf(
        runs.map((run) => Object.entries(run).find(([name]) => name === key)?.[1]).filter(isObject),
      );
    } else {
      merged[key] = value;
    }
  }
  // The keys are the first run's own, so the merged record has T's shape.
  return merged as T;
}

const isNumber = (value: unknown): value is number => typeof value === "number";
const isObject = (value: unknown): value is object =>
  typeof value === "object" && value !== null && !Array.isArray(value);

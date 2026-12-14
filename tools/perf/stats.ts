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

export function median(values: ReadonlyArray<number>): number {
  const sorted = values.filter(Number.isFinite).toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const upper = sorted[mid] ?? Number.NaN;
  return sorted.length % 2 === 1 ? upper : round(((sorted[mid - 1] ?? upper) + upper) / 2, 4);
}

export const sum = (values: ReadonlyArray<number>): number =>
  values.reduce((total, value) => total + value, 0);

export function layoutShiftScore(
  shifts: ReadonlyArray<{ readonly t: number; readonly value: number; readonly input: boolean }>,
): number {
  let start = 0;
  let last = -Infinity;
  let score = 0;
  let peak = 0;
  for (const shift of shifts) {
    if (shift.input) continue;
    if (shift.t - last >= 1000 || shift.t - start >= 5000) {
      start = shift.t;
      score = 0;
    }
    score += shift.value;
    last = shift.t;
    peak = Math.max(peak, score);
  }
  return round(peak, 3);
}

// The frame budget of a 60 Hz display; a gap of more than 1.5 budgets counts its missed frames.
export const FRAME_MS = 1000 / 60;

export interface FrameStats {
  readonly frames: number;
  readonly p50: number;
  readonly p95: number;
  readonly p99: number;
  readonly longest: number;
  readonly longFrames: number;
  readonly dropped: number;
}

export function frameStats(deltas: ReadonlyArray<number>): FrameStats {
  return {
    frames: deltas.length,
    p50: round(percentile(deltas, 50)),
    p95: round(percentile(deltas, 95)),
    p99: round(percentile(deltas, 99)),
    longest: round(Math.max(0, ...deltas)),
    longFrames: deltas.filter((delta) => delta > FRAME_MS * 2).length,
    dropped: sum(
      deltas.map((delta) => (delta > FRAME_MS * 1.5 ? Math.round(delta / FRAME_MS) - 1 : 0)),
    ),
  };
}

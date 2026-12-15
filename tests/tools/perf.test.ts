import { expect, it } from "vitest";
import { countPopIns } from "../../tools/perf/popin.ts";
import { type Result, summarise, workCounters } from "../../tools/perf/scenarios.ts";
import { frameStats, layoutShiftScore } from "../../tools/perf/stats.ts";

const run = (cpu: number, ms: number): Result => ({
  name: "map-pan-mid-all",
  group: "map",
  status: "ok",
  values: { machineCpuPct: cpu, cls: 0.003, longestTask: ms },
  frames: frameStats([ms]),
});

it("counts pins returning after a blank frame but ignores pins entering at the edge", () => {
  const tile = { id: 1, x: 100, y: 100, w: 256, h: 256 };
  const pin = { x: 100, y: 100, w: 20, h: 20 };
  const size = { width: 600, height: 400 };
  const result = countPopIns([
    { ...size, time: 0, tiles: [tile], sprites: [] },
    { ...size, time: 16, tiles: [{ ...tile, x: 180 }], sprites: [pin, { ...pin, x: 180 }] },
    { ...size, time: 32, tiles: [tile], sprites: [pin] },
  ]);
  expect(result.compared).toBe(2);
  expect(result.popIns).toBe(1);
  expect(result.samples).toEqual([{ frame: 1, ...pin, x: 180 }]);
});

it("reports contention per run even when the median load is quiet", () => {
  const result = summarise([run(40, 10), run(15, 30), run(41, 20)]);
  expect(result?.values).toMatchObject({
    runs: 3,
    contendedRuns: 1,
    machineCpuPct: 40,
    cls: 0.003,
    longestTask: 20,
  });
});

it("keeps later milestones and averages both middle samples after failures", () => {
  const failed: Result = { ...run(100, 100), status: "failed", note: "timeout" };
  const result = summarise([
    failed,
    run(30, 20),
    { ...run(10, 50), values: { machineCpuPct: 10, longestTask: 50, pinsDrawn: 800 } },
  ]);
  expect(result?.values).toMatchObject({
    runs: 2,
    failedRuns: 1,
    contendedRuns: 0,
    longestTask: 35,
    pinsDrawn: 800,
  });
  expect(result?.frames?.p95).toBe(35);
  expect(summarise([failed])?.status).toBe("failed");
});

it("measures the largest layout shift window, ignoring recent input", () => {
  const shifts = [0, 900, 1800, 2700, 3600, 4500, 5100, 6200].map((t) => ({
    t,
    value: 0.01,
    input: false,
  }));
  expect(layoutShiftScore([...shifts, { t: 6300, value: 1, input: true }])).toBe(0.06);
});

it("resets every work counter on navigation, regardless of whether it grew", () => {
  const before = { NavigationStart: 1, LayoutCount: 3, RecalcStyleCount: 7 };
  const after = { NavigationStart: 2, LayoutCount: 2, RecalcStyleCount: 8 };
  expect(workCounters(before, after)).toMatchObject({ layouts: 2, styleRecalcs: 8 });
  expect(workCounters(before, { ...after, NavigationStart: 1 }).styleRecalcs).toBe(1);
});

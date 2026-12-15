import { expect, it, vi } from "vitest";
import { SpriteWriter } from "../../src/map/gl/instances.ts";
import { MASK_FADE, MASK_GLIDE, MASK_HIDDEN } from "../../src/map/gl/backend.ts";
import { countPopIns, installPopIn, type Frame } from "../../tools/perf/popin.ts";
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
  // The first frame has no frame before it to follow glides in.
  expect(result.samples).toEqual([{ frame: 1, time: 16, ...pin, x: 180, kind: "untracked" }]);
});

it("tells glide landings, covered spots, fades, blinks and edge entries from bare pop-ins", () => {
  const tile = { id: 1, x: 300, y: 200, w: 256, h: 256 };
  const at = (
    x: number,
    y: number,
  ): { x: number; y: number; w: number; h: number; fading?: true } => ({
    x,
    y,
    w: 20,
    h: 20,
  });
  const frame = (time: number, sprites: Array<ReturnType<typeof at>>) => ({
    width: 600,
    height: 400,
    time,
    tiles: [tile],
    sprites,
  });
  const a = at(200, 200);
  const result = countPopIns(
    [
      frame(0, [a, at(300, 150)]),
      frame(16, [a, at(310, 150)]),
      // A badge lands beside the gliding sprite; another pin appears with nothing moving near it.
      frame(32, [a, at(320, 150), at(330, 170), at(100, 300)]),
      // One more appears under a panel, and `a` misses a frame.
      frame(48, [at(330, 150), at(330, 170), at(100, 300), at(450, 300)]),
      // A pin a level change showed fades in, as the GL layer reports it.
      frame(64, [
        a,
        at(330, 150),
        at(330, 170),
        at(100, 300),
        at(450, 300),
        at(60, 200),
        { ...at(200, 320), fading: true },
      ]),
    ],
    40,
    (x) => x > 400,
  );
  expect(result.byKind).toEqual({
    glide: 1,
    fade: 1,
    edge: 1,
    blink: 1,
    covered: 1,
    untracked: 0,
    bare: 1,
  });
  expect(result.samples.find((sample) => sample.kind === "bare")).toMatchObject({
    frame: 2,
    x: 100,
    y: 300,
  });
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

it("reads GL draw ranges and masks, including a fade interrupted by a glide", () => {
  vi.stubGlobal("window", {});
  vi.stubGlobal("document", { timeline: { currentTime: 12 } });
  vi.stubGlobal("CanvasRenderingContext2D", class {});
  try {
    installPopIn();
    const frames: Frame[] = [];
    const state = window.__atlasPopIn!;
    Reflect.set(state, "frames", frames);
    const probe = state.gl!;
    const writer = new SpriteWriter(true);
    const sprite = { left: -8, top: -8, width: 16, height: 16, x: 0, y: 0, page: 0, opacity: 1 };
    for (let i = 0; i < 5; i++) writer.push(i * 20, 0, sprite, i, 0, 0);
    const buffer = { kind: "glide" as const, count: 5, bytes: writer.bytes().byteLength };
    probe.upload(buffer, writer.bytes());
    const mask = { owners: 5 };
    probe.mask(mask, new Uint8Array([0, MASK_HIDDEN, MASK_FADE, MASK_GLIDE, 0]));
    probe.frame(
      { width: 400, height: 400, centre: [0, 0], pixelRatio: 2, resolution: 1, rotation: 0 },
      [
        {
          buffer,
          mask,
          first: 1,
          count: 3,
          t: 0.5,
          opacity: 1,
          snap: false,
          glideHides: true,
          fade: 0.5,
        },
      ],
      0,
      MASK_FADE,
      MASK_GLIDE,
      MASK_HIDDEN,
    );
    expect(frames[0]?.sprites).toEqual([{ x: 240, y: 200, w: 16, h: 16, fading: true }]);
  } finally {
    vi.unstubAllGlobals();
  }
});

import { expect, test, vi } from "vitest";
import { SLICE_MS, whenIdle } from "../../src/map/gl/idle.ts";

test("a timed-out idle callback gets one slice despite zero idle time", () => {
  vi.useFakeTimers({ toFake: ["performance"] });
  const request = vi.fn<typeof requestIdleCallback>().mockReturnValue(1);
  vi.stubGlobal("requestIdleCallback", request);
  try {
    whenIdle(
      (left) => {
        expect(left()).toBe(SLICE_MS);
        vi.advanceTimersByTime(SLICE_MS);
        expect(left()).toBeLessThanOrEqual(0);
      },
      { timeout: 50 },
    );
    request.mock.calls[0]![0]({ didTimeout: true, timeRemaining: () => 0 });
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

test("the timer fallback yields on its deadline and can be cancelled", () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  vi.stubGlobal("requestIdleCallback", undefined);
  try {
    const run = vi.fn((left: () => number) => {
      expect(left()).toBe(8);
      vi.advanceTimersByTime(8);
      expect(left()).toBeLessThanOrEqual(0);
    });
    whenIdle(run)();
    whenIdle(run);
    vi.advanceTimersByTime(32);
    expect(run).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

import { expect, test, vi } from "vitest";
import { whenIdle } from "../../src/map/gl/idle.ts";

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

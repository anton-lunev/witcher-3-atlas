import { afterEach, expect, test, vi } from "vitest";
import { cancelIntent, onIntent } from "../../src/data/prefetch.ts";

afterEach(() => {
  cancelIntent();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("only the last resting destination warms, and leaving, scrolling or Save-Data cancels it", () => {
  vi.useFakeTimers();
  const connection = { saveData: false };
  vi.stubGlobal("navigator", { onLine: true, connection });
  const event = { currentTarget: document.body };
  const warm = vi.fn();
  const link = onIntent(warm);
  for (let i = 0; i < 100; i++) {
    link.onMouseMove(event);
    vi.advanceTimersByTime(10);
    link.onMouseLeave(event);
  }
  link.onFocus(event);
  link.onBlur(event);
  vi.advanceTimersByTime(1000);
  expect(warm).not.toHaveBeenCalled();
  link.onMouseMove(event);
  document.dispatchEvent(new Event("scroll"));
  vi.advanceTimersByTime(1000);
  expect(warm).not.toHaveBeenCalled();
  link.onFocus(event);
  connection.saveData = true;
  vi.advanceTimersByTime(1000);
  expect(warm).not.toHaveBeenCalled();
  connection.saveData = false;
  link.onFocus(event);
  const next = vi.fn();
  const other = onIntent(next);
  other.onFocus({ currentTarget: document.documentElement });
  vi.advanceTimersByTime(100);
  expect(warm).not.toHaveBeenCalled();
  expect(next).toHaveBeenCalledTimes(1);
  link.onMouseMove(event);
  vi.advanceTimersByTime(400);
  expect(warm).not.toHaveBeenCalled();
  vi.advanceTimersByTime(100);
  expect(warm).toHaveBeenCalledTimes(1);
});

import { expect, test } from "vitest";
import { canPrefetch } from "../../src/data/prefetch.ts";

test("speculation respects Save-Data, offline, and slow links", () => {
  expect(canPrefetch({ onLine: true })).toBe(true);
  expect(canPrefetch({ onLine: false })).toBe(false);
  for (const connection of [
    { saveData: true },
    { effectiveType: "slow-2g" },
    { effectiveType: "3g" },
    { effectiveType: "4g", downlink: 1.6 },
  ]) {
    expect(canPrefetch({ onLine: true, connection })).toBe(false);
  }
  expect(canPrefetch({ onLine: true, connection: { effectiveType: "4g", downlink: 9 } })).toBe(
    true,
  );
});

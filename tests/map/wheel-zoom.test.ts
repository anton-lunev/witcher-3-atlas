import { easeOut } from "ol/easing";
import { expect, test } from "vitest";
import { easeFrom } from "../../src/map/wheel-zoom.ts";

test("the ease from a slope of 3 is easeOut, and every ease ends at rest on its target", () => {
  for (const t of [0, 0.25, 0.5, 0.75, 1]) expect(easeFrom(3)(t)).toBeCloseTo(easeOut(t), 12);
  for (const slope of [-3, -1, 0, 1.5, 3]) {
    const ease = easeFrom(slope);
    expect(ease(0)).toBe(0);
    expect(ease(1)).toBe(1);
    expect((ease(1) - ease(1 - 1e-6)) / 1e-6).toBeCloseTo(0, 4);
    expect((ease(1e-6) - ease(0)) / 1e-6).toBeCloseTo(slope, 4);
  }
});

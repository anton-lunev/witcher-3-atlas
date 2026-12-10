import { expect, test } from "vitest";
import {
  artworkOffsets,
  eaveScales,
  parseAlignment,
  quartiles,
  roofConfident,
  statusOf,
} from "../../tools/plan-alignment/summary.ts";

const HEAD =
  "region\tplan\tlevel\tbuilding\troofed\troof_dx_m\troof_dy_m\troof_offset_m\troof_rot_deg\troof_scale\troof_score\troof_baseline\troof_at_limit\tfp_offset_m\tfp_rot_deg\tfp_scale";

// A region's roof fits: `n` buildings whose roofs stand `east`, `north` off, give or take 0.4 m.
const fits = (region: string, n: number, east: number, north: number, extra = "") =>
  Array.from({ length: n }, (_, at) => {
    const dx = east + ((at % 5) - 2) * 0.2;
    const dy = north + ((at % 3) - 1) * 0.4;
    return [
      region,
      `p${at}`,
      0,
      "building",
      0.9,
      dx,
      dy,
      Math.hypot(dx, dy),
      0.5,
      1.2,
      0.8,
      0.3,
      0,
      0.1,
      0,
      1.03,
    ]
      .join("\t")
      .concat(extra);
  });

test("the confident roof fits of a region give its artwork offset, added to the one already applied", () => {
  const rows = parseAlignment(
    [
      HEAD,
      ...fits("velen-novigrad", 30, -2, 1.8),
      ...fits("skellige", 30, 0.2, 0.3),
      ...fits("toussaint", 10, 3, 3),
    ].join("\n"),
  );
  const offsets = artworkOffsets(rows, {});
  // Skellige is under 0.6 m and Toussaint has too few fits; Velen's painted map moves with its minimap.
  expect(offsets).toEqual({
    "velen-novigrad": {
      outdoor: { east: -2, north: 1.8 },
      regional: { east: -2.03, north: 1.28 },
    },
  });
  // Measured again on tiles already moved, the residue adds to what was applied.
  const again = parseAlignment([HEAD, ...fits("velen-novigrad", 30, 0.1, -0.1)].join("\n"));
  expect(artworkOffsets(again, offsets)["velen-novigrad"]?.outdoor).toEqual({
    east: -1.9,
    north: 1.7,
  });
});

test("a fit counts as confident only when it beats the plan as drawn and stays inside its limits", () => {
  const [row] = parseAlignment([HEAD, ...fits("a", 1, 0, 0)].join("\n"));
  expect(roofConfident(row!)).toBe(true);
  expect(roofConfident({ ...row!, roof_baseline: "0.6" })).toBe(false);
  expect(roofConfident({ ...row!, roof_at_limit: "1" })).toBe(false);
  expect(roofConfident({ ...row!, roofed: "0.3" })).toBe(false);
});

test("quartiles take the upper median", () => {
  expect(quartiles([4, 1, 3, 2])).toEqual([2, 3, 4]);
});

test("a level's status against the roofs uses the region's eave scale; the trigger is graded apart", () => {
  const rows = parseAlignment([HEAD, ...fits("a", 5, 0, 0)].join("\n"));
  const eaves = eaveScales(rows);
  expect(eaves.get("a")).toBe(1.2);
  const [row] = rows;
  const near = { ...row!, roof_offset_m: "0.5", roof_rot_deg: "0.5", roof_scale: "1.2" };
  expect(statusOf(near, eaves)).toEqual({ roof: "within", trigger: "near" });
  expect(statusOf({ ...near, roof_rot_deg: "3" }, eaves).roof).toBe("near");
  expect(statusOf({ ...near, roof_scale: "0.9" }, eaves).roof).toBe("off");
  expect(statusOf({ ...near, roof_at_limit: "1" }, eaves).roof).toBe("unmeasured");
});

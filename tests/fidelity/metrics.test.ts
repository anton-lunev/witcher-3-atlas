import { expect, test } from "vitest";
import { blank, type Rgba } from "../../tools/fidelity/image.ts";
import {
  CALIBRATION_MARGIN,
  type CompareOptions,
  MODEL_FAULT,
  PIXEL,
  SCREENSHOT,
  compare,
  judge,
} from "../../tools/fidelity/metrics.ts";

type Colour = readonly [number, number, number, number];
const paint = (image: Rgba, size: number, at: readonly [number, number], colour: Colour): Rgba => {
  for (let y = at[1]; y < at[1] + size; y++)
    for (let x = at[0]; x < at[0] + size; x++) image.data.set(colour, (y * image.width + x) * 4);
  return image;
};
const square = (at: readonly [number, number], colour: Colour): Rgba =>
  paint(blank(20, 20), 10, at, colour);
const WHITE: Colour = [255, 255, 255, 255];
const OPTIONS: CompareOptions = {
  pixel: PIXEL,
  align: "anchor",
  radius: 2,
  background: [138, 115, 80],
  opaque: false,
};

test("the thresholds are section 11's", () => {
  expect([PIXEL, SCREENSHOT, MODEL_FAULT, CALIBRATION_MARGIN]).toEqual([
    24,
    { pixel: 48, share: 0.2, ssim: 0.8 },
    { pixel: 24, share: 0.03, ssim: 0.995 },
    { share: 0.02, ssim: 0.005 },
  ]);
});

test("an image against itself has no differing pixel and an SSIM of 1", () => {
  const { metrics } = compare(square([5, 5], WHITE), square([5, 5], WHITE), OPTIONS);
  expect([metrics.inked, metrics.differing, metrics.share, metrics.offset]).toEqual([
    100,
    0,
    0,
    [0, 0],
  ]);
  expect(metrics.ssim).toBeCloseTo(1, 6);
});

test("a pixel differs above the threshold, and transparent pixels are equal whatever their colour", () => {
  const near = compare(
    square([5, 5], WHITE),
    square([5, 5], [231, 255, 255, 255]),
    OPTIONS,
  ).metrics;
  const far = compare(square([5, 5], WHITE), square([5, 5], [230, 255, 255, 255]), OPTIONS).metrics;
  const clear = compare(
    square([5, 5], [255, 0, 0, 0]),
    square([5, 5], [0, 0, 255, 0]),
    OPTIONS,
  ).metrics;
  expect([near.differing, far.differing, far.share, clear.inked, clear.share]).toEqual([
    0, 100, 1, 0, 0,
  ]);
});

test("an anchored element is measured where it is placed, a searched one where it fits best", () => {
  const anchored = compare(square([5, 5], WHITE), square([6, 5], WHITE), OPTIONS).metrics;
  const searched = compare(square([5, 5], WHITE), square([6, 5], WHITE), {
    ...OPTIONS,
    align: "search",
  }).metrics;
  expect([anchored.offset, anchored.differing, searched.offset, searched.differing]).toEqual([
    [-1, 0],
    20,
    [-1, 0],
    0,
  ]);
});

test("against an opaque reference only the app's footprint is compared", () => {
  const reference = paint(
    paint(blank(20, 20, [138, 115, 80, 255]), 10, [5, 5], WHITE),
    2,
    [0, 0],
    [0, 0, 0, 255],
  );
  const { metrics } = compare(reference, square([5, 5], WHITE), {
    ...OPTIONS,
    pixel: 48,
    opaque: true,
  });
  // the 10 px square grown by 2 px on each side; the dark mark in the corner is outside it
  expect([metrics.inked, metrics.differing]).toEqual([196, 0]);
});

test("a calibrated entry may be 2 points of share and 0.005 of SSIM worse than its calibration, and no more", () => {
  const calibrated = {
    _tag: "Calibrated",
    pixel: 24,
    calibration: { share: 0.05, ssim: 0.9 },
  } as const;
  const failures = [
    judge({ share: 0.069, ssim: 0.9 }, calibrated),
    judge({ share: 0.071, ssim: 0.9 }, calibrated),
    judge({ share: 0.05, ssim: 0.8951 }, calibrated),
    judge({ share: 0.05, ssim: 0.8949 }, calibrated),
  ];
  expect(failures.map((list) => list.length)).toEqual([0, 1, 0, 1]);
  expect(judge({ share: 0.2, ssim: 0.8 }, { _tag: "Fixed", ...SCREENSHOT })).toEqual([]);
  expect(judge({ share: 0.21, ssim: 0.8 }, { _tag: "Fixed", ...SCREENSHOT })).toHaveLength(1);
});

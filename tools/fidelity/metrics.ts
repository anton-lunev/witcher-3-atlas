// The numbers of one comparison by the method of docs/ui.md section 11: registration, the share of
// pixels over a threshold, structural similarity, and a heat map of the differences.
import { ssim } from "ssim.js";
import { blank, type Box, crop, over, padTo, type Rgba } from "./image.ts";

/** A pixel differs when a premultiplied channel (0–255), alpha included, differs by more than this. */
export const PIXEL = 24;
/** The thresholds against a crop of a game screenshot. */
export const SCREENSHOT = { pixel: 48, share: 0.2, ssim: 0.8 } as const;
/** The thresholds of the model alone against JPEXS. */
export const MODEL_FAULT = { pixel: 24, share: 0.03, ssim: 0.995 } as const;
/** How much worse than its calibration a calibrated entry may be. */
export const CALIBRATION_MARGIN = { share: 0.02, ssim: 0.005 } as const;

export interface CompareOptions {
  readonly pixel: number;
  /** `anchor`: measured at no shift; `search`: measured at the registered shift. */
  readonly align: "anchor" | "search";
  /** Whole-pixel shifts searched, per axis. */
  readonly radius: number;
  /** The colour both images are put over for SSIM, and the app's image for an opaque reference. */
  readonly background: readonly [number, number, number];
  /** The reference is a screenshot: only the app's footprint is compared. */
  readonly opaque: boolean;
}

export interface Metrics {
  /** The whole-pixel shift of the app's image that best matches the reference. */
  readonly offset: readonly [number, number];
  readonly inked: number;
  readonly differing: number;
  readonly share: number;
  readonly ssim: number;
  /** The region the numbers were measured over. */
  readonly window: Box;
}

export interface Comparison {
  readonly metrics: Metrics;
  /** The reference, padded to the shared canvas. */
  readonly reference: Rgba;
  /** The app's image as it was measured: shifted, and over the background for an opaque reference. */
  readonly app: Rgba;
  readonly heat: Rgba;
}

export type Judgement =
  | {
      readonly _tag: "Fixed";
      readonly pixel: number;
      readonly share: number;
      readonly ssim: number;
    }
  | {
      readonly _tag: "Calibrated";
      readonly pixel: number;
      readonly calibration: { readonly share: number; readonly ssim: number };
    };

type Rgb = readonly [number, number, number];

const channel = (image: Rgba, i: number): number => image.data[i] ?? 0;

/** Channel `c` of the pixel at byte `i`, premultiplied by its alpha; alpha itself for `c` 3. */
const premultiplied = (image: Rgba, i: number, c: number): number =>
  c === 3 ? channel(image, i + 3) : (channel(image, i + c) * channel(image, i + 3)) / 255;

const fullBox = (image: Rgba): Box => ({ x: 0, y: 0, width: image.width, height: image.height });

/** The bounding box of the pixels whose alpha is above 0. */
function alphaBox(image: Rgba): Box | undefined {
  let x0 = image.width;
  let y0 = image.height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      if (channel(image, (y * image.width + x) * 4 + 3) === 0) continue;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  }
  return x1 < 0 ? undefined : { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}

function union(a: Box | undefined, b: Box | undefined): Box | undefined {
  if (a === undefined) return b;
  if (b === undefined) return a;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}

/** The box grown by `by` on every side, kept inside a canvas of `width` × `height`. */
function grow(box: Box, by: number, width: number, height: number): Box {
  const x = Math.max(0, box.x - by);
  const y = Math.max(0, box.y - by);
  return {
    x,
    y,
    width: Math.min(width, box.x + box.width + by) - x,
    height: Math.min(height, box.y + box.height + by) - y,
  };
}

/** The image moved by whole pixels inside the same canvas. */
const shift = (image: Rgba, dx: number, dy: number): Rgba =>
  dx === 0 && dy === 0
    ? image
    : crop(image, { x: -dx, y: -dy, width: image.width, height: image.height });

/**
 * The sum of absolute premultiplied differences over `box`, the app's image shifted by (dx, dy).
 * With `background`, the app's image is put over it first (an opaque reference).
 */
function differenceSum(
  reference: Rgba,
  app: Rgba,
  box: Box,
  dx: number,
  dy: number,
  background: Rgb | undefined,
): number {
  let sum = 0;
  for (let y = box.y; y < box.y + box.height; y++) {
    for (let x = box.x; x < box.x + box.width; x++) {
      const i = (y * reference.width + x) * 4;
      const ax = x - dx;
      const ay = y - dy;
      const inside = ax >= 0 && ay >= 0 && ax < app.width && ay < app.height;
      const j = (ay * app.width + ax) * 4;
      const alpha = inside ? channel(app, j + 3) : 0;
      for (let c = 0; c < 4; c++) {
        let value = inside ? premultiplied(app, j, c) : 0;
        if (background !== undefined) {
          value = c === 3 ? 255 : value + (background[c] ?? 0) * (1 - alpha / 255);
        }
        sum += Math.abs(premultiplied(reference, i, c) - value);
      }
    }
  }
  return sum;
}

/** The whole-pixel shift within `radius` with the least difference; a tie goes to the shorter shift. */
function register(
  reference: Rgba,
  app: Rgba,
  radius: number,
  background: Rgb | undefined,
): readonly [number, number] {
  const { width, height } = reference;
  const box =
    background !== undefined
      ? fullBox(reference)
      : grow(
          union(alphaBox(reference), alphaBox(app)) ?? fullBox(reference),
          radius + 1,
          width,
          height,
        );
  let best: readonly [number, number] = [0, 0];
  let bestSum = differenceSum(reference, app, box, 0, 0, background);
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx === 0 && dy === 0) continue;
      const sum = differenceSum(reference, app, box, dx, dy, background);
      const tie = Math.abs(sum - bestSum) <= 1e-6;
      if ((sum < bestSum && !tie) || (tie && Math.hypot(dx, dy) < Math.hypot(best[0], best[1]))) {
        bestSum = sum;
        best = [dx, dy];
      }
    }
  }
  return best;
}

/** 1 where the image's alpha is above 0, grown by `by` pixels (a square). */
function footprintOf(image: Rgba, by: number): Uint8Array {
  const { width, height } = image;
  const mask = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (channel(image, (y * width + x) * 4 + 3) === 0) continue;
      for (let my = Math.max(0, y - by); my <= Math.min(height - 1, y + by); my++) {
        for (let mx = Math.max(0, x - by); mx <= Math.min(width - 1, x + by); mx++) {
          mask[my * width + mx] = 1;
        }
      }
    }
  }
  return mask;
}

function maskBox(mask: Uint8Array, width: number): Box | undefined {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -1;
  let y1 = -1;
  for (let p = 0; p < mask.length; p++) {
    if (mask[p] !== 1) continue;
    const x = p % width;
    const y = Math.floor(p / width);
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return x1 < 0 ? undefined : { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}

/** `inside` where the mask is 1, `outside` elsewhere. */
function merge(inside: Rgba, outside: Rgba, mask: Uint8Array): Rgba {
  const out = blank(inside.width, inside.height);
  for (let p = 0; p < mask.length; p++) {
    const source = mask[p] === 1 ? inside : outside;
    out.data.set(source.data.subarray(p * 4, p * 4 + 4), p * 4);
  }
  return out;
}

const HEAT_STOPS: ReadonlyArray<readonly [number, number, number, number]> = [
  [0, 0, 0, 0],
  [0.08, 20, 40, 160],
  [0.3, 200, 20, 20],
  [0.6, 255, 210, 0],
  [1, 255, 255, 255],
];

/** The heat colour of a difference 0–255: black, blue, red, yellow, white. */
function heatColour(difference: number): readonly [number, number, number, number] {
  const t = Math.min(1, difference / 255);
  for (let k = 1; k < HEAT_STOPS.length; k++) {
    const [t0, r0, g0, b0] = HEAT_STOPS[k - 1] ?? [0, 0, 0, 0];
    const [t1, r1, g1, b1] = HEAT_STOPS[k] ?? [1, 255, 255, 255];
    if (t <= t1) {
      const u = (t - t0) / (t1 - t0);
      return [
        Math.round(r0 + (r1 - r0) * u),
        Math.round(g0 + (g1 - g0) * u),
        Math.round(b0 + (b1 - b0) * u),
        255,
      ];
    }
  }
  return [255, 255, 255, 255];
}

/** Where an opaque comparison skips a pixel: outside the app's footprint. */
const OUTSIDE_FOOTPRINT = [20, 20, 20, 255] as const;

/** Compares the app's image with the reference by the method of section 11. */
export function compare(reference: Rgba, app: Rgba, options: CompareOptions): Comparison {
  const width = Math.max(reference.width, app.width);
  const height = Math.max(reference.height, app.height);
  const padded = padTo(reference, width, height);
  const appPadded = padTo(app, width, height);
  const background = options.opaque ? options.background : undefined;
  const offset = register(padded, appPadded, options.radius, background);
  const at = options.align === "search" ? offset : ([0, 0] as const);
  const shifted = shift(appPadded, at[0], at[1]);
  // An opaque reference carries terrain and labels round the element: only the app's footprint is
  // compared, and outside it the reference stands in for the app.
  let footprint: Uint8Array | undefined;
  let measured = shifted;
  if (background !== undefined) {
    footprint = footprintOf(shifted, 2);
    measured = merge(over(shifted, background), padded, footprint);
  }
  const canvas: Box = { x: 0, y: 0, width, height };
  const window =
    footprint === undefined
      ? grow(union(alphaBox(padded), alphaBox(measured)) ?? canvas, 2, width, height)
      : (maskBox(footprint, width) ?? canvas);

  let inked = 0;
  let differing = 0;
  const heat = blank(width, height, [0, 0, 0, 255]);
  for (let y = window.y; y < window.y + window.height; y++) {
    for (let x = window.x; x < window.x + window.width; x++) {
      const i = (y * width + x) * 4;
      if (footprint !== undefined && footprint[y * width + x] !== 1) {
        heat.data.set(OUTSIDE_FOOTPRINT, i);
        continue;
      }
      let largest = 0;
      for (let c = 0; c < 4; c++) {
        largest = Math.max(
          largest,
          Math.abs(premultiplied(padded, i, c) - premultiplied(measured, i, c)),
        );
      }
      if (channel(padded, i + 3) > 0 || channel(measured, i + 3) > 0) inked++;
      if (largest > options.pixel) differing++;
      heat.data.set(heatColour(largest), i);
    }
  }

  const windowSize = Math.min(11, window.width, window.height);
  const similarity =
    windowSize < 3
      ? 1
      : ssim(
          over(crop(padded, window), options.background),
          over(crop(measured, window), options.background),
          {
            ssim: "gaussian",
            downsample: false,
            windowSize,
            bitDepth: 8,
            k1: 0.01,
            k2: 0.03,
            rgb2grayVersion: "integer",
          },
        ).mssim;

  return {
    metrics: {
      offset,
      inked,
      differing,
      share: inked === 0 ? 0 : differing / inked,
      ssim: similarity,
      window,
    },
    reference: padded,
    app: measured,
    heat,
  };
}

/** A share as a percentage with two decimals, as section 11 writes it. */
export const percent = (value: number): string => `${(value * 100).toFixed(2)} %`;

/** The ways the numbers fall outside the judgement's thresholds, empty when within. */
export function judge(
  metrics: Pick<Metrics, "share" | "ssim">,
  judgement: Judgement,
): ReadonlyArray<string> {
  const { share, ssim: least } =
    judgement._tag === "Fixed"
      ? judgement
      : {
          share: judgement.calibration.share + CALIBRATION_MARGIN.share,
          ssim: judgement.calibration.ssim - CALIBRATION_MARGIN.ssim,
        };
  const failures: Array<string> = [];
  if (metrics.share > share) failures.push(`share ${percent(metrics.share)} > ${percent(share)}`);
  if (metrics.ssim < least) failures.push(`SSIM ${metrics.ssim.toFixed(4)} < ${least.toFixed(4)}`);
  return failures;
}

// The game's elements as SVG documents (docs/ui.md sections 4.1, 4.3 and 7.1): the layer model of
// the extractor, in twips, written as one self-contained document per element and device pixel
// ratio, after the simplification pass of `simplifyLayers`.
import type { PinFilter, PinFilteredLayer, PinLayer, PinPaint, PinPaintLayer } from "./model.ts";

/** Twips per stage pixel. */
export const TWIPS_PER_PIXEL = 20;

/** The device pixel ratios a picture is written for: index 0 is ratio 1. */
export const RATIOS = [1, 2, 3] as const;

/** A bitmap an Image layer names by its key, as unpremultiplied RGBA pixels. */
export interface SvgBitmap {
  readonly rgba: Uint8Array;
  readonly width: number;
  readonly height: number;
}

/**
 * How a document is drawn: `box` is its view box in twips, `width` × `height` its size in CSS px
 * (whole, so that Chromium does not resample the picture), and `ratio` the device pixel ratio it is
 * written for: no line is drawn thinner than one device pixel, as Flash draws it.
 */
export interface SvgView {
  readonly box: readonly [number, number, number, number];
  readonly width: number;
  readonly height: number;
  readonly ratio: number;
}

type Box = readonly [number, number, number, number];

/** A number in the shortest form with at most `decimals` decimals: no leading zero, no `-0`. */
export function svgNumber(value: number, decimals = 3): string {
  const scale = 10 ** decimals;
  const rounded = Math.round(value * scale) / scale;
  if (rounded === 0) return "0";
  return String(rounded).replace(/^(-?)0\./, "$1.");
}

/** `#aabbcc` as `#abc` where the six digits are three pairs. */
const colour = (hex: string): string =>
  /^#([0-9a-f])\1([0-9a-f])\2([0-9a-f])\3$/.test(hex) ? `#${hex[1]}${hex[3]}${hex[5]}` : hex;

type Command = readonly [letter: "M" | "L" | "Q" | "Z", ...tenths: ReadonlyArray<number>];

/** Path data of absolute M, L, Q and Z with one-decimal numbers, as commands in tenths of a twip. */
function commands(d: string): ReadonlyArray<Command> {
  const result: Array<Command> = [];
  const tokens = d.match(/[MLQZ]|-?\d+(?:\.\d+)?/g) ?? [];
  let letter: Command[0] | undefined;
  let numbers: Array<number> = [];
  const flush = (): void => {
    if (letter !== undefined) result.push([letter, ...numbers]);
    numbers = [];
  };
  for (const token of tokens) {
    if (token === "M" || token === "L" || token === "Q" || token === "Z") {
      flush();
      letter = token;
    } else {
      numbers.push(Math.round(Number(token) * 10));
    }
  }
  flush();
  return result;
}

/** Numbers joined with the fewest separators: none before a minus, none before a dot after a dot. */
function joinNumbers(values: ReadonlyArray<number>): string {
  let out = "";
  let previous = "";
  for (const value of values) {
    const text = svgNumber(value / 10, 1);
    const glued =
      previous !== "" && (text.startsWith("-") || (text.startsWith(".") && previous.includes(".")));
    out += previous === "" || glued ? text : ` ${text}`;
    previous = text;
  }
  return out;
}

/**
 * `d` minified: each command absolute or relative, whichever is shorter, a repeated command's
 * letter left out, and numbers joined with the fewest separators. The geometry is unchanged.
 */
export function minifyPath(d: string): string {
  let out = "";
  let last = "";
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  for (const [letter, ...values] of commands(d)) {
    if (letter === "Z") {
      out += "z";
      last = "z";
      x = startX;
      y = startY;
      continue;
    }
    const relative = values.map((value, index) => value - (index % 2 === 0 ? x : y));
    const absoluteText = joinNumbers(values);
    const relativeText = joinNumbers(relative);
    const useRelative = relativeText.length < absoluteText.length;
    const form = useRelative ? letter.toLowerCase() : letter;
    const text = useRelative ? relativeText : absoluteText;
    // A repeated L or Q needs no letter; an M's implicit followers are line-tos, so it keeps its own.
    const repeated = form === last && form.toUpperCase() !== "M";
    const separator = repeated && !text.startsWith("-") ? " " : "";
    out += repeated ? `${separator}${text}` : `${form}${text}`;
    last = form;
    x = values[values.length - 2] ?? x;
    y = values[values.length - 1] ?? y;
    if (letter === "M") {
      startX = x;
      startY = y;
    }
  }
  return out;
}

/** The box round the points written in `d`, in twips; undefined for empty data. */
function pathBox(d: string): Box | undefined {
  let box: [number, number, number, number] | undefined;
  for (const [, ...values] of commands(d)) {
    for (let index = 0; index + 1 < values.length; index += 2) {
      const px = (values[index] ?? 0) / 10;
      const py = (values[index + 1] ?? 0) / 10;
      box =
        box === undefined
          ? [px, py, px, py]
          : [
              Math.min(box[0], px),
              Math.min(box[1], py),
              Math.max(box[2], px),
              Math.max(box[3], py),
            ];
    }
  }
  return box;
}

/** A fill or stroke that draws nothing: an invisible paint or empty path data. */
const drawsNothing = (layer: PinPaintLayer): boolean =>
  layer.paint.alpha === 0 || pathBox(layer.d) === undefined;

/** The layers left after the ones that draw nothing. */
function visible<A extends PinLayer | PinFilteredLayer>(layers: ReadonlyArray<A>): Array<A> {
  return layers.filter(
    (layer) => !((layer._tag === "Fill" || layer._tag === "Stroke") && drawsNothing(layer)),
  );
}

/**
 * The simplification pass on the model: layers that draw nothing (an invisible paint, empty path
 * data, an image clipped to nothing, a clip or filter left without layers) are dropped. Runs of one
 * paint share one group when they are written, coordinates are rounded and path data minified
 * (`svgBody`). Paths are not joined: Chromium anti-aliases a path of several contours by another
 * method than a path of one, which moves edge pixels (docs/data-sources.md, Art files).
 */
export function simplifyLayers(layers: ReadonlyArray<PinLayer>): ReadonlyArray<PinLayer> {
  return visible(layers).flatMap((layer): ReadonlyArray<PinLayer> => {
    switch (layer._tag) {
      case "Clip": {
        const [first, ...rest] = visible(layer.layers);
        return first === undefined ? [] : [{ ...layer, layers: [first, ...rest] }];
      }
      case "Filter": {
        const [first, ...rest] = visible(layer.layers);
        return first === undefined ? [] : [{ ...layer, layers: [first, ...rest] }];
      }
      case "Image":
        return pathBox(layer.clip) === undefined ? [] : [layer];
      default:
        return [layer];
    }
  });
}

/** The bitmap with a one-pixel border repeating its edge: Flash extends a clipped bitmap fill's edge. */
export function padded(bitmap: SvgBitmap): SvgBitmap {
  const { rgba, width, height } = bitmap;
  const out = new Uint8Array((width + 2) * (height + 2) * 4);
  for (let row = 0; row < height + 2; row++) {
    const from = Math.min(Math.max(row - 1, 0), height - 1);
    for (let column = 0; column < width + 2; column++) {
      const fromColumn = Math.min(Math.max(column - 1, 0), width - 1);
      const source = (from * width + fromColumn) * 4;
      out.set(rgba.subarray(source, source + 4), (row * (width + 2) + column) * 4);
    }
  }
  return { rgba: out, width: width + 2, height: height + 2 };
}

/** The `href` of a bitmap an SVG document embeds; an SVG used as an image loads nothing else. */
export type ImageHref = (bitmap: SvgBitmap) => string;

/** Where a document's device pixels lie: its view box's top left is device pixel (0, 0). */
export interface DeviceGrid {
  readonly x: number;
  readonly y: number;
  /** Device pixels per twip. */
  readonly perTwip: number;
}

type Matrix = readonly [number, number, number, number, number, number];

/** The device pixels round the clip of an Image layer, as whole-pixel bounds; undefined when empty. */
function deviceBounds(clip: string, grid: DeviceGrid): Box | undefined {
  const box = pathBox(clip);
  if (box === undefined) return undefined;
  const x0 = Math.floor((box[0] - grid.x) * grid.perTwip) - 1;
  const y0 = Math.floor((box[1] - grid.y) * grid.perTwip) - 1;
  const x1 = Math.ceil((box[2] - grid.x) * grid.perTwip) + 1;
  const y1 = Math.ceil((box[3] - grid.y) * grid.perTwip) + 1;
  return x1 > x0 && y1 > y0 ? [x0, y0, x1, y1] : undefined;
}

type Point = readonly [number, number];

/** The part of `polygon` on the side of the line x = `at` (or y, with `axis` 1) that `keep` names. */
function clipHalf(
  polygon: ReadonlyArray<Point>,
  axis: 0 | 1,
  at: number,
  keep: (value: number) => boolean,
): Array<Point> {
  const out: Array<Point> = [];
  polygon.forEach((point, index) => {
    const next = polygon[(index + 1) % polygon.length] ?? point;
    const inside = keep(point[axis]);
    if (inside) out.push(point);
    if (inside !== keep(next[axis])) {
      const t = (at - point[axis]) / (next[axis] - point[axis]);
      out.push([point[0] + t * (next[0] - point[0]), point[1] + t * (next[1] - point[1])]);
    }
  });
  return out;
}

/** The area of a simple polygon, by the shoelace formula. */
const polygonArea = (polygon: ReadonlyArray<Point>): number =>
  Math.abs(
    polygon.reduce((sum, [x0, y0], index) => {
      const [x1, y1] = polygon[(index + 1) % polygon.length] ?? [x0, y0];
      return sum + x0 * y1 - x1 * y0;
    }, 0),
  ) / 2;

/**
 * How much of each device pixel the simple polygon `points` (twips) covers, from 0 to 1: the area
 * of their intersection. Chromium's canvas anti-aliases a `clip` and a drawn image's quad by area
 * (measured: the mask of a clip matches it to the pixel).
 */
function areaCoverage(
  points: ReadonlyArray<Point>,
  grid: DeviceGrid,
): (column: number, row: number) => number {
  const device = points.map(([x, y]): Point => [
    (x - grid.x) * grid.perTwip,
    (y - grid.y) * grid.perTwip,
  ]);
  return (column, row) => {
    let piece = clipHalf(device, 0, column, (value) => value >= column);
    piece = clipHalf(piece, 0, column + 1, (value) => value <= column + 1);
    piece = clipHalf(piece, 1, row, (value) => value >= row);
    piece = clipHalf(piece, 1, row + 1, (value) => value <= row + 1);
    return piece.length < 3 ? 0 : polygonArea(piece);
  };
}

/**
 * The bitmap through `matrix` (its pixels to twips) as the canvas that drew the symbols before
 * drew it (docs/ui.md section 4.3): the bitmap with a one-pixel border repeating its edge (Flash
 * extends a clipped bitmap fill's edge), sampled at the centre of each device pixel of `bounds`
 * bilinearly, or at the nearest pixel when not `smooth`, without mipmaps, in premultiplied colour,
 * as Scaleform samples its one-mip textures; the padded quad's edge anti-aliased by area. With
 * `clip`, a polygon in twips, the clip is applied too, its coverage multiplying the quad's as the
 * canvas's clip mask did (measured against that canvas: trackerPinObjective within 8 levels in
 * every pixel, QuestObjective's map picture with at most 0.3% of pixels further; either coverage
 * alone puts a pin's edge outside its fidelity thresholds).
 */
export function deviceSampled(
  bitmap: SvgBitmap,
  matrix: Matrix,
  smooth: boolean,
  grid: DeviceGrid,
  bounds: Box,
  clip?: ReadonlyArray<readonly [number, number]>,
): SvgBitmap {
  const [a, b, c, d, e, f] = matrix;
  const determinant = a * d - b * c;
  const { rgba, width, height } = bitmap;
  const outWidth = bounds[2] - bounds[0];
  const outHeight = bounds[3] - bounds[1];
  const out = new Uint8Array(outWidth * outHeight * 4);
  const premultipliedAt = (column: number, row: number, channel: number): number => {
    if (column < -1 || row < -1 || column > width || row > height) return 0;
    const index =
      (Math.min(Math.max(row, 0), height - 1) * width + Math.min(Math.max(column, 0), width - 1)) *
      4;
    const alpha = (rgba[index + 3] ?? 0) / 255;
    return channel === 3 ? alpha : ((rgba[index + channel] ?? 0) / 255) * alpha;
  };
  /** The device point (x, y) in the bitmap's pixels. */
  const toBitmap = (x: number, y: number): readonly [number, number] => {
    const tx = x / grid.perTwip + grid.x - e;
    const ty = y / grid.perTwip + grid.y - f;
    return [(d * tx - c * ty) / determinant, (-b * tx + a * ty) / determinant];
  };
  // The padded quad, its corners a bitmap pixel outside the bitmap's, in twips.
  const paddedQuad = (
    [
      [-1, -1],
      [width + 1, -1],
      [width + 1, height + 1],
      [-1, height + 1],
    ] as const
  ).map(([u, v]): Point => [a * u + c * v + e, b * u + d * v + f]);
  const quadCoverage = areaCoverage(paddedQuad, grid);
  const inClip = clip === undefined ? undefined : areaCoverage(clip, grid);
  for (let row = 0; row < outHeight; row++) {
    for (let column = 0; column < outWidth; column++) {
      const x = bounds[0] + column;
      const y = bounds[1] + row;
      const coverage = quadCoverage(x, y) * (inClip === undefined ? 1 : inClip(x, y));
      const [u, v] = toBitmap(x + 0.5, y + 0.5);
      if (coverage === 0) continue;
      const sample = (channel: number): number => {
        if (!smooth) return premultipliedAt(Math.floor(u), Math.floor(v), channel);
        const x0 = Math.floor(u - 0.5);
        const y0 = Math.floor(v - 0.5);
        const fx = u - 0.5 - x0;
        const fy = v - 0.5 - y0;
        return (
          premultipliedAt(x0, y0, channel) * (1 - fx) * (1 - fy) +
          premultipliedAt(x0 + 1, y0, channel) * fx * (1 - fy) +
          premultipliedAt(x0, y0 + 1, channel) * (1 - fx) * fy +
          premultipliedAt(x0 + 1, y0 + 1, channel) * fx * fy
        );
      };
      const alpha = sample(3);
      const index = (row * outWidth + column) * 4;
      for (let channel = 0; channel < 3; channel++) {
        out[index + channel] =
          alpha === 0 ? 0 : Math.round(Math.min(1, sample(channel) / alpha) * 255);
      }
      out[index + 3] = Math.round(alpha * coverage * 255);
    }
  }
  return { rgba: out, width: outWidth, height: outHeight };
}

/** The bitmap's quad, its four corners through `matrix`, in twips. */
const quadOf = (layer: {
  readonly matrix: Matrix;
  readonly width: number;
  readonly height: number;
}) =>
  (
    [
      [0, 0],
      [layer.width, 0],
      [layer.width, layer.height],
      [0, layer.height],
    ] as const
  ).map(([u, v]): readonly [number, number] => {
    const [a, b, c, d, e, f] = layer.matrix;
    return [a * u + c * v + e, b * u + d * v + f];
  });

/** The points of the M and L commands of `d`, in twips. */
const clipPoints = (d: string): ReadonlyArray<readonly [number, number]> =>
  commands(d).flatMap(([letter, ...values]) =>
    letter === "M" || letter === "L"
      ? [[(values[0] ?? 0) / 10, (values[1] ?? 0) / 10] as const]
      : [],
  );

/**
 * How far, in twips, a clip's corner may lie from the bitmap's for `pureBitmap`: path data has one
 * decimal, and a matrix of five decimals moves the far corner of a 128 px bitmap by up to 0.2.
 */
const QUAD_TOLERANCE = 0.5;

/**
 * The one Image layer of `layers` when they draw nothing else and its clip is the bitmap's own quad:
 * the element really is a bitmap, and is written as one (docs/data-sources.md, Art files).
 */
export function pureBitmap(
  layers: ReadonlyArray<PinLayer>,
): Extract<PinLayer, { readonly _tag: "Image" }> | undefined {
  const [layer, ...rest] = simplifyLayers(layers);
  if (layer?._tag !== "Image" || rest.length > 0) return undefined;
  const points = clipPoints(layer.clip);
  const corners = quadOf(layer);
  const near = (p: readonly [number, number], q: readonly [number, number]): boolean =>
    Math.abs(p[0] - q[0]) <= QUAD_TOLERANCE && Math.abs(p[1] - q[1]) <= QUAD_TOLERANCE;
  const onlyLines = commands(layer.clip).every(([letter]) => letter !== "Q");
  return onlyLines &&
    points.every((point) => corners.some((corner) => near(point, corner))) &&
    corners.every((corner) => points.some((point) => near(point, corner)))
    ? layer
    : undefined;
}

/**
 * `layer`, the one bitmap of an element (`pureBitmap`), as the pixels of `view` at its ratio:
 * sampled on the device pixels and clipped as `deviceSampled` clips.
 */
export function rasterPicture(
  layer: Extract<PinLayer, { readonly _tag: "Image" }>,
  view: SvgView,
  bitmaps: ReadonlyMap<string, SvgBitmap>,
): SvgBitmap {
  const bitmap = bitmaps.get(layer.bitmap);
  if (bitmap === undefined) throw new Error(`no pixels for the bitmap ${layer.bitmap}`);
  const grid = { x: view.box[0], y: view.box[1], perTwip: devicePerTwip(view) };
  const bounds = [0, 0, view.width * view.ratio, view.height * view.ratio] as const;
  return deviceSampled(bitmap, layer.matrix, layer.smooth, grid, bounds, clipPoints(layer.clip));
}

/** The smaller factor by which `matrix`, then `perTwip`, scales a bitmap's pixels into device pixels. */
const deviceScale = (matrix: Matrix, perTwip: number): number => {
  const [a, b, c, d] = matrix;
  return Math.min(Math.hypot(a, b), Math.hypot(c, d)) * perTwip;
};

/** Device pixels per twip of `view`. */
const devicePerTwip = (view: SvgView): number => (view.width / view.box[2]) * view.ratio;

// CSS px a native bitmap's quad may lie from its view's edges: the view is the quad's whole px.
const NATIVE_TOLERANCE = 1;

// The bitmap at its own pixels, mirrored as drawn, where the view enlarges it and its unrotated quad
// fills the view; the browser scales it bilinearly, so a nearest-neighbour bitmap is left out.
export function nativeBitmap(
  layer: Extract<PinLayer, { readonly _tag: "Image" }>,
  view: SvgView,
  bitmaps: ReadonlyMap<string, SvgBitmap>,
): SvgBitmap | undefined {
  const bitmap = bitmaps.get(layer.bitmap);
  if (bitmap === undefined) throw new Error(`no pixels for the bitmap ${layer.bitmap}`);
  const [a, b, c, d] = layer.matrix;
  const perTwip = devicePerTwip(view);
  if (
    !layer.smooth ||
    Math.abs(b) > 1e-9 ||
    Math.abs(c) > 1e-9 ||
    deviceScale(layer.matrix, perTwip) <= 1 + 1e-9
  ) {
    return undefined;
  }
  const perCss = view.width / view.box[2];
  const xs = quadOf(layer).map(([x]) => (x - view.box[0]) * perCss);
  const ys = quadOf(layer).map(([, y]) => (y - view.box[1]) * perCss);
  const fills =
    Math.abs(Math.min(...xs)) <= NATIVE_TOLERANCE &&
    Math.abs(Math.min(...ys)) <= NATIVE_TOLERANCE &&
    Math.abs(Math.max(...xs) - view.width) <= NATIVE_TOLERANCE &&
    Math.abs(Math.max(...ys) - view.height) <= NATIVE_TOLERANCE;
  if (!fills) return undefined;
  const { width, height, rgba } = bitmap;
  const out = new Uint8Array(rgba.length);
  for (let y = 0; y < height; y += 1) {
    const fromY = d < 0 ? height - 1 - y : y;
    for (let x = 0; x < width; x += 1) {
      const fromX = a < 0 ? width - 1 - x : x;
      out.set(
        rgba.subarray((fromY * width + fromX) * 4, (fromY * width + fromX) * 4 + 4),
        (y * width + x) * 4,
      );
    }
  }
  return { rgba: out, width, height };
}

/** The Gaussian σ of Flash's blur in stage pixels: `passes` boxes of width `blur` (docs/ui.md section 4.5). */
const sigma = (blur: number, passes: number): number =>
  Math.sqrt((passes * Math.max(blur * blur - 1, 0)) / 12);

/**
 * Each filter in turn on the previous result: a glow, or a drop shadow moved by its distance at its
 * angle, its blurred alpha times its strength and alpha (at most 1) in its colour, under its source
 * or, knocked out, instead of it. `perStage` is user units per stage pixel: a filter is measured in
 * stage pixels, which the pin's scale does not change (section 4.5).
 */
function filterElement(id: string, filters: ReadonlyArray<PinFilter>, perStage: number): string {
  const steps = filters.map((filter, index) => {
    const source = index === 0 ? "SourceGraphic" : `f${index - 1}`;
    const deviation = [filter.blurX, filter.blurY]
      .map((blur) => svgNumber(sigma(blur, filter.passes) * perStage))
      .join(" ");
    const distance = filter.type === "dropShadow" ? filter.distance * perStage : 0;
    const dx = svgNumber(distance * Math.cos(filter.angle));
    const dy = svgNumber(distance * Math.sin(filter.angle));
    return [
      `<feGaussianBlur in="${source}" stdDeviation="${deviation}"/>`,
      dx === "0" && dy === "0" ? "" : `<feOffset dx="${dx}" dy="${dy}"/>`,
      `<feComponentTransfer result="b${index}"><feFuncA type="linear" slope="${svgNumber(filter.strength * filter.alpha, 5)}"/></feComponentTransfer>`,
      `<feFlood flood-color="${colour(filter.colour)}"/>`,
      `<feComposite in2="b${index}" operator="in"/>`,
      filter.knockout
        ? `<feComposite in2="${source}" operator="out" result="f${index}"/>`
        : `<feMerge result="f${index}"><feMergeNode/><feMergeNode in="${source}"/></feMerge>`,
    ].join("");
  });
  return `<filter id="${id}" x="-50%" y="-50%" width="200%" height="200%" color-interpolation-filters="sRGB">${steps.join("")}</filter>`;
}

/**
 * `values` (`width` × `height`, row-major) through one box of `size` pixels along `axis`, a
 * fractional size covering its end pixels in part: one pass of Flash's blur (docs/ui.md section 4.5).
 */
function boxPass(
  values: Float64Array,
  width: number,
  height: number,
  size: number,
  axis: 0 | 1,
): Float64Array {
  const out = new Float64Array(values.length);
  const length = axis === 0 ? width : height;
  const lines = axis === 0 ? height : width;
  const at = (line: number, index: number): number =>
    axis === 0 ? line * width + index : index * width + line;
  const prefix = new Float64Array(length + 1);
  const half = size / 2;
  // The integral of the line, as pixels of constant value, from its start to `x`.
  const integral = (x: number): number => {
    const clamped = Math.min(Math.max(x, 0), length);
    const whole = Math.floor(clamped);
    const rest = clamped - whole;
    return (
      (prefix[whole] ?? 0) +
      (whole < length ? rest * ((prefix[whole + 1] ?? 0) - (prefix[whole] ?? 0)) : 0)
    );
  };
  for (let line = 0; line < lines; line++) {
    for (let index = 0; index < length; index++) {
      prefix[index + 1] = (prefix[index] ?? 0) + (values[at(line, index)] ?? 0);
    }
    for (let index = 0; index < length; index++) {
      const centre = index + 0.5;
      out[at(line, index)] = (integral(centre + half) - integral(centre - half)) / size;
    }
  }
  return out;
}

/**
 * A one-pass filter on bitmaps, drawn as its pixels: Flash's one pass is one box blur, which no SVG
 * filter draws at any scale, so its shadow is baked on the device pixels (docs/ui.md section 4.5).
 * Undefined where the filter is not one one-pass filter over Image layers on a known grid.
 */
function bakedFilter(
  layer: Extract<PinLayer, { readonly _tag: "Filter" }>,
  perStage: number,
  bitmaps: ReadonlyMap<string, SvgBitmap>,
  grid: DeviceGrid | undefined,
): { readonly shadow: SvgBitmap; readonly x: number; readonly y: number } | undefined {
  const [filter, ...others] = layer.filters;
  if (grid === undefined || filter === undefined || others.length > 0 || filter.passes !== 1) {
    return undefined;
  }
  const images = layer.layers.filter((each) => each._tag === "Image");
  if (images.length !== layer.layers.length) return undefined;
  const perDevice = perStage * grid.perTwip;
  const reach = [filter.blurX, filter.blurY].map((blur) => Math.ceil((blur * perDevice) / 2) + 1);
  const boxes = images.flatMap((image) => {
    const bounds = deviceBounds(image.clip, grid);
    return bounds === undefined ? [] : [{ image, bounds }];
  });
  if (boxes.length === 0) return undefined;
  const x0 = Math.min(...boxes.map(({ bounds }) => bounds[0])) - (reach[0] ?? 0);
  const y0 = Math.min(...boxes.map(({ bounds }) => bounds[1])) - (reach[1] ?? 0);
  const x1 = Math.max(...boxes.map(({ bounds }) => bounds[2])) + (reach[0] ?? 0);
  const y1 = Math.max(...boxes.map(({ bounds }) => bounds[3])) + (reach[1] ?? 0);
  const width = x1 - x0;
  const height = y1 - y0;
  const alpha = new Float64Array(width * height);
  for (const { image, bounds } of boxes) {
    const bitmap = bitmaps.get(image.bitmap);
    if (bitmap === undefined) throw new Error(`no pixels for the bitmap ${image.bitmap}`);
    const sampled = deviceSampled(
      bitmap,
      image.matrix,
      image.smooth,
      grid,
      bounds,
      clipPoints(image.clip),
    );
    for (let row = 0; row < sampled.height; row++) {
      for (let column = 0; column < sampled.width; column++) {
        const index = (bounds[1] - y0 + row) * width + bounds[0] - x0 + column;
        const over = (sampled.rgba[(row * sampled.width + column) * 4 + 3] ?? 0) / 255;
        alpha[index] = over + (alpha[index] ?? 0) * (1 - over);
      }
    }
  }
  const blurred = boxPass(
    boxPass(alpha, width, height, Math.max(filter.blurX * perDevice, 1), 0),
    width,
    height,
    Math.max(filter.blurY * perDevice, 1),
    1,
  );
  const [red, green, blue] = [1, 3, 5].map((start) =>
    Number.parseInt(filter.colour.slice(start, start + 2), 16),
  );
  const rgba = new Uint8Array(width * height * 4);
  for (let index = 0; index < blurred.length; index++) {
    rgba[index * 4] = red ?? 0;
    rgba[index * 4 + 1] = green ?? 0;
    rgba[index * 4 + 2] = blue ?? 0;
    rgba[index * 4 + 3] = Math.round(
      Math.min(1, (blurred[index] ?? 0) * filter.strength * filter.alpha) * 255,
    );
  }
  const distance = filter.type === "dropShadow" ? filter.distance * perStage : 0;
  return {
    shadow: { rgba, width, height },
    x: grid.x + x0 / grid.perTwip + distance * Math.cos(filter.angle),
    y: grid.y + y0 / grid.perTwip + distance * Math.sin(filter.angle),
  };
}

const opacity = (attribute: string, paint: PinPaint): string =>
  paint.alpha === undefined ? "" : ` ${attribute}-opacity="${svgNumber(paint.alpha, 4)}"`;

/** SVG's default miter limit is 4; the canvas that drew the pins before used 10, and so does this. */
const MITER_LIMIT = 10;

/**
 * The definitions and the drawing of `layers`, in twips. A stroke is at least `hairline` twips
 * wide; `perStage` is user units per stage pixel for the filters; `bitmaps` holds each Image
 * layer's pixels by its key.
 */
export function svgBody(
  layers: ReadonlyArray<PinLayer>,
  options: {
    readonly hairline: number;
    readonly perStage: number;
    readonly bitmaps: ReadonlyMap<string, SvgBitmap>;
    /** The device pixels, when the document is drawn at a known size on whole device pixels. */
    readonly grid?: DeviceGrid;
    readonly href: ImageHref;
  },
): { readonly defs: string; readonly body: string } {
  const defs: Array<string> = [];
  const nextId = (): string => defs.length.toString(36);
  const clipped = (clips: ReadonlyArray<string>, content: string): string =>
    clips.reduceRight((inner, d) => {
      const id = nextId();
      defs.push(`<clipPath id="${id}"><path d="${minifyPath(d)}"/></clipPath>`);
      return `<g clip-path="url(#${id})">${inner}</g>`;
    }, content);
  /** A fill's or stroke's paint as the attributes of its path or of the group of its run. */
  const paintOf = (layer: PinPaintLayer): string => {
    if (layer._tag === "Fill") {
      return ` fill="${colour(layer.paint.colour)}"${opacity("fill", layer.paint)}`;
    }
    const width = svgNumber(Math.max(layer.width, options.hairline));
    const cap = layer.cap === "butt" ? "" : ` stroke-linecap="${layer.cap}"`;
    const join = layer.join === "miter" ? "" : ` stroke-linejoin="${layer.join}"`;
    const miter =
      layer.join === "miter"
        ? ` stroke-miterlimit="${svgNumber(layer.miterLimit ?? MITER_LIMIT)}"`
        : "";
    return ` fill="none" stroke="${colour(layer.paint.colour)}"${opacity("stroke", layer.paint)} stroke-width="${width}"${cap}${join}${miter}`;
  };
  /** The layers in order, each run of fills or strokes of one paint in one group that carries it. */
  const drawAll = (layers: ReadonlyArray<PinLayer | PinFilteredLayer>): string => {
    let out = "";
    let run: { paint: string; paths: Array<string> } | undefined;
    const close = (): void => {
      if (run === undefined) return;
      const [only] = run.paths;
      out +=
        run.paths.length === 1 && only !== undefined
          ? `<path d="${only}"${run.paint}/>`
          : `<g${run.paint}>${run.paths.map((d) => `<path d="${d}"/>`).join("")}</g>`;
      run = undefined;
    };
    for (const layer of layers) {
      if (layer._tag === "Fill" || layer._tag === "Stroke") {
        const paint = paintOf(layer);
        if (run?.paint !== paint) close();
        run ??= { paint, paths: [] };
        run.paths.push(minifyPath(layer.d));
        continue;
      }
      close();
      out += draw(layer);
    }
    close();
    return out;
  };
  const draw = (layer: Exclude<PinLayer | PinFilteredLayer, PinPaintLayer>): string => {
    switch (layer._tag) {
      case "Image": {
        const bitmap = options.bitmaps.get(layer.bitmap);
        if (bitmap === undefined) throw new Error(`no pixels for the bitmap ${layer.bitmap}`);
        const { grid } = options;
        const bounds = grid === undefined ? undefined : deviceBounds(layer.clip, grid);
        if (
          grid !== undefined &&
          bounds !== undefined &&
          deviceScale(layer.matrix, grid.perTwip) < 1
        ) {
          // Drawn smaller than its pixels, a bitmap in an SVG image is mipmapped by Chromium, so it
          // is sampled here on the device pixels instead and drawn one to one (section 4.3).
          const sampled = deviceSampled(bitmap, layer.matrix, layer.smooth, grid, bounds);
          const n = (value: number): string => svgNumber(value, 5);
          return clipped(
            [layer.clip],
            `<image href="${options.href(sampled)}" x="${n(grid.x + bounds[0] / grid.perTwip)}" y="${n(grid.y + bounds[1] / grid.perTwip)}" width="${n(sampled.width / grid.perTwip)}" height="${n(sampled.height / grid.perTwip)}" preserveAspectRatio="none"/>`,
          );
        }
        const matrix = layer.matrix.map((value) => svgNumber(value, 5)).join(" ");
        const rendering = layer.smooth ? "" : ' image-rendering="pixelated"';
        // The clip is in the shape's twips, outside the image's own matrix; the padded copy's
        // border lies one pixel outside the bitmap.
        return clipped(
          [layer.clip],
          `<image href="${options.href(padded(bitmap))}" x="-1" y="-1" width="${layer.width + 2}" height="${layer.height + 2}" transform="matrix(${matrix})"${rendering}/>`,
        );
      }
      case "Clip":
        return clipped(layer.clips, drawAll(layer.layers));
      case "Filter": {
        const baked = bakedFilter(layer, options.perStage, options.bitmaps, options.grid);
        if (baked !== undefined && options.grid !== undefined) {
          const n = (value: number): string => svgNumber(value, 5);
          const { shadow } = baked;
          const image = `<image href="${options.href(shadow)}" x="${n(baked.x)}" y="${n(baked.y)}" width="${n(shadow.width / options.grid.perTwip)}" height="${n(shadow.height / options.grid.perTwip)}" preserveAspectRatio="none"/>`;
          return layer.filters[0]?.knockout === true ? image : `${image}${drawAll(layer.layers)}`;
        }
        const id = nextId();
        defs.push(filterElement(id, layer.filters, options.perStage));
        return `<g filter="url(#${id})">${drawAll(layer.layers)}</g>`;
      }
    }
  };
  const body = drawAll(layers);
  return { defs: defs.join(""), body };
}

const ROOT = 'xmlns="http://www.w3.org/2000/svg" fill-rule="evenodd" clip-rule="evenodd"';

/** The document of `layers` drawn in `view`, simplified (`simplifyLayers`) and minified. */
export function svgDocument(
  layers: ReadonlyArray<PinLayer>,
  view: SvgView,
  bitmaps: ReadonlyMap<string, SvgBitmap>,
  href: ImageHref,
): string {
  const cssPerTwip = view.width / view.box[2];
  const { defs, body } = svgBody(simplifyLayers(layers), {
    hairline: 1 / (cssPerTwip * view.ratio),
    perStage: 1 / cssPerTwip,
    bitmaps,
    grid: { x: view.box[0], y: view.box[1], perTwip: cssPerTwip * view.ratio },
    href,
  });
  const box = view.box.map((value) => svgNumber(value)).join(" ");
  return `<svg ${ROOT} width="${view.width}" height="${view.height}" viewBox="${box}">${defs === "" ? "" : `<defs>${defs}</defs>`}${body}</svg>`;
}

/** The view of an element at `scale` CSS px per stage px: the whole CSS px round its view box. */
export function wholeView(
  viewBox: readonly [number, number, number, number],
  scale: number,
  ratio: number,
): SvgView {
  const [x, y, width, height] = viewBox;
  const perTwip = scale / TWIPS_PER_PIXEL;
  const wholeWidth = Math.ceil(width * perTwip - 1e-9);
  const wholeHeight = Math.ceil(height * perTwip - 1e-9);
  return {
    box: [x, y, wholeWidth / perTwip, wholeHeight / perTwip],
    width: wholeWidth,
    height: wholeHeight,
    ratio,
  };
}

// A frame's size in CSS px: its view box rounded to whole px.
export const frameSize = (
  viewBox: readonly [number, number, number, number],
): { readonly width: number; readonly height: number } => ({
  width: Math.round(viewBox[2] / TWIPS_PER_PIXEL),
  height: Math.round(viewBox[3] / TWIPS_PER_PIXEL),
});

/**
 * A frame's document nine-sliced to its size rounded to whole pixels, with its own slice: Chromium
 * resamples a border image of a fractional size, which moves and thins its lines, and CSS
 * border-image's nine-slice with the same slice continues this one exactly. Each cell shows the
 * drawing through a nested `svg` that clips it on whole pixels.
 */
export function frameDocument(
  frame: {
    readonly layers: ReadonlyArray<PinLayer>;
    readonly viewBox: readonly [number, number, number, number];
    readonly slice: number;
  },
  ratio: number,
  bitmaps: ReadonlyMap<string, SvgBitmap>,
  href: ImageHref,
): { readonly svg: string; readonly width: number; readonly height: number } {
  const { defs, body } = svgBody(simplifyLayers(frame.layers), {
    hairline: TWIPS_PER_PIXEL / ratio,
    perStage: TWIPS_PER_PIXEL,
    bitmaps,
    href,
  });
  const [x, y, width, height] = frame.viewBox;
  const { slice } = frame;
  const stage = (twips: number): number => twips / TWIPS_PER_PIXEL;
  const { width: wholeWidth, height: wholeHeight } = frameSize(frame.viewBox);
  const cells = (start: number, size: number, whole: number) => [
    { from: start, at: 0, length: slice, scale: 1 },
    {
      from: start + slice,
      at: slice,
      length: whole - 2 * slice,
      scale: (whole - 2 * slice) / (size - 2 * slice),
    },
    { from: start + size - slice, at: whole - slice, length: slice, scale: 1 },
  ];
  const n = (value: number): string => svgNumber(value, 5);
  const uses = cells(stage(x), stage(width), wholeWidth).flatMap((across) =>
    cells(stage(y), stage(height), wholeHeight).map(
      (down) =>
        `<svg x="${n(across.at)}" y="${n(down.at)}" width="${n(across.length)}" height="${n(down.length)}"><use href="#f" transform="matrix(${n(across.scale)} 0 0 ${n(down.scale)} ${n(-across.from * across.scale)} ${n(-down.from * down.scale)})"/></svg>`,
    ),
  );
  const svg = `<svg ${ROOT} viewBox="0 0 ${wholeWidth} ${wholeHeight}" width="${wholeWidth}" height="${wholeHeight}"><defs>${defs}<g id="f" transform="scale(${n(1 / TWIPS_PER_PIXEL)})">${body}</g></defs>${uses.join("")}</svg>`;
  return { svg, width: wholeWidth, height: wholeHeight };
}

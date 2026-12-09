// The game's pin symbols drawn into canvases (docs/ui.md section 7): the layer model of the
// symbols file, in twips of the game's stage, drawn with Path2D at a placed scale and pixel ratio.
import type {
  PinFilter,
  PinFilteredLayer,
  PinLayer,
  PinPaint,
  PinSymbol,
  UiSymbol,
} from "../data/schema.ts";
import { paintColour, type MapTokens } from "./tokens.ts";

/** The pin sprite's placement in MapPinIco (86,686 / 65,536) times `UNSELECTED_PIN_SCALE` 1.5, section 7.1. */
export const MAP_SCALE = (1.5 * 86686) / 65536;
/** The filter list renderer's placement of the pin sprite, section 7.1. */
export const LEGEND_SCALE = 117964 / 65536;
/** CSS px round each sprite for the selection glow (Task 8's `pinGlow`), section 7.1. */
const GLOW_ROOM = 8;

/** Twips per stage pixel. */
export const TWIPS_PER_PIXEL = 20;

/** Each PNG an Image layer names, decoded, by href. */
export type PinImages = ReadonlyMap<string, CanvasImageSource>;

export interface PinArt {
  readonly symbols: ReadonlyMap<string, PinSymbol>;
  readonly images: PinImages;
  /** Task 8's `pinGlow`, drawn under the selected pin; undefined when the interface elements are missing. */
  readonly glow: UiSymbol | undefined;
}

export interface Sprite {
  readonly canvas: HTMLCanvasElement;
  /** The symbol's origin inside the canvas, in whole canvas pixels. */
  readonly anchor: readonly [number, number];
}

/** The canvas's 2d context; a canvas always has one unless another kind was asked for first. */
export const context2d = (
  canvas: HTMLCanvasElement,
  options?: CanvasRenderingContext2DSettings,
): CanvasRenderingContext2D => {
  const context = canvas.getContext("2d", options);
  if (context === null) throw new Error("a canvas without a 2d context");
  return context;
};

/** A new canvas of `width` × `height` pixels. */
export const canvasOf = (width: number, height: number): HTMLCanvasElement => {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
};

/**
 * The CSS px a canvas of `devicePixels` takes at `ratio`, rounded up to a whole number: Chromium
 * shows a canvas of a fractional CSS size resampled, so a picture is padded to the next whole CSS px.
 */
export const cssPixels = (devicePixels: number, ratio: number): number =>
  Math.ceil(devicePixels / ratio);

/** Device pixels per twip under the context's current transform. */
const devicePerTwip = (context: CanvasRenderingContext2D): number => {
  const { a, b } = context.getTransform();
  return Math.hypot(a, b);
};

const padded = new WeakMap<CanvasImageSource, HTMLCanvasElement>();

/**
 * The bitmap with a one-pixel border that repeats its edge pixels: Flash extends a clipped
 * bitmap fill's edge, so only the clip makes the edge.
 */
function paddedCopy(image: CanvasImageSource, width: number, height: number): HTMLCanvasElement {
  const known = padded.get(image);
  if (known !== undefined) return known;
  const canvas = canvasOf(width + 2, height + 2);
  const context = context2d(canvas);
  context.imageSmoothingEnabled = false;
  const copy = (sx: number, sy: number, sw: number, sh: number, dx: number, dy: number): void =>
    context.drawImage(image, sx, sy, sw, sh, dx, dy, sw, sh);
  copy(0, 0, width, height, 1, 1);
  copy(0, 0, width, 1, 1, 0);
  copy(0, height - 1, width, 1, 1, height + 1);
  copy(0, 0, 1, height, 0, 1);
  copy(width - 1, 0, 1, height, width + 1, 1);
  copy(0, 0, 1, 1, 0, 0);
  copy(width - 1, 0, 1, 1, width + 1, 0);
  copy(0, height - 1, 1, 1, 0, height + 1);
  copy(width - 1, height - 1, 1, 1, width + 1, height + 1);
  padded.set(image, canvas);
  return canvas;
}

/** Runs `draw` with the paint's colour, under the paint's alpha. */
function withPaint(
  context: CanvasRenderingContext2D,
  paint: PinPaint,
  tokens: MapTokens | undefined,
  draw: (colour: string) => void,
): void {
  context.save();
  if (paint.alpha !== undefined) context.globalAlpha *= paint.alpha;
  draw(paintColour(paint.colour, tokens));
  context.restore();
}

function drawLayer(
  context: CanvasRenderingContext2D,
  layer: PinLayer | PinFilteredLayer,
  devicePerStage: number,
  images: PinImages,
  tokens: MapTokens | undefined,
): void {
  switch (layer._tag) {
    case "Fill":
      withPaint(context, layer.paint, tokens, (colour) => {
        context.fillStyle = colour;
        context.fill(new Path2D(layer.d), "evenodd");
      });
      return;
    case "Stroke":
      withPaint(context, layer.paint, tokens, (colour) => {
        context.strokeStyle = colour;
        // Flash draws no line thinner than one device pixel (section 7.1).
        context.lineWidth = Math.max(layer.width, 1 / devicePerTwip(context));
        context.lineCap = layer.cap;
        context.lineJoin = layer.join;
        context.miterLimit = layer.miterLimit ?? 10;
        context.stroke(new Path2D(layer.d));
      });
      return;
    case "Image": {
      const image = images.get(layer.href);
      if (image === undefined) return;
      context.save();
      context.clip(new Path2D(layer.clip), "evenodd");
      context.transform(...layer.matrix);
      context.imageSmoothingEnabled = layer.smooth;
      // The game's texture has one mip level, sampled bilinearly without mipmaps: Chromium's "low".
      context.imageSmoothingQuality = "low";
      context.drawImage(paddedCopy(image, layer.width, layer.height), -1, -1);
      context.restore();
      return;
    }
    case "Clip":
      context.save();
      for (const d of layer.clips) context.clip(new Path2D(d), "evenodd");
      for (const inner of layer.layers) drawLayer(context, inner, devicePerStage, images, tokens);
      context.restore();
      return;
    case "Filter":
      drawFiltered(context, layer.filters, layer.layers, devicePerStage, images, tokens);
      return;
  }
}

/**
 * Draws `layers` in order; the caller's transform maps twips to device pixels. `devicePerStage` is
 * the device pixels of one stage pixel, the unit of a filter's blur and distance. Without `tokens`,
 * every colour is the file's.
 */
export function drawPinSymbol(
  context: CanvasRenderingContext2D,
  layers: ReadonlyArray<PinLayer>,
  devicePerStage: number,
  images: PinImages,
  tokens: MapTokens | undefined,
): void {
  for (const layer of layers) drawLayer(context, layer, devicePerStage, images, tokens);
}

/**
 * Flash's drop shadow and glow over `layers`, in turn, each on the previous result. The blur is
 * the app's own box blur of the alpha channel, never the context's `filter`: Chromium's canvas
 * `blur()` leaves an image unchanged for σ up to 0.6 and draws σ 0.8 and σ 1 alike (sections 4.5
 * and 7.5).
 */
function drawFiltered(
  context: CanvasRenderingContext2D,
  filters: ReadonlyArray<PinFilter>,
  layers: ReadonlyArray<PinFilteredLayer>,
  devicePerStage: number,
  images: PinImages,
  tokens: MapTokens | undefined,
): void {
  const { width, height } = context.canvas;
  let current = canvasOf(width, height);
  const source = context2d(current);
  source.setTransform(context.getTransform());
  for (const layer of layers) drawLayer(source, layer, devicePerStage, images, tokens);
  for (const filter of filters) {
    const next = canvasOf(width, height);
    const target = context2d(next, { willReadFrequently: true });
    const along = filter.type === "dropShadow" ? filter.distance * devicePerStage : 0;
    target.drawImage(current, Math.cos(filter.angle) * along, Math.sin(filter.angle) * along);
    const pixels = target.getImageData(0, 0, width, height);
    const alpha = new Float32Array(width * height);
    for (let index = 0; index < alpha.length; index++) {
      alpha[index] = (pixels.data[index * 4 + 3] ?? 0) / 255;
    }
    const blurred = boxBlurAlpha(
      alpha,
      width,
      height,
      filter.blurX * devicePerStage,
      filter.blurY * devicePerStage,
      filter.passes,
    );
    const gain = filter.strength * filter.alpha;
    for (let index = 0; index < blurred.length; index++) {
      pixels.data[index * 4] = 0;
      pixels.data[index * 4 + 1] = 0;
      pixels.data[index * 4 + 2] = 0;
      pixels.data[index * 4 + 3] = Math.round(Math.min(1, (blurred[index] ?? 0) * gain) * 255);
    }
    target.putImageData(pixels, 0, 0);
    // The blurred alpha, filled with the filter's colour.
    target.globalCompositeOperation = "source-in";
    target.fillStyle = paintColour(filter.colour, tokens);
    target.fillRect(0, 0, width, height);
    target.globalCompositeOperation = "source-over";
    if (!filter.knockout) target.drawImage(current, 0, 0);
    current = next;
  }
  context.save();
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.drawImage(current, 0, 0);
  context.restore();
}

/** One centred box of `size` pixels along each row (`horizontal`) or column, into a new array. */
function boxPass(
  alpha: Float32Array,
  width: number,
  height: number,
  size: number,
  horizontal: boolean,
): Float32Array {
  if (size <= 1) return alpha;
  const half = size / 2;
  const reach = Math.ceil(half - 0.5);
  // Each pixel's weight is its overlap with the box, so a fractional width weights the end pixels.
  const weights = Array.from(
    { length: 2 * reach + 1 },
    (_, index) =>
      Math.max(0, Math.min(index - reach + 0.5, half) - Math.max(index - reach - 0.5, -half)) /
      size,
  );
  const length = horizontal ? width : height;
  const lines = horizontal ? height : width;
  const step = horizontal ? 1 : width;
  const result = new Float32Array(alpha.length);
  for (let line = 0; line < lines; line++) {
    const start = horizontal ? line * width : line;
    for (let position = 0; position < length; position++) {
      let sum = 0;
      const from = Math.max(0, position - reach);
      const to = Math.min(length - 1, position + reach);
      for (let other = from; other <= to; other++) {
        sum += (alpha[start + other * step] ?? 0) * (weights[other - position + reach] ?? 0);
      }
      result[start + position * step] = sum;
    }
  }
  return result;
}

/**
 * Flash's blur: `passes` times a horizontal then a vertical box of `boxX` and `boxY` device
 * pixels, centred, each end pixel weighted by its overlap. A width of 1 or less leaves the
 * channel as it is; when nothing is blurred, `alpha` itself comes back.
 */
export function boxBlurAlpha(
  alpha: Float32Array,
  width: number,
  height: number,
  boxX: number,
  boxY: number,
  passes: number,
): Float32Array {
  let result = alpha;
  for (let pass = 0; pass < passes; pass++) {
    result = boxPass(boxPass(result, width, height, boxX, true), width, height, boxY, false);
  }
  return result;
}

/** The canvas pixels round a sprite for the selection glow at `pixelRatio`. */
export const glowRoom = (pixelRatio: number): number => Math.ceil(GLOW_ROOM * pixelRatio);

/**
 * `symbol` drawn into a canvas of its view box times `scale × pixelRatio`, with the glow room on
 * each side and its anchor on a whole pixel. A selected symbol is drawn over `art.glow`, centred
 * on the anchor at the pin's scale, and its canvas grows on each side until the whole glow fits
 * (section 7.1). Filters are in stage pixels, which only the pixel ratio scales (section 4.5).
 */
export function symbolSprite(
  symbol: PinSymbol,
  art: PinArt,
  tokens: MapTokens,
  pixelRatio: number,
  scale: number,
  selected: boolean,
): Sprite {
  const devicePerStage = scale * pixelRatio;
  const room = glowRoom(pixelRatio);
  const perTwip = devicePerStage / TWIPS_PER_PIXEL;
  // Divided last, so that a whole number of device pixels stays whole.
  const toDevice = (twips: number): number => Math.ceil((twips * devicePerStage) / TWIPS_PER_PIXEL);
  const [x, y, width, height] = symbol.viewBox;
  const glow = selected ? art.glow : undefined;
  // The glow is centred on the anchor: it reaches half its view box on each side.
  const [glowX, glowY] =
    glow === undefined ? [0, 0] : [toDevice(glow.viewBox[2] / 2), toDevice(glow.viewBox[3] / 2)];
  // Whole device pixels from the anchor to each edge of the canvas.
  const left = Math.max(room + toDevice(-x), glowX);
  const top = Math.max(room + toDevice(-y), glowY);
  const right = Math.max(toDevice(x + width) + room, glowX);
  const bottom = Math.max(toDevice(y + height) + room, glowY);
  const anchor = [left, top] as const;
  const canvas = canvasOf(left + right, top + bottom);
  drawSymbol(context2d(canvas), symbol, art, tokens, pixelRatio, perTwip, glow, anchor);
  return { canvas, anchor };
}

/**
 * `symbol` drawn into a canvas of `size` device pixels with its origin at `origin`, which may lie
 * between pixels, over `art.glow` centred on the origin when `selected`. The components page
 * places a pin where JPEXS's export of the pin sprite has its origin, so the fidelity check
 * compares JPEXS's render unresampled (docs/ui.md section 11.6); the map uses `symbolSprite`.
 */
export function symbolAt(
  symbol: PinSymbol,
  art: PinArt,
  tokens: MapTokens,
  pixelRatio: number,
  scale: number,
  selected: boolean,
  origin: readonly [number, number],
  size: readonly [number, number],
): HTMLCanvasElement {
  const canvas = canvasOf(size[0], size[1]);
  drawSymbolAt(context2d(canvas), symbol, art, tokens, pixelRatio, scale, selected, origin);
  return canvas;
}

/** `symbolAt`'s drawing, into a context the caller has sized and cleared. */
export function drawSymbolAt(
  context: CanvasRenderingContext2D,
  symbol: PinSymbol,
  art: PinArt,
  tokens: MapTokens,
  pixelRatio: number,
  scale: number,
  selected: boolean,
  origin: readonly [number, number],
): void {
  const perTwip = (scale * pixelRatio) / TWIPS_PER_PIXEL;
  drawSymbol(
    context,
    symbol,
    art,
    tokens,
    pixelRatio,
    perTwip,
    selected ? art.glow : undefined,
    origin,
  );
}

/** The glow, if any, centred on `origin`, then the symbol with its origin at `origin`. */
function drawSymbol(
  context: CanvasRenderingContext2D,
  symbol: PinSymbol,
  art: PinArt,
  tokens: MapTokens,
  pixelRatio: number,
  perTwip: number,
  glow: UiSymbol | undefined,
  origin: readonly [number, number],
): void {
  if (glow !== undefined) {
    const [gx, gy, gw, gh] = glow.viewBox;
    context.setTransform(perTwip, 0, 0, perTwip, origin[0], origin[1]);
    context.translate(-(gx + gw / 2), -(gy + gh / 2));
    drawPinSymbol(context, glow.layers, pixelRatio, art.images, tokens);
  }
  context.setTransform(perTwip, 0, 0, perTwip, origin[0], origin[1]);
  drawPinSymbol(context, symbol.layers, pixelRatio, art.images, tokens);
}

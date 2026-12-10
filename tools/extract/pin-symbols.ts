import { Array as Arr, Order, Schema } from "effect";
import { type PinArt, PinSymbolId, PinSymbolsFile, type SourceRef } from "../../src/data/schema.ts";
import { LEGEND_SCALE, MAP_SCALE } from "../../src/map/pin-symbols.ts";
import { contentHash, writeHashed } from "../hash.ts";
import { utf8Text } from "./bytes.ts";
import { PinFilteredLayer, PinLayer, type PinPaintLayer, PinSymbol } from "./model.ts";
import { parseResource } from "./cr2w.ts";
import { MissingResource } from "./errors.ts";
import type { Game } from "./game.ts";
import { stableJson } from "./json.ts";
import { ArtWriter } from "./art.ts";
import { ICON_TWIPS, collectibleSymbols } from "./collectible-symbols.ts";
import { COLLECTIBLE_TYPES } from "./collectibles.ts";
import { GWENT_PLAYER } from "./gwent.ts";
import type { ExtractContext } from "./run.ts";
import type { SvgBitmap } from "./svg.ts";
import {
  EXTERNAL_IMAGE_HIGH,
  IDENTITY,
  type SwfCharacter,
  type SwfColourTransform,
  type SwfExternalImage,
  type SwfFilter,
  type SwfFrame,
  type SwfMatrix,
  type SwfMovie,
  type SwfPlacement,
  type SwfRect,
  type SwfRgba,
  type SwfTexture,
  readSwfResource,
  swfChunk,
  swfMovieOf,
  swfTexturesOf,
} from "./swf.ts";
import {
  type SwfShape,
  applyMatrix,
  fillContours,
  formatTwips,
  lineRuns,
  mirrors,
  pathData,
  placedPathData,
  rounded,
} from "./swf-shapes.ts";

export const PIN_MOVIE = "gameplay/gui_new/swf/worldmap/panel_worldmap.redswf";
/** The dialogue movie, whose `ActionIcon` marks each kind of dialogue choice. */
export const HUD_DIALOG_MOVIE = "gameplay/gui_new/swf/hud/hud_dialog.redswf";
/**
 * Pin types the world map sprite has no frame for, drawn from another movie's sprite frame with
 * the meaning: the Gwent player as the icon of the dialogue choice that starts a game. What the
 * sprite's `blank` frame also places (the choice's backdrop, there in every frame) is left out.
 */
export const FOREIGN_SYMBOLS: ReadonlyArray<{
  readonly pinType: string;
  readonly movie: string;
  readonly spriteClass: string;
  readonly frame: string;
  readonly blank: string;
}> = [
  {
    pinType: GWENT_PLAYER,
    movie: HUD_DIALOG_MOVIE,
    spriteClass: "ActionIcon",
    frame: "CardGame",
    blank: "NoIcon",
  },
];
export const PIN_SPRITE_CLASS = "panel_worldmap_fla.PinIcon_122";
export const FONTS_XML = "gameplay/gui_new/fonts.xml";
export const FONT_LANGUAGE = "EN";

/**
 * In the order they are checked: a label that is not a `PinSymbolId` before the
 * frame is resolved, the reasons found while resolving it, and a frame whose
 * viewBox rounds to no width or height.
 */
export const SKIP_REASONS = [
  "label not a symbol id",
  "bitmap fill",
  "gradient fill",
  "line with a fill",
  "translucent paint",
  "text field",
  "filter",
  "other character",
  "empty viewBox",
] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];

export interface SkippedFrame {
  readonly label: string;
  readonly frame: number;
  readonly reason: SkipReason;
}

/** The pixels of the bitmaps Image layers name, by their key (`bitmapKey`). */
export type PinBitmaps = ReadonlyMap<string, SvgBitmap>;

/** A bitmap's key: the `contentHash` of its width and height (32-bit, big-endian) and its pixels. */
export function bitmapKey(bitmap: SvgBitmap): string {
  const bytes = new Uint8Array(8 + bitmap.rgba.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, bitmap.width);
  view.setUint32(4, bitmap.height);
  bytes.set(bitmap.rgba, 8);
  return contentHash(bytes);
}

export interface PinSources {
  readonly textures: ReadonlyMap<string, SwfTexture>;
  /** The font movie of FONT_LANGUAGE and its class names, from fonts.xml; undefined when either is missing. */
  readonly fonts?: {
    readonly movie: SwfMovie;
    readonly classes: ReadonlyMap<
      string,
      { readonly name: string; readonly bold: boolean; readonly italic: boolean }
    >;
  };
}

export interface PinSymbolSet {
  readonly symbols: ReadonlyArray<PinSymbol>;
  readonly skipped: ReadonlyArray<SkippedFrame>;
  readonly bitmaps: PinBitmaps;
}

type Layer = typeof PinLayer.Encoded;
type PaintLayer = typeof PinPaintLayer.Encoded;
type FilteredLayer = typeof PinFilteredLayer.Encoded;
type ImageLayer = Extract<Layer, { readonly _tag: "Image" }>;

/** Layers in drawing order and the union of their bounds in twips, `undefined` when nothing is drawn. */
interface Drawn {
  readonly layers: ReadonlyArray<Layer>;
  readonly bounds: SwfRect | undefined;
}

const NOTHING: Drawn = { layers: [], bounds: undefined };
const NO_TINT: SwfColourTransform = { multiply: [1, 1, 1, 1], add: [0, 0, 0, 0] };
/** Glyph units per em in DefineFont3. */
const GLYPH_EM = 20480;
/** The gutter of a Flash text field: 2 px. */
const TEXT_GUTTER = 40;
export const TWIPS_PER_PIXEL = 20;
const POINT = /(-?\d+(?:\.\d)?) (-?\d+(?:\.\d)?)/g;

/** A pin frame: every placement, no translucent paint, text drawn from the font, nested sprites at frame 0. */
const PIN_WALK: FrameWalkOptions = { allowAlpha: false, dropText: false };

const channels = (value: (channel: 0 | 1 | 2 | 3) => number): SwfRgba => [
  value(0),
  value(1),
  value(2),
  value(3),
];

/** `child` then `parent`, as one matrix. */
const multiply = (parent: SwfMatrix, child: SwfMatrix): SwfMatrix => ({
  a: parent.a * child.a + parent.c * child.b,
  b: parent.b * child.a + parent.d * child.b,
  c: parent.a * child.c + parent.c * child.d,
  d: parent.b * child.c + parent.d * child.d,
  tx: parent.a * child.tx + parent.c * child.ty + parent.tx,
  ty: parent.b * child.tx + parent.d * child.ty + parent.ty,
});

/** `child` then `parent`, as one colour transform. */
const compose = (parent: SwfColourTransform, child: SwfColourTransform | undefined) =>
  child === undefined
    ? parent
    : {
        multiply: channels((at) => child.multiply[at] * parent.multiply[at]),
        add: channels((at) => child.add[at] * parent.multiply[at] + parent.add[at]),
      };

/** Channel `at` of value `value` through `tint`, rounded and clamped to 0 to 255. */
const tintChannel = (tint: SwfColourTransform, at: 0 | 1 | 2 | 3, value: number): number =>
  Math.max(0, Math.min(255, Math.round(value * tint.multiply[at] + tint.add[at])));

/** Each channel through `tint`. */
const tinted = (tint: SwfColourTransform, rgba: SwfRgba): SwfRgba =>
  channels((at) => tintChannel(tint, at, rgba[at]));

/** `#rrggbb` of `rgba`. */
export const hex = (rgba: SwfRgba): string =>
  `#${rgba
    .slice(0, 3)
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("")}`;

const union = (a: SwfRect | undefined, b: SwfRect | undefined): SwfRect | undefined =>
  a === undefined || b === undefined
    ? (a ?? b)
    : {
        xMin: Math.min(a.xMin, b.xMin),
        yMin: Math.min(a.yMin, b.yMin),
        xMax: Math.max(a.xMax, b.xMax),
        yMax: Math.max(a.yMax, b.yMax),
      };

const intersect = (a: SwfRect | undefined, b: SwfRect | undefined): SwfRect | undefined =>
  a === undefined || b === undefined
    ? (a ?? b)
    : {
        xMin: Math.max(a.xMin, b.xMin),
        yMin: Math.max(a.yMin, b.yMin),
        xMax: Math.min(a.xMax, b.xMax),
        yMax: Math.min(a.yMax, b.yMax),
      };

/** The box around the four corners of `rect` through `matrix`. */
function transformRect(matrix: SwfMatrix, rect: SwfRect): SwfRect {
  const corners = [
    applyMatrix(matrix, rect.xMin, rect.yMin),
    applyMatrix(matrix, rect.xMax, rect.yMin),
    applyMatrix(matrix, rect.xMin, rect.yMax),
    applyMatrix(matrix, rect.xMax, rect.yMax),
  ];
  const xs = corners.map(([x]) => x);
  const ys = corners.map(([, y]) => y);
  return {
    xMin: Math.min(...xs),
    yMin: Math.min(...ys),
    xMax: Math.max(...xs),
    yMax: Math.max(...ys),
  };
}

/** The box around the points written in path data `d`. */
function pathBounds(d: string): SwfRect | undefined {
  let bounds: SwfRect | undefined;
  for (const [, x = "0", y = "0"] of d.matchAll(POINT)) {
    const point = { xMin: Number(x), yMin: Number(y), xMax: Number(x), yMax: Number(y) };
    bounds = union(bounds, point);
  }
  return bounds;
}

/**
 * One axis of a sprite with a scaling grid placed at `scale` (DefineScalingGrid, the nine-slice
 * rule): from the drawn `min` to the grid's start and from the grid's end to `max` keep their
 * size, and the grid absorbs the rest of the scale. Coordinates are the sprite's twips; the result
 * is placed at `min · scale + offset`, as a plain scale would place the drawn edge.
 */
export function sliceAxis(
  min: number,
  max: number,
  gridMin: number,
  gridMax: number,
  scale: number,
  offset: number,
): (value: number) => number {
  const start = Math.min(Math.max(gridMin, min), max);
  const end = Math.min(Math.max(gridMax, start), max);
  const total = (max - min) * scale;
  const middle = end > start ? Math.max(0, total - (start - min) - (max - end)) / (end - start) : 0;
  const origin = min * scale + offset;
  return (value) =>
    value <= start
      ? origin + (value - min)
      : value >= end
        ? origin + total - (max - value)
        : origin + (start - min) + (value - start) * middle;
}

/** A nine-slice placement: each axis, and the scale of the grid's middle cell for a bitmap's matrix. */
interface Warp {
  readonly x: (value: number) => number;
  readonly y: (value: number) => number;
  readonly middle: readonly [number, number];
}

const warpPath = (d: string, warp: Warp): string =>
  d.replaceAll(
    POINT,
    (_, x: string, y: string) =>
      `${formatTwips(warp.x(Number(x)))} ${formatTwips(warp.y(Number(y)))}`,
  );

const warpPaint = (layer: PaintLayer, warp: Warp): PaintLayer => ({
  ...layer,
  d: warpPath(layer.d, warp),
});

/** A bitmap moves with its origin and takes the middle cell's scale, as the prototype's model draws it. */
function warpImage(layer: ImageLayer, warp: Warp): ImageLayer {
  const [a, b, c, d, tx, ty] = layer.matrix;
  const [kx, ky] = warp.middle;
  return {
    ...layer,
    matrix: [
      rounded(a * kx, 5),
      rounded(b * ky, 5),
      rounded(c * kx, 5),
      rounded(d * ky, 5),
      rounded(warp.x(tx), 1),
      rounded(warp.y(ty), 1),
    ],
    clip: warpPath(layer.clip, warp),
  };
}

function warpLayer(layer: Layer, warp: Warp): Layer {
  switch (layer._tag) {
    case "Fill":
    case "Stroke":
      return warpPaint(layer, warp);
    case "Image":
      return warpImage(layer, warp);
    case "Clip":
      return {
        ...layer,
        clips: Arr.map(layer.clips, (clip) => warpPath(clip, warp)),
        layers: Arr.map(layer.layers, (inner) => warpPaint(inner, warp)),
      };
    case "Filter":
      return {
        ...layer,
        layers: Arr.map(layer.layers, (inner) =>
          inner._tag === "Image" ? warpImage(inner, warp) : warpPaint(inner, warp),
        ),
      };
  }
}

/** True for a placement that scales without rotating or mirroring, and not by 1 on both axes. */
const plainScale = (matrix: SwfMatrix): boolean =>
  matrix.b === 0 &&
  matrix.c === 0 &&
  matrix.a > 0 &&
  matrix.d > 0 &&
  (Math.abs(matrix.a - 1) > 1e-9 || Math.abs(matrix.d - 1) > 1e-9);

/** `layers` and the union of their bounds, or nothing when there are no layers. */
const drawn = (layers: ReadonlyArray<Layer>, bounds: SwfRect | undefined): Drawn =>
  layers.length === 0 ? NOTHING : { layers, bounds };

/** How `walkFrame` draws a display list. */
export interface FrameWalkOptions {
  /** Keeps a placement and everything under it when it returns true for its path from the walk's start; all when absent. */
  readonly keep?: (path: ReadonlyArray<string>) => boolean;
  /** A paint below alpha 255 becomes a paint with `alpha` instead of skipping the frame. */
  readonly allowAlpha: boolean;
  /** A text field is left out instead of being drawn from the font or skipping the frame. */
  readonly dropText: boolean;
  /** Leaves out a fill or line whose colour, after the colour transform, it returns false for. */
  readonly paint?: (rgba: SwfRgba, kind: "fill" | "line") => boolean;
  /** The frame a placed sprite at `path` is drawn at; frame 0 when absent or undefined. */
  readonly spriteFrame?: (
    frames: ReadonlyArray<SwfFrame>,
    path: ReadonlyArray<string>,
  ) => SwfFrame | undefined;
}

/** A path segment: the placement's instance name, or `#<depth>` when it has none. */
const segment = (placement: SwfPlacement): string => placement.name ?? `#${placement.depth}`;

/** The box of a layer's own path data, a stroke grown by half its width. */
function layerBounds(layer: Layer): SwfRect | undefined {
  switch (layer._tag) {
    case "Fill":
      return pathBounds(layer.d);
    case "Stroke": {
      const bounds = pathBounds(layer.d);
      const half = layer.width / 2;
      return bounds === undefined
        ? undefined
        : {
            xMin: bounds.xMin - half,
            yMin: bounds.yMin - half,
            xMax: bounds.xMax + half,
            yMax: bounds.yMax + half,
          };
    }
    case "Image": {
      // What is drawn: the bitmap inside its clip, not the clip's area outside the bitmap.
      const [a, b, c, d, tx, ty] = layer.matrix;
      const drawnBitmap = transformRect(
        { a, b, c, d, tx, ty },
        { xMin: 0, yMin: 0, xMax: layer.width, yMax: layer.height },
      );
      return intersect(pathBounds(layer.clip), drawnBitmap);
    }
    default:
      return undefined;
  }
}

/** The box around the points the layers draw, a stroke not grown by its width. */
function pointBounds(layers: ReadonlyArray<Layer>): SwfRect | undefined {
  let bounds: SwfRect | undefined;
  for (const layer of layers) {
    switch (layer._tag) {
      case "Fill":
      case "Stroke":
        bounds = union(bounds, pathBounds(layer.d));
        break;
      case "Clip":
      case "Filter":
        bounds = union(bounds, pointBounds(layer.layers));
        break;
      default:
        bounds = union(bounds, layerBounds(layer));
    }
  }
  return bounds;
}

/** The resolution of one frame: the reasons found on the way, and the bitmaps its Image layers name. */
class FrameResolver {
  readonly reasons = new Set<SkipReason>();
  readonly bitmaps = new Map<string, SvgBitmap>();
  readonly #movie: SwfMovie;
  readonly #sources: PinSources;
  readonly #options: FrameWalkOptions;

  constructor(movie: SwfMovie, sources: PinSources, options: FrameWalkOptions) {
    this.#movie = movie;
    this.#sources = sources;
    this.#options = options;
  }

  /** The paint of `rgba` through `tint`; `undefined` when the paint option leaves it out. */
  paint(
    rgba: SwfRgba,
    tint: SwfColourTransform,
    kind: "fill" | "line",
  ): PaintLayer["paint"] | undefined {
    const colour = tinted(tint, rgba);
    if (this.#options.paint?.(colour, kind) === false) {
      return undefined;
    }
    const translucent = colour[3] < 255;
    if (translucent && !this.#options.allowAlpha) {
      this.reasons.add("translucent paint");
    }
    return {
      colour: hex(colour),
      ...(translucent && this.#options.allowAlpha ? { alpha: rounded(colour[3] / 255, 4) } : {}),
    };
  }

  /** The frame `sprite` is drawn at when it is placed at `path`. */
  frameOf(
    sprite: Extract<SwfCharacter, { readonly kind: "sprite" }>,
    path: ReadonlyArray<string>,
  ): SwfFrame | undefined {
    return this.#options.spriteFrame?.(sprite.frames, path) ?? sprite.frames[0];
  }

  /**
   * The display list in depth order with `matrix` and `tint` applied after
   * each placement's own. A placement with a clip depth masks the depths above
   * it up to that depth; the masked layers become Clip layers. `path` is the
   * path of the display list's owner, and `kept` whether the owner is kept.
   */
  walk(
    display: ReadonlyArray<SwfPlacement>,
    matrix: SwfMatrix,
    tint: SwfColourTransform,
    path: ReadonlyArray<string> = [],
    kept = this.#options.keep === undefined,
  ): Drawn {
    interface Group {
      readonly until: number;
      readonly clip: string | undefined;
      readonly maskBounds: SwfRect | undefined;
      readonly layers: Array<Layer>;
      bounds: SwfRect | undefined;
    }
    const root: Group = {
      until: Infinity,
      clip: undefined,
      maskBounds: undefined,
      layers: [],
      bounds: undefined,
    };
    const stack: Array<Group> = [root];
    const top = (): Group => stack.at(-1) ?? root;
    const close = (): void => {
      const group = stack.pop();
      if (group === undefined || group.clip === undefined || group.layers.length === 0) return;
      const parent = top();
      parent.layers.push(...this.clipped(group.clip, group.layers));
      parent.bounds = union(parent.bounds, intersect(group.bounds, group.maskBounds));
    };
    for (const placement of display) {
      while (stack.length > 1 && placement.depth > top().until) close();
      const placed = multiply(matrix, placement.matrix);
      const placedTint = compose(tint, placement.colourTransform);
      if (placement.clipDepth !== undefined) {
        if ((placement.filters?.length ?? 0) > 0) this.reasons.add("filter");
        const mask = this.mask(placement.characterId, placed);
        stack.push({
          until: placement.clipDepth,
          clip: mask.d,
          maskBounds: mask.bounds,
          layers: [],
          bounds: undefined,
        });
        continue;
      }
      const placementPath = [...path, segment(placement)];
      const placementKept = kept || this.#options.keep?.(placementPath) === true;
      const content = this.character(
        placement.characterId,
        placed,
        placedTint,
        placementPath,
        placementKept,
      );
      // A filter on what draws nothing draws nothing, whatever the filter is.
      const result =
        placement.filters === undefined ||
        placement.filters.length === 0 ||
        content.layers.length === 0
          ? content
          : this.filtered(placement.filters, content);
      const group = top();
      group.layers.push(...result.layers);
      group.bounds = union(group.bounds, result.bounds);
    }
    while (stack.length > 1) close();
    return drawn(root.layers, root.bounds);
  }

  /**
   * `layers` inside the clip path `clip`: each run of paint layers becomes one
   * Clip, and a Clip inside becomes one Clip with both paths.
   */
  clipped(clip: string, layers: ReadonlyArray<Layer>): ReadonlyArray<Layer> {
    const out: Array<Layer> = [];
    let run: Array<PaintLayer> = [];
    const flush = (): void => {
      if (Arr.isReadonlyArrayNonEmpty(run)) out.push({ _tag: "Clip", clips: [clip], layers: run });
      run = [];
    };
    for (const layer of layers) {
      switch (layer._tag) {
        case "Fill":
        case "Stroke":
          run.push(layer);
          break;
        case "Clip":
          flush();
          out.push({ _tag: "Clip", clips: [clip, ...layer.clips], layers: layer.layers });
          break;
        case "Image":
          this.reasons.add("bitmap fill");
          break;
        case "Filter":
          this.reasons.add("filter");
          break;
      }
    }
    flush();
    return out;
  }

  /** The fills of a mask character as one path, and its edge bounds. */
  mask(
    id: number,
    matrix: SwfMatrix,
  ): { readonly d: string; readonly bounds: SwfRect | undefined } {
    const character = this.#movie.characters.get(id);
    if (character?.kind === "sprite") {
      let d = "";
      let bounds: SwfRect | undefined;
      for (const placement of character.frames[0]?.display ?? []) {
        const inner = this.mask(placement.characterId, multiply(matrix, placement.matrix));
        d += inner.d;
        bounds = union(bounds, inner.bounds);
      }
      return { d, bounds };
    }
    if (character?.kind !== "shape") {
      this.reasons.add("other character");
      return { d: "", bounds: undefined };
    }
    const { shape } = character;
    const d = shape.styleSets
      .flatMap((set, setIndex) =>
        set.fills.map((_, fill) => pathData(fillContours(shape, setIndex, fill + 1), matrix, true)),
      )
      .join("");
    if (d === "") this.reasons.add("other character");
    return { d, bounds: transformRect(matrix, character.edgeBounds) };
  }

  /**
   * What placing `id` at `path` draws: a shape, a sprite at the frame
   * `frameOf` picks, or a text field. A shape or text field that is not
   * `kept` draws nothing; a sprite that is not is searched for kept placements.
   */
  character(
    id: number,
    matrix: SwfMatrix,
    tint: SwfColourTransform,
    path: ReadonlyArray<string>,
    kept: boolean,
  ): Drawn {
    const character = this.#movie.characters.get(id);
    if (character?.kind === "sprite") {
      const display = this.frameOf(character, path)?.display ?? [];
      const grid = this.#movie.scalingGrids.get(id);
      return grid !== undefined && plainScale(matrix)
        ? this.nineSlice(display, grid, matrix, tint, path, kept)
        : this.walk(display, matrix, tint, path, kept);
    }
    if (!kept) {
      return NOTHING;
    }
    const external = character === undefined ? this.#movie.externalImages.get(id) : undefined;
    if (external !== undefined) {
      return this.placedImage(external, matrix, tint);
    }
    switch (character?.kind) {
      case "shape":
        return this.shape(character, matrix, tint);
      case "text":
        return this.#options.dropText ? NOTHING : this.text(character, matrix, tint);
      default:
        this.reasons.add("other character");
        return NOTHING;
    }
  }

  /**
   * An external image placed by its ID as a character, as the world view's backdrop is: the whole
   * texture through `tint`, one pixel 20 twips, clipped to its rectangle and smoothed.
   */
  placedImage(image: SwfExternalImage, matrix: SwfMatrix, tint: SwfColourTransform): Drawn {
    const texture = this.#sources.textures.get(image.fileName);
    if (texture === undefined || texture.width !== image.width || texture.height !== image.height) {
      this.reasons.add("bitmap fill");
      return NOTHING;
    }
    const corners = [
      [0, 0],
      [image.width, 0],
      [image.width, image.height],
      [0, image.height],
    ].map(([x = 0, y = 0]) => applyMatrix(matrix, x * TWIPS_PER_PIXEL, y * TWIPS_PER_PIXEL));
    const clip = `${corners.map(([x, y], at) => `${at === 0 ? "M" : "L"}${formatTwips(x)} ${formatTwips(y)}`).join("")}Z`;
    const layer = this.crop(
      texture,
      { x1: 0, y1: 0, x2: image.width, y2: image.height },
      multiply(matrix, { a: TWIPS_PER_PIXEL, b: 0, c: 0, d: TWIPS_PER_PIXEL, tx: 0, ty: 0 }),
      tint,
      clip,
      true,
    );
    return drawn([layer], layerBounds(layer));
  }

  /**
   * A sprite with a scaling grid under a scale: drawn unscaled, then each point mapped by
   * `sliceAxis` on both axes, so the corners keep their size and the grid absorbs the scale, as
   * Flash draws it. The cells are measured from the points the whole sprite draws, whatever
   * `keep` and `paint` leave out, as the prototype's model (lib/model.mjs `slice`), whose renders
   * are the references of section 11. Line widths stay unscaled.
   */
  nineSlice(
    display: ReadonlyArray<SwfPlacement>,
    grid: SwfRect,
    matrix: SwfMatrix,
    tint: SwfColourTransform,
    path: ReadonlyArray<string>,
    kept: boolean,
  ): Drawn {
    const local = this.walk(display, IDENTITY, tint, path, kept);
    const { bounds } = local;
    if (bounds === undefined) return local;
    const points = pointBounds(
      kept && this.#options.paint === undefined
        ? local.layers
        : this.drawnByAll(display, tint, path),
    );
    if (points === undefined) return local;
    const x = sliceAxis(points.xMin, points.xMax, grid.xMin, grid.xMax, matrix.a, matrix.tx);
    const y = sliceAxis(points.yMin, points.yMax, grid.yMin, grid.yMax, matrix.d, matrix.ty);
    const cell = (
      axis: (value: number) => number,
      from: number,
      to: number,
      scale: number,
    ): number => (to > from ? (axis(to) - axis(from)) / (to - from) : scale);
    const warp: Warp = {
      x,
      y,
      middle: [cell(x, grid.xMin, grid.xMax, matrix.a), cell(y, grid.yMin, grid.yMax, matrix.d)],
    };
    return {
      layers: local.layers.map((layer) => warpLayer(layer, warp)),
      bounds: {
        xMin: x(bounds.xMin),
        yMin: y(bounds.yMin),
        xMax: x(bounds.xMax),
        yMax: y(bounds.yMax),
      },
    };
  }

  /** Every layer of `display`, whatever `keep` and `paint` leave out. */
  drawnByAll(
    display: ReadonlyArray<SwfPlacement>,
    tint: SwfColourTransform,
    path: ReadonlyArray<string>,
  ): ReadonlyArray<Layer> {
    const { allowAlpha, dropText, spriteFrame } = this.#options;
    const everything = new FrameResolver(this.#movie, this.#sources, {
      allowAlpha,
      dropText,
      ...(spriteFrame === undefined ? {} : { spriteFrame }),
    });
    return everything.walk(display, IDENTITY, tint, path, true).layers;
  }

  /**
   * Per style set, one layer per fill style with a contour, then one per line
   * style with a run. The bounds are the shape's own, except where the paint
   * option left a layer out: then they are those of the layers drawn.
   */
  shape(
    character: Extract<SwfCharacter, { readonly kind: "shape" }>,
    matrix: SwfMatrix,
    tint: SwfColourTransform,
  ): Drawn {
    const { shape } = character;
    const layers: Array<Layer> = [];
    let bounds: SwfRect | undefined;
    let leftOut = false;
    const shapeBounds = transformRect(matrix, character.bounds);
    const scale = Math.sqrt(Math.abs(matrix.a * matrix.d - matrix.b * matrix.c));
    for (const [setIndex, set] of shape.styleSets.entries()) {
      for (const [index, style] of set.fills.entries()) {
        const contours = fillContours(shape, setIndex, index + 1);
        if (contours.length === 0) continue;
        if (style.kind === "gradient") {
          this.reasons.add("gradient fill");
          continue;
        }
        if (style.kind === "bitmap") {
          const image = this.image(style, pathData(contours, matrix, true), matrix, tint);
          if (image !== undefined) {
            layers.push(image);
            bounds = union(bounds, layerBounds(image));
          }
          continue;
        }
        const paint = this.paint(style.rgba, tint, "fill");
        if (paint === undefined) {
          leftOut = true;
          continue;
        }
        layers.push({ _tag: "Fill", d: pathData(contours, matrix, true), paint });
        bounds = union(bounds, shapeBounds);
      }
      for (const [index, style] of set.lines.entries()) {
        const runs = lineRuns(shape, setIndex, index + 1);
        if (runs.length === 0) continue;
        if (style.hasFill) {
          this.reasons.add("line with a fill");
          continue;
        }
        const paint = this.paint(style.rgba, tint, "line");
        if (paint === undefined) {
          leftOut = true;
          continue;
        }
        layers.push({
          _tag: "Stroke",
          d: pathData(runs, matrix, false),
          paint,
          width: Math.max(1, Math.round(style.noScale ? style.width : style.width * scale)),
          cap: style.cap,
          join: style.join,
          ...(style.miterLimit === undefined ? {} : { miterLimit: style.miterLimit }),
        });
        bounds = union(bounds, shapeBounds);
      }
    }
    if (leftOut) {
      bounds = layers.map(layerBounds).reduce(union, undefined);
    }
    return drawn(layers, bounds);
  }

  /**
   * A clipped bitmap fill of a sub-image as an Image: the crop of the texture
   * through `tint`, encoded as a PNG; `undefined`, with the reason, otherwise.
   */
  image(
    style: { readonly type: number; readonly bitmapId: number; readonly matrix: SwfMatrix },
    clip: string,
    matrix: SwfMatrix,
    tint: SwfColourTransform,
  ): ImageLayer | undefined {
    const bitmap = this.#movie.characters.get(style.bitmapId);
    const external =
      bitmap?.kind === "subImage"
        ? this.#movie.externalImages.get(EXTERNAL_IMAGE_HIGH | bitmap.imageId)
        : undefined;
    const texture =
      external === undefined ? undefined : this.#sources.textures.get(external.fileName);
    const clipped = style.type === 0x41 || style.type === 0x43;
    if (
      bitmap?.kind !== "subImage" ||
      texture === undefined ||
      !clipped ||
      bitmap.x2 <= bitmap.x1 ||
      bitmap.y2 <= bitmap.y1 ||
      bitmap.x2 > texture.width ||
      bitmap.y2 > texture.height
    ) {
      this.reasons.add("bitmap fill");
      return undefined;
    }
    return this.crop(
      texture,
      bitmap,
      multiply(matrix, style.matrix),
      tint,
      clip,
      style.type === 0x41,
    );
  }

  /** The rectangle `area` of `texture` through `tint` as an Image layer drawn by `fill`. */
  crop(
    texture: SwfTexture,
    area: { readonly x1: number; readonly y1: number; readonly x2: number; readonly y2: number },
    fill: SwfMatrix,
    tint: SwfColourTransform,
    clip: string,
    smooth: boolean,
  ): ImageLayer {
    // The multiplier alone: 255 through any multiplier below 1 (256/256) is below 255.
    // With alpha allowed, the alpha is in the pixels.
    if (tint.multiply[3] < 1 && !this.#options.allowAlpha) {
      this.reasons.add("translucent paint");
    }
    const width = area.x2 - area.x1;
    const height = area.y2 - area.y1;
    const pixels = new Uint8Array(width * height * 4);
    const source = texture.rgba;
    for (let row = 0; row < height; row++) {
      for (let column = 0; column < width; column++) {
        const from = ((area.y1 + row) * texture.width + area.x1 + column) * 4;
        const to = (row * width + column) * 4;
        for (const at of [0, 1, 2, 3] as const) {
          pixels[to + at] = tintChannel(tint, at, source[from + at] ?? 0);
        }
      }
    }
    const pixelsOf = { rgba: pixels, width, height };
    const key = bitmapKey(pixelsOf);
    this.bitmaps.set(key, pixelsOf);
    return {
      _tag: "Image",
      bitmap: key,
      width,
      height,
      matrix: [
        rounded(fill.a, 5),
        rounded(fill.b, 5),
        rounded(fill.c, 5),
        rounded(fill.d, 5),
        rounded(fill.tx, 1),
        rounded(fill.ty, 1),
      ],
      clip,
      smooth,
    };
  }

  /**
   * A one-line, left-aligned text field in a font of the font movie as one
   * Fill per glyph, laid out as Flash lays out a field; the reason
   * `text field` and nothing otherwise.
   */
  text(
    field: Extract<SwfCharacter, { readonly kind: "text" }>,
    matrix: SwfMatrix,
    tint: SwfColourTransform,
  ): Drawn {
    const fonts = this.#sources.fonts;
    const style =
      field.fontClass === undefined || field.fontId !== undefined
        ? undefined
        : fonts?.classes.get(field.fontClass.replace(/^\$/, ""));
    const font = [...(fonts?.movie.characters.values() ?? [])].find(
      (character) =>
        character.kind === "font" &&
        character.name === style?.name &&
        character.bold === style.bold &&
        character.italic === style.italic,
    );
    const cut = field.text.indexOf("\r");
    const line = cut === -1 ? field.text : field.text.slice(0, cut);
    const glyphs =
      font?.kind === "font"
        ? Array.from(line, (char) =>
            font.glyphs.find((glyph) => glyph.code === char.codePointAt(0)),
          )
        : [];
    if (
      font?.kind !== "font" ||
      field.html ||
      field.align !== 0 ||
      line.includes("\n") ||
      (cut !== -1 && field.text.slice(cut).trim() !== "") ||
      glyphs.some((glyph) => glyph === undefined)
    ) {
      this.reasons.add("text field");
      return NOTHING;
    }
    const paint = this.paint(field.rgba ?? [0, 0, 0, 255], tint, "fill");
    if (paint === undefined) {
      return NOTHING;
    }
    const k = field.height / GLYPH_EM;
    let x = field.bounds.xMin + TEXT_GUTTER + field.leftMargin + field.indent;
    const y = field.bounds.yMin + TEXT_GUTTER + font.ascent * k;
    const layers: Array<Layer> = [];
    let bounds: SwfRect | undefined;
    for (const glyph of glyphs) {
      if (glyph === undefined) continue;
      const originX = x;
      const d = glyphPath(
        glyph.shape,
        (gx, gy) => applyMatrix(matrix, originX + gx * k, y + gy * k),
        mirrors(matrix),
      );
      if (d !== "") {
        layers.push({ _tag: "Fill", d, paint });
        bounds = union(bounds, pathBounds(d));
      }
      x += glyph.advance * k;
    }
    return drawn(layers, bounds);
  }

  /**
   * `content` in one Filter layer, grown by the filters' reach; the reason
   * `filter` for a filter that is not an outer drop shadow or glow, and for
   * content that holds a Clip or a Filter.
   */
  filtered(filters: ReadonlyArray<SwfFilter>, content: Drawn): Drawn {
    const kept = filters.flatMap((filter) =>
      filter.type === "other" || filter.inner ? [] : [filter],
    );
    const inner = content.layers.flatMap((layer): ReadonlyArray<FilteredLayer> =>
      layer._tag === "Clip" || layer._tag === "Filter" ? [] : [layer],
    );
    if (
      !Arr.isReadonlyArrayNonEmpty(kept) ||
      kept.length !== filters.length ||
      inner.length !== content.layers.length
    ) {
      this.reasons.add("filter");
      return NOTHING;
    }
    if (!Arr.isReadonlyArrayNonEmpty(inner) || content.bounds === undefined) {
      return NOTHING;
    }
    const pinFilters = Arr.map(kept, (filter) => ({
      type: filter.type,
      colour: hex(filter.rgba),
      alpha: filter.rgba[3] / 255,
      blurX: filter.blurX,
      blurY: filter.blurY,
      passes: filter.passes,
      strength: filter.strength,
      angle: filter.angle,
      distance: filter.distance,
      knockout: filter.knockout,
    }));
    const reach =
      Math.max(
        ...kept.map(
          (filter) => (Math.max(filter.blurX, filter.blurY) / 2) * filter.passes + filter.distance,
        ),
      ) * TWIPS_PER_PIXEL;
    const { xMin, yMin, xMax, yMax } = content.bounds;
    return {
      layers: [{ _tag: "Filter", filters: pinFilters, layers: inner }],
      bounds: { xMin: xMin - reach, yMin: yMin - reach, xMax: xMax + reach, yMax: yMax + reach },
    };
  }
}

/** The closed fill 1 contours of a glyph, each point placed by `place`. */
const glyphPath = (
  shape: SwfShape,
  place: (x: number, y: number) => readonly [number, number],
  mirrored: boolean,
): string => placedPathData(fillContours(shape, 0, 1), place, mirrored, true);

const byId = Order.mapInput(Order.String, (symbol: PinSymbol) => symbol.id);
const decodeSymbol = Schema.decodeSync(PinSymbol);
const isSymbolId = Schema.is(PinSymbolId);
const decodeSymbolId = Schema.decodeSync(PinSymbolId);

/**
 * The layers a frame draws, their bounds in twips, the view box of whole twips
 * around them, and the bitmaps their Image layers name.
 */
export interface WalkedFrame {
  readonly layers: Arr.NonEmptyReadonlyArray<Layer>;
  readonly bounds: SwfRect;
  readonly viewBox: readonly [number, number, number, number];
  readonly bitmaps: PinBitmaps;
}

/**
 * The display list `display` drawn by the rules of the plan task "Pin symbols
 * from the world map movie" and `options`, or the first reason in
 * `SKIP_REASONS` order that skips it. A display list that draws nothing is
 * skipped as `other character`; one whose view box rounds to no width or
 * height as `empty viewBox`.
 */
export function walkFrame(
  movie: SwfMovie,
  display: ReadonlyArray<SwfPlacement>,
  sources: PinSources,
  options: FrameWalkOptions,
): WalkedFrame | { readonly skipped: SkipReason } {
  const resolver = new FrameResolver(movie, sources, options);
  const { layers, bounds } = resolver.walk(display, IDENTITY, NO_TINT);
  const reason = SKIP_REASONS.find((each) => resolver.reasons.has(each));
  if (reason !== undefined || bounds === undefined || !Arr.isReadonlyArrayNonEmpty(layers)) {
    return { skipped: reason ?? "other character" };
  }
  const [x, y] = [Math.floor(bounds.xMin), Math.floor(bounds.yMin)];
  const [width, height] = [Math.ceil(bounds.xMax) - x, Math.ceil(bounds.yMax) - y];
  if (width <= 0 || height <= 0) {
    return { skipped: "empty viewBox" };
  }
  return {
    layers,
    bounds,
    viewBox: [x, y, width, height],
    bitmaps: resolver.bitmaps,
  };
}

/**
 * The first placement of `display` in depth order, searched depth first
 * through placed sprites at the frames `spriteFrame` picks (frame 0 when it
 * returns undefined), for which `test` returns true for its path and itself;
 * returned with the matrices and colour transforms above it applied, as a
 * placement on the display list's owner.
 */
export function findPlacement(
  movie: SwfMovie,
  display: ReadonlyArray<SwfPlacement>,
  test: (path: ReadonlyArray<string>, placement: SwfPlacement) => boolean,
  spriteFrame: NonNullable<FrameWalkOptions["spriteFrame"]>,
  path: ReadonlyArray<string> = [],
  matrix: SwfMatrix = IDENTITY,
  tint: SwfColourTransform = NO_TINT,
): SwfPlacement | undefined {
  for (const placement of display) {
    const placementPath = [...path, segment(placement)];
    const placed = {
      ...placement,
      matrix: multiply(matrix, placement.matrix),
      colourTransform: compose(tint, placement.colourTransform),
    };
    if (test(placementPath, placement)) return placed;
    const character = movie.characters.get(placement.characterId);
    if (character?.kind !== "sprite") continue;
    const frame = spriteFrame(character.frames, placementPath) ?? character.frames[0];
    const inner = findPlacement(
      movie,
      frame?.display ?? [],
      test,
      spriteFrame,
      placementPath,
      placed.matrix,
      placed.colourTransform,
    );
    if (inner !== undefined) return inner;
  }
  return undefined;
}

/**
 * The symbols of the labelled frames of the sprite of class `className`, each
 * frame resolved into layers by the rules of the plan task "Pin symbols from
 * the world map movie", or skipped with the first reason that applies, in
 * `SKIP_REASONS` order. A missing class, or a class whose character is not a
 * sprite, is a missing resource `<file>#<className>`.
 */
export function pinSymbols(movie: SwfMovie, className: string, sources: PinSources): PinSymbolSet {
  const id = movie.classes.get(className);
  const sprite = id === undefined ? undefined : movie.characters.get(id);
  if (sprite?.kind !== "sprite") {
    throw new MissingResource({ depotPath: `${movie.file}#${className}` });
  }
  const symbols: Array<PinSymbol> = [];
  const skipped: Array<SkippedFrame> = [];
  const bitmaps = new Map<string, SvgBitmap>();
  for (const frame of sprite.frames) {
    const { label } = frame;
    if (label === undefined) continue;
    const skip = (reason: SkipReason): void => {
      skipped.push({ label, frame: frame.index, reason });
    };
    if (!isSymbolId(label)) {
      skip("label not a symbol id");
      continue;
    }
    const walked = walkFrame(movie, frame.display, sources, PIN_WALK);
    if ("skipped" in walked) {
      skip(walked.skipped);
      continue;
    }
    for (const [key, bitmap] of walked.bitmaps) bitmaps.set(key, bitmap);
    symbols.push(
      decodeSymbol({
        id: label,
        frame: frame.index,
        viewBox: walked.viewBox,
        layers: walked.layers,
      }),
    );
  }
  return {
    symbols: symbols.toSorted(byId),
    skipped,
    bitmaps,
  };
}

/** The attributes of an XML start tag's text, by name. */
const attributes = (text: string): ReadonlyMap<string, string> =>
  new Map(
    [...text.matchAll(/([\w:.-]+)\s*=\s*"([^"]*)"/g)].map(([, name = "", value = ""]) => [
      name,
      value,
    ]),
  );

/**
 * The font movie of `FONT_LANGUAGE` and its class elements, from `FONTS_XML`;
 * `undefined` when `fonts.xml`, the language or the font movie is missing.
 */
export function readFonts(game: Game): PinSources["fonts"] {
  if (game.find(FONTS_XML) === undefined) {
    return undefined;
  }
  const xml = utf8Text(game.read(FONTS_XML), FONTS_XML);
  const language = [...xml.matchAll(/<lang\b([^>]*?)(\/?)>/g)].find(
    ([, text = "", empty]) => empty === "" && attributes(text).get("name") === FONT_LANGUAGE,
  );
  const fontlib = language === undefined ? undefined : attributes(language[1] ?? "").get("fontlib");
  if (language === undefined || fontlib === undefined || game.find(fontlib) === undefined) {
    return undefined;
  }
  const start = language.index + language[0].length;
  const end = xml.indexOf("</lang>", start);
  const classes = new Map<string, { name: string; bold: boolean; italic: boolean }>();
  for (const [, element = "", text = ""] of xml
    .slice(start, end === -1 ? undefined : end)
    .matchAll(/<([A-Za-z_][\w.-]*)\b([^>]*?)\/?>/g)) {
    const values = attributes(text);
    const name = values.get("font");
    if (name !== undefined) {
      classes.set(element, {
        name,
        bold: values.get("bold") === "1",
        italic: values.get("italic") === "1",
      });
    }
  }
  return { movie: readSwfResource(game.read(fontlib), fontlib), classes };
}

/** The world map or menu movie `file`: its movie, its textures and its source row. */
export function loadMovie(game: Game, file: string) {
  const { bundle, bytes } = game.load(file);
  const resource = parseResource(bytes, file);
  return {
    movie: swfMovieOf(resource, file),
    textures: swfTexturesOf(resource, file),
    source: {
      bundle,
      depotPath: file,
      recordIndex: swfChunk(resource, file).index,
      contentHash: contentHash(bytes),
    } satisfies SourceRef,
  };
}

const encodeFile = Schema.encodeSync(PinSymbolsFile);

/** `placement` scaled by `scale` about the sprite's origin. */
const scaledPlacement = (placement: SwfPlacement, scale: number): SwfPlacement => {
  const { a, b, c, d, tx, ty } = placement.matrix;
  return {
    ...placement,
    matrix: {
      a: a * scale,
      b: b * scale,
      c: c * scale,
      d: d * scale,
      tx: tx * scale,
      ty: ty * scale,
    },
  };
};

/**
 * The symbols of `FOREIGN_SYMBOLS` among `pinTypes`: each frame walked like a pin frame, scaled
 * about the sprite's origin so its larger side is `ICON_TWIPS`, as tall as the game's larger pins
 * (docs/ui.md section 7.4). A movie, sprite or frame the game lacks is an unresolved row.
 */
export function foreignSymbols(
  game: Game,
  pinTypes: ReadonlySet<string>,
  coverage: ExtractContext["coverage"],
  fonts: PinSources["fonts"],
): PinSymbolSet {
  const symbols: Array<PinSymbol> = [];
  const bitmaps = new Map<string, SvgBitmap>();
  for (const { pinType, movie: file, spriteClass, frame: label, blank } of FOREIGN_SYMBOLS) {
    if (!pinTypes.has(pinType)) continue;
    const unresolved = (reason: string): void => {
      coverage.unresolved({ kind: "pin-symbol", reference: pinType, reason });
    };
    if (game.find(file) === undefined) {
      unresolved(`${file} is not in any bundle; drawn as a badge`);
      continue;
    }
    const { movie, textures } = loadMovie(game, file);
    const id = movie.classes.get(spriteClass);
    const sprite = id === undefined ? undefined : movie.characters.get(id);
    const frames = sprite?.kind === "sprite" ? sprite.frames : [];
    const frame = frames.find((each) => each.label === label);
    if (frame === undefined) {
      unresolved(`${file} has no ${spriteClass} frame ${label}; drawn as a badge`);
      continue;
    }
    const backdrop = new Set(
      (frames.find((each) => each.label === blank)?.display ?? []).map(
        (placement) => `${placement.depth}/${placement.characterId}`,
      ),
    );
    const display = frame.display.filter(
      (placement) => !backdrop.has(`${placement.depth}/${placement.characterId}`),
    );
    const sources = { textures, ...(fonts === undefined ? {} : { fonts }) };
    const natural = walkFrame(movie, display, sources, PIN_WALK);
    if ("skipped" in natural) {
      unresolved(`${spriteClass} frame ${label} skipped: ${natural.skipped}; drawn as a badge`);
      continue;
    }
    const { xMin, xMax, yMin, yMax } = natural.bounds;
    const scale = ICON_TWIPS / Math.max(xMax - xMin, yMax - yMin);
    const walked = walkFrame(
      movie,
      display.map((placement) => scaledPlacement(placement, scale)),
      sources,
      PIN_WALK,
    );
    if ("skipped" in walked) {
      unresolved(`${spriteClass} frame ${label} skipped: ${walked.skipped}; drawn as a badge`);
      continue;
    }
    for (const [key, bitmap] of walked.bitmaps) bitmaps.set(key, bitmap);
    symbols.push(
      decodeSymbol({
        id: decodeSymbolId(pinType),
        frame: frame.index,
        viewBox: walked.viewBox,
        layers: walked.layers,
      }),
    );
  }
  return { symbols, skipped: [], bitmaps };
}

/**
 * The pin symbols stage: reads the world map movie, its textures and the font
 * movie, writes each symbol's pictures at the map's and the legend's scale
 * (`ArtWriter.pin`) and their index to `context.dataDir`, adds the coverage
 * rows, and returns the index's name; `undefined`, with an unresolved row,
 * when the game has no movie or the movie has no pin sprite. `pinTypes` are the
 * pin types of the features: one without a symbol is an unresolved row. The
 * collectibles the movie has no frame for are added by `collectibleSymbols`.
 */
export async function buildPinSymbols(
  context: ExtractContext,
  pinTypes: ReadonlyArray<string>,
): Promise<string | undefined> {
  const { game, coverage } = context;
  if (game.find(PIN_MOVIE) === undefined) {
    coverage.unresolved({
      kind: "pin-symbols",
      reference: PIN_MOVIE,
      reason: "not in any bundle; pins are drawn as badges",
    });
    return undefined;
  }
  const { movie, textures, source } = loadMovie(game, PIN_MOVIE);
  const fonts = readFonts(game);
  let set: PinSymbolSet;
  try {
    set = pinSymbols(movie, PIN_SPRITE_CLASS, {
      textures,
      ...(fonts === undefined ? {} : { fonts }),
    });
  } catch (error) {
    if (!(error instanceof MissingResource)) throw error;
    coverage.unresolved({
      kind: "pin-symbols",
      reference: `${PIN_MOVIE}#${PIN_SPRITE_CLASS}`,
      reason: "the movie has no such sprite; pins are drawn as badges",
    });
    return undefined;
  }

  // The collector merges the rows by reason and sorts them.
  coverage.source({
    family: "pin-symbols",
    found: set.symbols.length + set.skipped.length,
    emitted: set.symbols.length,
    skipped: set.skipped.map(({ reason }) => ({ reason, count: 1 })),
  });
  const extra = collectibleSymbols(set, context.textures, new Set(pinTypes), coverage);
  const drawn = [...set.symbols, ...extra.symbols];
  const foreign = foreignSymbols(game, new Set(pinTypes), coverage, fonts);
  const all = [...drawn, ...foreign.symbols].toSorted(
    Order.mapInput(Order.String, (symbol) => symbol.id),
  );
  const ids = new Set<string>(all.map((symbol) => symbol.id));
  for (const pinType of new Set(pinTypes.toSorted(Order.String))) {
    // collectibleSymbols and foreignSymbols report their own.
    const foreignType = FOREIGN_SYMBOLS.some((each) => each.pinType === pinType);
    if (ids.has(pinType) || COLLECTIBLE_TYPES.has(pinType) || foreignType) continue;
    const frame = set.skipped.find((each) => each.label === pinType);
    coverage.unresolved({
      kind: "pin-symbol",
      reference: pinType,
      reason:
        frame === undefined
          ? "no frame with this label; drawn as a badge"
          : `frame skipped: ${frame.reason}; drawn as a badge`,
    });
  }

  const writer = new ArtWriter(context.dataDir);
  const bitmaps = new Map([...set.bitmaps, ...extra.bitmaps, ...foreign.bitmaps]);
  const symbols = await Promise.all(
    all.map(async ({ id, viewBox, layers }): Promise<PinArt> => ({
      id,
      viewBox,
      map: await writer.pin("pins", `${id}-map`, layers, MAP_SCALE, bitmaps),
      legend: await writer.pin("pins", `${id}-legend`, layers, LEGEND_SCALE, bitmaps),
    })),
  );
  return writeHashed(
    context.dataDir,
    "pin-symbols",
    "json",
    stableJson(encodeFile({ source, spriteClass: PIN_SPRITE_CLASS, symbols })),
  );
}

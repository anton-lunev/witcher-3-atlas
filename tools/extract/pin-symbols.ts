import { Array as Arr, Order, Schema } from "effect";
import {
  PinFilteredLayer,
  PinLayer,
  type PinPaintLayer,
  type PinPaintRole,
  PinSymbol,
  PinSymbolId,
  PinSymbolsFile,
  type SourceRef,
} from "../../src/data/schema.ts";
import { contentHash, hashedName, writeHashed } from "../hash.ts";
import { utf8Text } from "./bytes.ts";
import { parseResource } from "./cr2w.ts";
import { MissingResource } from "./errors.ts";
import type { Game } from "./game.ts";
import { stableJson } from "./json.ts";
import { encodePng } from "./png.ts";
import type { ExtractContext } from "./run.ts";
import {
  EXTERNAL_IMAGE_HIGH,
  IDENTITY,
  type SwfCharacter,
  type SwfColourTransform,
  type SwfFilter,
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
  lineRuns,
  mirrors,
  pathData,
  placedPathData,
  rounded,
} from "./swf-shapes.ts";

export const PIN_MOVIE = "gameplay/gui_new/swf/worldmap/panel_worldmap.redswf";
export const PIN_SPRITE_CLASS = "panel_worldmap_fla.PinIcon_122";
export const FONTS_XML = "gameplay/gui_new/fonts.xml";
export const FONT_LANGUAGE = "EN";
/**
 * The SWF versions read for the font movie. The game's `fonts_en.redswf` is
 * SWF 15, where the pin movie is SWF 12. The reader checks that every tag it
 * decodes there, DefineFont3 with its kerning table included, ends at its
 * length; the three fonts of the installed game's movie do.
 */
export const FONT_SWF_VERSIONS: ReadonlyArray<number> = [12, 15];

/** The colours of this build that belong to a group of the theme, by `#rrggbb`. */
export const PAINT_ROLES: ReadonlyMap<string, PinPaintRole> = new Map<string, PinPaintRole>([
  ["#ffffff", "glyph"],
  ["#1d1d1b", "dark"],
  ["#292925", "dark"],
  ["#292929", "dark"],
  ["#30302f", "dark"],
  ["#333333", "dark"],
  ["#343433", "dark"],
  ["#353535", "dark"],
  ["#373535", "dark"],
  ["#999999", "disabled"],
  ["#ff9900", "quest"],
  ["#ffcc00", "questAvailable"],
  ["#89d889", "travel"],
  ["#55aae3", "heartsOfStone"],
  ["#fb712f", "bloodAndWine"],
]);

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

/** A PNG an Image layer names: `href` is `data/` and its `hashedName` with the stem `pin-bitmap`. */
export interface PinBitmap {
  readonly href: string;
  readonly png: Uint8Array;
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
  /** Distinct, sorted by href. */
  readonly bitmaps: ReadonlyArray<PinBitmap>;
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
const TWIPS_PER_PIXEL = 20;
const POINT = /(-?\d+(?:\.\d)?) (-?\d+(?:\.\d)?)/g;

const BITMAP_STEM = "pin-bitmap";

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

const hex = (rgba: SwfRgba): string =>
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

/** `layers` and the union of their bounds, or nothing when there are no layers. */
const drawn = (layers: ReadonlyArray<Layer>, bounds: SwfRect | undefined): Drawn =>
  layers.length === 0 ? NOTHING : { layers, bounds };

/** The resolution of one labelled frame: the reasons found on the way, and the bitmaps its Image layers name. */
class FrameResolver {
  readonly reasons = new Set<SkipReason>();
  readonly bitmaps = new Map<string, Uint8Array>();
  readonly #movie: SwfMovie;
  readonly #sources: PinSources;
  readonly #stem: string;

  /** `stem` starts the hashed name of each PNG. */
  constructor(movie: SwfMovie, sources: PinSources, stem: string) {
    this.#movie = movie;
    this.#sources = sources;
    this.#stem = stem;
  }

  paint(rgba: SwfRgba, tint: SwfColourTransform): PaintLayer["paint"] {
    const colour = tinted(tint, rgba);
    if (colour[3] < 255) {
      this.reasons.add("translucent paint");
    }
    const value = hex(colour);
    const role = PAINT_ROLES.get(value);
    return role === undefined ? { colour: value } : { colour: value, role };
  }

  /**
   * The display list in depth order with `matrix` and `tint` applied after
   * each placement's own. A placement with a clip depth masks the depths above
   * it up to that depth; the masked layers become Clip layers.
   */
  walk(display: ReadonlyArray<SwfPlacement>, matrix: SwfMatrix, tint: SwfColourTransform): Drawn {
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
      const content = this.character(placement.characterId, placed, placedTint);
      const result =
        placement.filters === undefined || placement.filters.length === 0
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

  /** What placing `id` draws: a shape, frame 0 of a sprite, or a text field. */
  character(id: number, matrix: SwfMatrix, tint: SwfColourTransform): Drawn {
    const character = this.#movie.characters.get(id);
    switch (character?.kind) {
      case "shape":
        return this.shape(character, matrix, tint);
      case "sprite":
        return this.walk(character.frames[0]?.display ?? [], matrix, tint);
      case "text":
        return this.text(character, matrix, tint);
      default:
        this.reasons.add("other character");
        return NOTHING;
    }
  }

  /** Per style set, one layer per fill style with a contour, then one per line style with a run. */
  shape(
    character: Extract<SwfCharacter, { readonly kind: "shape" }>,
    matrix: SwfMatrix,
    tint: SwfColourTransform,
  ): Drawn {
    const { shape } = character;
    const layers: Array<Layer> = [];
    let bounds: SwfRect | undefined;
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
            bounds = union(bounds, pathBounds(image.clip));
          }
          continue;
        }
        layers.push({
          _tag: "Fill",
          d: pathData(contours, matrix, true),
          paint: this.paint(style.rgba, tint),
        });
        bounds = union(bounds, shapeBounds);
      }
      for (const [index, style] of set.lines.entries()) {
        const runs = lineRuns(shape, setIndex, index + 1);
        if (runs.length === 0) continue;
        if (style.hasFill) {
          this.reasons.add("line with a fill");
          continue;
        }
        layers.push({
          _tag: "Stroke",
          d: pathData(runs, matrix, false),
          paint: this.paint(style.rgba, tint),
          width: Math.max(1, Math.round(style.noScale ? style.width : style.width * scale)),
          cap: style.cap,
          join: style.join,
          ...(style.miterLimit === undefined ? {} : { miterLimit: style.miterLimit }),
        });
        bounds = union(bounds, shapeBounds);
      }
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
    // The multiplier alone: 255 through any multiplier below 1 (256/256) is below 255.
    if (tint.multiply[3] < 1) {
      this.reasons.add("translucent paint");
    }
    const width = bitmap.x2 - bitmap.x1;
    const height = bitmap.y2 - bitmap.y1;
    const pixels = new Uint8Array(width * height * 4);
    const source = texture.rgba;
    for (let row = 0; row < height; row++) {
      for (let column = 0; column < width; column++) {
        const from = ((bitmap.y1 + row) * texture.width + bitmap.x1 + column) * 4;
        const to = (row * width + column) * 4;
        for (const at of [0, 1, 2, 3] as const) {
          pixels[to + at] = tintChannel(tint, at, source[from + at] ?? 0);
        }
      }
    }
    const png = encodePng(pixels, width, height);
    const href = `data/${hashedName(this.#stem, "png", png)}`;
    this.bitmaps.set(href, png);
    const fill = multiply(matrix, style.matrix);
    return {
      _tag: "Image",
      href,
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
      smooth: style.type === 0x41,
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
    const paint = this.paint(field.rgba ?? [0, 0, 0, 255], tint);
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
const byHref = Order.mapInput(Order.String, (bitmap: PinBitmap) => bitmap.href);
const decodeSymbol = Schema.decodeSync(PinSymbol);
const isSymbolId = Schema.is(PinSymbolId);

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
  const bitmaps = new Map<string, Uint8Array>();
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
    const resolver = new FrameResolver(movie, sources, BITMAP_STEM);
    const { layers, bounds } = resolver.walk(frame.display, IDENTITY, NO_TINT);
    const reason = SKIP_REASONS.find((each) => resolver.reasons.has(each));
    // A frame that draws nothing is skipped as `other character`.
    if (reason !== undefined || bounds === undefined || !Arr.isReadonlyArrayNonEmpty(layers)) {
      skip(reason ?? "other character");
      continue;
    }
    const [x, y] = [Math.floor(bounds.xMin), Math.floor(bounds.yMin)];
    const [width, height] = [Math.ceil(bounds.xMax) - x, Math.ceil(bounds.yMax) - y];
    if (width <= 0 || height <= 0) {
      skip("empty viewBox");
      continue;
    }
    for (const [href, png] of resolver.bitmaps) bitmaps.set(href, png);
    symbols.push(
      decodeSymbol({ id: label, frame: frame.index, viewBox: [x, y, width, height], layers }),
    );
  }
  return {
    symbols: symbols.toSorted(byId),
    skipped,
    bitmaps: [...bitmaps].map(([href, png]) => ({ href, png })).toSorted(byHref),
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
function readFonts(game: Game): PinSources["fonts"] {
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
  return { movie: readSwfResource(game.read(fontlib), fontlib, FONT_SWF_VERSIONS), classes };
}

const encodeFile = Schema.encodeSync(PinSymbolsFile);

/**
 * The pin symbols stage: reads the world map movie, its textures and the font
 * movie, writes the PNG of each Image layer and the symbols file to
 * `context.dataDir`, adds the coverage rows, and returns the symbols file's
 * name; `undefined`, with an unresolved row, when the game has no movie or the
 * movie has no pin sprite. `pinTypes` are the pin types of the features: one
 * without a symbol is an unresolved row.
 */
export function buildPinSymbols(
  context: ExtractContext,
  pinTypes: ReadonlyArray<string>,
): string | undefined {
  const { game, coverage } = context;
  if (game.find(PIN_MOVIE) === undefined) {
    coverage.unresolved({
      kind: "pin-symbols",
      reference: PIN_MOVIE,
      reason: "not in any bundle; pins are drawn as badges",
    });
    return undefined;
  }
  const { bundle, bytes } = game.load(PIN_MOVIE);
  const resource = parseResource(bytes, PIN_MOVIE);
  const movie = swfMovieOf(resource, PIN_MOVIE);
  const textures = swfTexturesOf(resource, PIN_MOVIE);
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
  const ids = new Set<string>(set.symbols.map((symbol) => symbol.id));
  for (const pinType of new Set(pinTypes.toSorted(Order.String))) {
    if (ids.has(pinType)) continue;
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

  for (const { href, png } of set.bitmaps) {
    const name = writeHashed(context.dataDir, BITMAP_STEM, "png", png);
    if (`data/${name}` !== href) {
      throw new Error(`pin symbols: the bitmap ${href} was written as ${name}`);
    }
  }
  const source: SourceRef = {
    bundle,
    depotPath: PIN_MOVIE,
    recordIndex: swfChunk(resource, PIN_MOVIE).index,
    contentHash: contentHash(bytes),
  };
  return writeHashed(
    context.dataDir,
    "pin-symbols",
    "json",
    stableJson(encodeFile({ source, spriteClass: PIN_SPRITE_CLASS, symbols: set.symbols })),
  );
}

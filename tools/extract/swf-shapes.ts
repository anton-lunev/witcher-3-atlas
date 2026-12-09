import { utf8Text } from "./bytes.ts";
import { CorruptInput } from "./errors.ts";
import type { SwfColourTransform, SwfMatrix, SwfRect } from "./swf.ts";

type Rgba = readonly [number, number, number, number];

/** The bitmap fill types: `0x41` and `0x43` are clipped, `0x42` and `0x43` are not smoothed. */
export type SwfBitmapFillType = 0x40 | 0x41 | 0x42 | 0x43;

export type SwfFillStyle =
  | { readonly kind: "solid"; readonly rgba: Rgba }
  | { readonly kind: "gradient"; readonly type: 0x10 | 0x12 | 0x13 }
  | {
      readonly kind: "bitmap";
      readonly type: SwfBitmapFillType;
      readonly bitmapId: number;
      /** From bitmap pixels to twips: a scale of 20 draws one pixel per stage pixel. */
      readonly matrix: SwfMatrix;
    };

export interface SwfLineStyle {
  readonly width: number;
  /** All zero when `hasFill` is set: the line is painted by a fill style the pin reader does not read. */
  readonly rgba: Rgba;
  readonly cap: "round" | "butt" | "square";
  readonly join: "round" | "bevel" | "miter";
  readonly miterLimit?: number;
  readonly hasFill: boolean;
  /** No horizontal or no vertical scale. */
  readonly noScale: boolean;
}

export interface SwfStyleSet {
  readonly fills: ReadonlyArray<SwfFillStyle>;
  readonly lines: ReadonlyArray<SwfLineStyle>;
}

/** One edge in twips; `fill0` is the fill on its left, `fill1` on its right, in the direction it was drawn with Y down. */
export interface SwfEdge {
  readonly set: number;
  readonly fill0: number;
  readonly fill1: number;
  readonly line: number;
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  /** The control point of a quadratic curve. */
  readonly control?: { readonly x: number; readonly y: number };
}

export interface SwfShape {
  readonly styleSets: ReadonlyArray<SwfStyleSet>;
  readonly edges: ReadonlyArray<SwfEdge>;
}

/**
 * A cursor over `[start, end)` of `bytes` that reads the bit fields of
 * `docs/data-sources.md`, section Flash movies, part Binary layouts, most
 * significant bit first, and the little-endian bytes between them. A read
 * that needs a byte at or past `end` throws `CorruptInput` at the offset of
 * the read: the byte that was missing for a bit field, the first byte of the
 * field for an aligned value. `rect`, `matrix`, `colourTransform` and every
 * byte-sized read start on a byte boundary.
 */
export class BitReader {
  readonly #bytes: Uint8Array;
  readonly #file: string;
  readonly #end: number;
  #offset: number;
  // The byte the bit fields are read from, and how many of its bits are left.
  #current = 0;
  #bitsLeft = 0;

  constructor(bytes: Uint8Array, file: string, start: number, end: number) {
    this.#bytes = bytes;
    this.#file = file;
    this.#end = Math.min(end, bytes.length);
    this.#offset = start;
  }

  /** The offset of the next byte not yet read; a byte whose bits are partly read counts as read. */
  get offset(): number {
    return this.#offset;
  }

  /** The offset of the byte that holds the next bit. */
  get bitOffset(): number {
    return this.#bitsLeft > 0 ? this.#offset - 1 : this.#offset;
  }

  /** Throws `CorruptInput` for this reader's file at `offset`, by default the byte that holds the next bit. */
  fail(reason: string, offset = this.bitOffset): never {
    throw new CorruptInput({ file: this.#file, offset, reason });
  }

  ub(width: number): number {
    let value = 0;
    for (let bit = 0; bit < width; bit++) {
      if (this.#bitsLeft === 0) {
        this.#need(1);
        this.#current = this.#bytes[this.#offset] ?? 0;
        this.#offset += 1;
        this.#bitsLeft = 8;
      }
      this.#bitsLeft -= 1;
      value = value * 2 + ((this.#current >> this.#bitsLeft) & 1);
    }
    return value;
  }

  sb(width: number): number {
    const value = this.ub(width);
    return width > 0 && value >= 2 ** (width - 1) ? value - 2 ** width : value;
  }

  /** A signed 16.16 fixed-point number. */
  fb(width: number): number {
    return this.sb(width) / 65536;
  }

  align(): void {
    this.#bitsLeft = 0;
  }

  u8(): number {
    return this.#take(1);
  }

  u16(): number {
    return this.#take(2);
  }

  u32(): number {
    return this.#take(4);
  }

  s16(): number {
    const value = this.u16();
    return value >= 0x8000 ? value - 0x1_0000 : value;
  }

  s32(): number {
    const value = this.u32();
    return value >= 0x8000_0000 ? value - 0x1_0000_0000 : value;
  }

  /** `length` bytes as a view of the reader's bytes. */
  bytes(length: number): Uint8Array {
    this.align();
    this.#need(length);
    const start = this.#offset;
    this.#offset += length;
    return this.#bytes.subarray(start, start + length);
  }

  rgb(): Rgba {
    return [this.u8(), this.u8(), this.u8(), 255];
  }

  rgba(): Rgba {
    return [this.u8(), this.u8(), this.u8(), this.u8()];
  }

  rect(): SwfRect {
    this.align();
    const width = this.ub(5);
    const xMin = this.sb(width);
    const xMax = this.sb(width);
    const yMin = this.sb(width);
    const yMax = this.sb(width);
    this.align();
    return { xMin, yMin, xMax, yMax };
  }

  matrix(): SwfMatrix {
    this.align();
    let [a, d, b, c] = [1, 1, 0, 0];
    if (this.ub(1) === 1) {
      const width = this.ub(5);
      a = this.fb(width);
      d = this.fb(width);
    }
    if (this.ub(1) === 1) {
      const width = this.ub(5);
      b = this.fb(width);
      c = this.fb(width);
    }
    const width = this.ub(5);
    const tx = this.sb(width);
    const ty = this.sb(width);
    this.align();
    return { a, b, c, d, tx, ty };
  }

  /** A CXFORMWITHALPHA; the multipliers are divided by 256. */
  colourTransform(): SwfColourTransform {
    this.align();
    const hasAdd = this.ub(1) === 1;
    const hasMultiply = this.ub(1) === 1;
    const width = this.ub(4);
    const terms = (present: boolean, absent: number) =>
      present
        ? ([this.sb(width), this.sb(width), this.sb(width), this.sb(width)] as const)
        : ([absent, absent, absent, absent] as const);
    const [r, g, b, a] = terms(hasMultiply, 256);
    const add = terms(hasAdd, 0);
    this.align();
    return { multiply: [r / 256, g / 256, b / 256, a / 256], add };
  }

  /** NUL-terminated UTF-8. */
  string(): string {
    this.align();
    const start = this.#offset;
    const nul = this.#bytes.subarray(start, this.#end).indexOf(0);
    if (nul === -1) {
      this.fail("string has no terminating NUL", this.#end);
    }
    this.#offset = start + nul + 1;
    return utf8Text(this.#bytes.subarray(start, start + nul), this.#file, start);
  }

  /** A little-endian unsigned integer of `size` bytes. */
  #take(size: number): number {
    this.align();
    this.#need(size);
    let value = 0;
    for (let index = size - 1; index >= 0; index--) {
      value = value * 256 + (this.#bytes[this.#offset + index] ?? 0);
    }
    this.#offset += size;
    return value;
  }

  #need(size: number): void {
    if (this.#offset + size > this.#end) {
      this.fail(`cannot read ${size} bytes before ${this.#end}`, this.#offset);
    }
  }
}

const CAPS = ["round", "butt", "square"] as const;
const JOINS = ["round", "bevel", "miter"] as const;

/** One FILLSTYLE: RGB in versions 1 and 2, RGBA in 3 and 4. */
function readFillStyle(reader: BitReader, version: 1 | 2 | 3 | 4): SwfFillStyle {
  const start = reader.offset;
  const type = reader.u8();
  switch (type) {
    case 0x00:
      return { kind: "solid", rgba: version >= 3 ? reader.rgba() : reader.rgb() };
    case 0x10:
    case 0x12:
    case 0x13: {
      reader.matrix();
      reader.align();
      reader.ub(4); // spread and interpolation
      const stops = reader.ub(4);
      for (let stop = 0; stop < stops; stop++) {
        reader.u8();
        if (version >= 3) reader.rgba();
        else reader.rgb();
      }
      if (type === 0x13) reader.s16();
      return { kind: "gradient", type };
    }
    case 0x40:
    case 0x41:
    case 0x42:
    case 0x43:
      return { kind: "bitmap", type, bitmapId: reader.u16(), matrix: reader.matrix() };
    default:
      return reader.fail(`fill style type 0x${type.toString(16)}`, start);
  }
}

/** A u8 count, or `0xFF` and a u16 count when `extended` allows it. */
function readCount(reader: BitReader, extended: boolean): number {
  const count = reader.u8();
  return count === 0xff && extended ? reader.u16() : count;
}

/** One LINESTYLE (versions 1 to 3) or LINESTYLE2 (version 4). */
function readLineStyle(reader: BitReader, version: 1 | 2 | 3 | 4): SwfLineStyle {
  const width = reader.u16();
  if (version < 4) {
    const rgba = version === 3 ? reader.rgba() : reader.rgb();
    return { width, rgba, cap: "round", join: "round", hasFill: false, noScale: false };
  }
  const flagsAt = reader.offset;
  const cap = CAPS[reader.ub(2)];
  const join = JOINS[reader.ub(2)];
  const hasFill = reader.ub(1) === 1;
  const noScale = reader.ub(1) + reader.ub(1) > 0;
  reader.ub(1 + 5 + 1 + 2); // pixel hinting, reserved, no close, end cap
  if (cap === undefined || join === undefined) {
    return reader.fail("line style with an undefined cap or join", flagsAt);
  }
  const miterLimit = join === "miter" ? reader.u16() / 256 : undefined;
  if (hasFill) {
    readFillStyle(reader, version);
  }
  const rgba = hasFill ? ([0, 0, 0, 0] as const) : reader.rgba();
  return {
    width,
    rgba,
    cap,
    join,
    ...(miterLimit === undefined ? {} : { miterLimit }),
    hasFill,
    noScale,
  };
}

function readStyleSet(reader: BitReader, version: 1 | 2 | 3 | 4): SwfStyleSet {
  const fills = Array.from({ length: readCount(reader, version >= 2) }, () =>
    readFillStyle(reader, version),
  );
  const lines = Array.from({ length: readCount(reader, true) }, () =>
    readLineStyle(reader, version),
  );
  return { fills, lines };
}

/**
 * The shape records after the index widths, through the end record, as edges
 * in absolute twips. `newStyles` reads the arrays of a new styles record, or is
 * undefined where such a record is corrupt input.
 */
function readRecords(
  reader: BitReader,
  styleSets: Array<SwfStyleSet>,
  newStyles: (() => SwfStyleSet) | undefined,
): ReadonlyArray<SwfEdge> {
  reader.align();
  let fillBits = reader.ub(4);
  let lineBits = reader.ub(4);
  const edges: Array<SwfEdge> = [];
  let [x, y, set, fill0, fill1, line] = [0, 0, 0, 0, 0, 0];
  for (;;) {
    const recordAt = reader.bitOffset;
    if (reader.ub(1) === 0) {
      const flags = reader.ub(5);
      if (flags === 0) {
        break;
      }
      if ((flags & 0x01) !== 0) {
        const width = reader.ub(5);
        x = reader.sb(width);
        y = reader.sb(width);
      }
      // The selections use the widths in force before this record's new styles.
      if ((flags & 0x02) !== 0) fill0 = reader.ub(fillBits);
      if ((flags & 0x04) !== 0) fill1 = reader.ub(fillBits);
      if ((flags & 0x08) !== 0) line = reader.ub(lineBits);
      if ((flags & 0x10) !== 0) {
        if (newStyles === undefined) {
          reader.fail("a new styles record where the shape cannot have one", recordAt);
        }
        styleSets.push(newStyles());
        set = styleSets.length - 1;
        reader.align();
        fillBits = reader.ub(4);
        lineBits = reader.ub(4);
      }
      continue;
    }
    const straight = reader.ub(1) === 1;
    const width = reader.ub(4) + 2;
    if (straight) {
      let [dx, dy] = [0, 0];
      const general = reader.ub(1) === 1;
      if (general) {
        dx = reader.sb(width);
        dy = reader.sb(width);
      } else {
        const vertical = reader.ub(1) === 1;
        if (vertical) dy = reader.sb(width);
        else dx = reader.sb(width);
      }
      edges.push({ set, fill0, fill1, line, x0: x, y0: y, x1: x + dx, y1: y + dy });
      x += dx;
      y += dy;
    } else {
      const control = { x: x + reader.sb(width), y: y + reader.sb(width) };
      const x1 = control.x + reader.sb(width);
      const y1 = control.y + reader.sb(width);
      edges.push({ set, fill0, fill1, line, x0: x, y0: y, x1, y1, control });
      x = x1;
      y = y1;
    }
  }
  reader.align();
  return edges;
}

/** One SHAPEWITHSTYLE through its end record; a new styles record starts a new style set. */
export function readShape(reader: BitReader, version: 1 | 2 | 3 | 4): SwfShape {
  const styleSets = [readStyleSet(reader, version)];
  const edges = readRecords(
    reader,
    styleSets,
    version === 1 ? undefined : () => readStyleSet(reader, version),
  );
  return { styleSets, edges };
}

/** The style set of a font glyph: one solid fill, which the text's colour replaces, and no line. */
const GLYPH_STYLES: SwfStyleSet = { fills: [{ kind: "solid", rgba: [0, 0, 0, 255] }], lines: [] };

/** One SHAPE, a font glyph: the index widths and the records, as one style set with one solid fill. */
export function readGlyphShape(reader: BitReader): SwfShape {
  const styleSets = [GLYPH_STYLES];
  return { styleSets, edges: readRecords(reader, styleSets, undefined) };
}

const reversed = (edge: SwfEdge): SwfEdge => ({
  ...edge,
  x0: edge.x1,
  y0: edge.y1,
  x1: edge.x0,
  y1: edge.y0,
});

const pointKey = (x: number, y: number): string => `${x},${y}`;

/**
 * The closed contours of fill `fill` of style set `set`: the edges with the
 * fill on their right as stored, those with it on their left reversed, then
 * walks from the first unused edge, each continuing with the first unused edge
 * in that order that starts where it ended, until it is back at its start or
 * no edge continues.
 */
export function fillContours(
  shape: SwfShape,
  set: number,
  fill: number,
): ReadonlyArray<ReadonlyArray<SwfEdge>> {
  const edges: Array<SwfEdge> = [];
  for (const edge of shape.edges) {
    if (edge.set !== set) continue;
    if (edge.fill1 === fill) edges.push(edge);
    if (edge.fill0 === fill) edges.push(reversed(edge));
  }
  const byStart = new Map<string, Array<number>>();
  for (const [index, edge] of edges.entries()) {
    const key = pointKey(edge.x0, edge.y0);
    const list = byStart.get(key);
    if (list === undefined) byStart.set(key, [index]);
    else list.push(index);
  }
  const used = new Uint8Array(edges.length);
  const contours: Array<ReadonlyArray<SwfEdge>> = [];
  for (const [first, start] of edges.entries()) {
    if (used[first] === 1) continue;
    const contour: Array<SwfEdge> = [];
    let edge: SwfEdge | undefined = start;
    let index = first;
    while (edge !== undefined) {
      used[index] = 1;
      contour.push(edge);
      if (edge.x1 === start.x0 && edge.y1 === start.y0) break;
      index = byStart.get(pointKey(edge.x1, edge.y1))?.find((next) => used[next] === 0) ?? -1;
      edge = edges[index];
    }
    contours.push(contour);
  }
  return contours;
}

/**
 * The edges of style set `set` drawn with line style `line`, in runs: a run
 * continues while the next stored edge has the line too and starts where the
 * previous one ended.
 */
export function lineRuns(
  shape: SwfShape,
  set: number,
  line: number,
): ReadonlyArray<ReadonlyArray<SwfEdge>> {
  const runs: Array<Array<SwfEdge>> = [];
  let run: Array<SwfEdge> | undefined;
  for (const edge of shape.edges) {
    if (edge.set !== set || edge.line !== line) {
      run = undefined;
      continue;
    }
    const last = run?.at(-1);
    if (run !== undefined && last?.x1 === edge.x0 && last.y1 === edge.y0) {
      run.push(edge);
    } else {
      run = [edge];
      runs.push(run);
    }
  }
  return runs;
}

/** Twips with one decimal, in the shortest form, `0` for `-0`. */
export function formatTwips(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

/** `(x, y)` through `matrix`. */
export const applyMatrix = (matrix: SwfMatrix, x: number, y: number): readonly [number, number] => [
  matrix.a * x + matrix.c * y + matrix.tx,
  matrix.b * x + matrix.d * y + matrix.ty,
];

/** True when `matrix` mirrors: a negative determinant. */
export const mirrors = (matrix: SwfMatrix): boolean =>
  matrix.a * matrix.d - matrix.b * matrix.c < 0;

/**
 * Path data of `runs` with each point placed by `place`: `M` at each run's
 * start and wherever an edge does not start at the previous end, `L` for
 * a straight edge, `Q` for a curve, and `Z` after each run when `close` is
 * set. A mirroring placement reverses each closed run first, so that the
 * written contours keep their direction on screen.
 */
export function placedPathData(
  runs: ReadonlyArray<ReadonlyArray<SwfEdge>>,
  place: (x: number, y: number) => readonly [number, number],
  mirrored: boolean,
  close: boolean,
): string {
  const point = (x: number, y: number): string => {
    const [px, py] = place(x, y);
    return `${formatTwips(px)} ${formatTwips(py)}`;
  };
  let d = "";
  for (const stored of runs) {
    const run = mirrored && close ? stored.toReversed().map(reversed) : stored;
    let at: { readonly x: number; readonly y: number } | undefined;
    for (const edge of run) {
      if (at?.x !== edge.x0 || at.y !== edge.y0) {
        d += `M${point(edge.x0, edge.y0)}`;
      }
      d +=
        edge.control === undefined
          ? `L${point(edge.x1, edge.y1)}`
          : `Q${point(edge.control.x, edge.control.y)} ${point(edge.x1, edge.y1)}`;
      at = { x: edge.x1, y: edge.y1 };
    }
    if (close && run.length > 0) {
      d += "Z";
    }
  }
  return d;
}

/** `placedPathData` with every point through `matrix`. */
export function pathData(
  runs: ReadonlyArray<ReadonlyArray<SwfEdge>>,
  matrix: SwfMatrix,
  close: boolean,
): string {
  return placedPathData(runs, (x, y) => applyMatrix(matrix, x, y), mirrors(matrix), close);
}

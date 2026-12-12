import {
  EDIT_TEXT,
  FILTER,
  FONT,
  LONG_TAG_LENGTH,
  PLACE,
  PLACE3,
  SHAPE_TAGS,
  SWF_SIGNATURE,
  SWF_VERSIONS,
  TAG,
} from "../extract/swf.ts";
import { append, u16, u32 } from "./encode.ts";
import { type FixtureChunk, prop } from "./write-resource.ts";
import { deflateSync } from "node:zlib";

export type FixtureRect = readonly [xMin: number, yMin: number, xMax: number, yMax: number];
export type FixtureRgba = readonly [number, number, number, number];
export interface FixtureMatrix {
  readonly scale?: number;
  /** The vertical scale when it differs from `scale`. */
  readonly scaleY?: number;
  readonly tx?: number;
  readonly ty?: number;
}
export type FixtureFill =
  | { readonly kind: "solid"; readonly rgba: FixtureRgba }
  | { readonly kind: "bitmap"; readonly bitmapId: number; readonly matrix?: FixtureMatrix };
export interface FixtureFilter {
  readonly rgba: FixtureRgba;
  readonly blurX: number;
  readonly blurY: number;
  readonly angle: number;
  readonly distance: number;
  readonly strength: number;
  readonly passes: number;
}
export interface FixtureLine {
  readonly width: number;
  readonly rgba: FixtureRgba;
  readonly cap: 0 | 1 | 2;
  readonly join: 0 | 1 | 2;
  readonly miterLimit?: number;
}
export type FixtureShapeRecord =
  | {
      readonly kind: "style";
      readonly moveTo?: readonly [number, number];
      readonly fill0?: number;
      readonly fill1?: number;
      readonly line?: number;
    }
  | { readonly kind: "line"; readonly dx: number; readonly dy: number }
  | {
      readonly kind: "curve";
      readonly cdx: number;
      readonly cdy: number;
      readonly adx: number;
      readonly ady: number;
    };
export type FixtureControl =
  | {
      readonly kind: "place";
      readonly depth: number;
      readonly charId: number;
      readonly matrix?: FixtureMatrix;
      readonly colourTransform?: { readonly multiply: FixtureRgba; readonly add: FixtureRgba };
      readonly clipDepth?: number;
      readonly name?: string;
      readonly version?: 2 | 3;
      readonly blendMode?: number;
      readonly filters?: ReadonlyArray<FixtureFilter>;
    }
  | { readonly kind: "remove"; readonly depth: number }
  | { readonly kind: "label"; readonly name: string }
  | { readonly kind: "show" };
export type FixtureCharacter =
  | {
      readonly kind: "shape";
      readonly version: 1 | 2 | 3 | 4;
      readonly id: number;
      readonly bounds: FixtureRect;
      readonly edgeBounds?: FixtureRect;
      readonly fills: ReadonlyArray<FixtureFill>;
      readonly lines: ReadonlyArray<FixtureLine>;
      readonly records: ReadonlyArray<FixtureShapeRecord>;
      readonly longHeader?: boolean;
      readonly dropLastBytes?: number;
    }
  | {
      readonly kind: "sprite";
      readonly id: number;
      readonly tags: ReadonlyArray<FixtureControl>;
      readonly dropLastBytes?: number;
    }
  | {
      readonly kind: "opaque";
      readonly code: number;
      readonly id: number;
      readonly rest: ReadonlyArray<number>;
    }
  | {
      readonly kind: "subImage";
      readonly id: number;
      readonly imageId: number;
      readonly rect: FixtureRect;
    }
  | {
      readonly kind: "externalImage";
      readonly id: number;
      readonly format: number;
      readonly width: number;
      readonly height: number;
      readonly exportName: string;
      readonly fileName: string;
    }
  | {
      readonly kind: "editText";
      readonly id: number;
      readonly bounds: FixtureRect;
      readonly fontClass: string;
      readonly height: number;
      readonly rgba: FixtureRgba;
      readonly leading: number;
      readonly text: string;
      /** DefineEditText's alignment; left by default. */
      readonly align?: number;
    }
  | {
      readonly kind: "font";
      readonly id: number;
      readonly name: string;
      readonly ascent: number;
      readonly descent: number;
      readonly glyphs: ReadonlyArray<{
        readonly code: number;
        readonly advance: number;
        readonly records: ReadonlyArray<FixtureShapeRecord>;
      }>;
    };
export interface MovieFixture {
  readonly frame: FixtureRect;
  readonly frameRate: number;
  readonly characters: ReadonlyArray<FixtureCharacter>;
  readonly symbols: ReadonlyArray<readonly [id: number, name: string]>;
  /** DefineScalingGrid tags, written after the characters: a sprite's nine-slice grid in its twips. */
  readonly scalingGrids?: ReadonlyArray<readonly [id: number, grid: FixtureRect]>;
  /** The root timeline's first frame, before its ShowFrame: placements and a label, no `show`. */
  readonly root?: ReadonlyArray<FixtureControl>;
}
export interface TailOptions {
  /** 12 */
  readonly version?: number;
  /** "CFX" */
  readonly signature?: string;
  /** The body length + 8. */
  readonly declaredLength?: number;
  /** 4096 */
  readonly padTo?: number;
  /** 0x5a */
  readonly padByte?: number;
  /** Replaces the deflated stream. */
  readonly stream?: Uint8Array;
}

/** The bit fields and little-endian bytes that `BitReader` reads, written most significant bit first. */
class BitWriter {
  readonly #bytes: Array<number> = [];
  #current = 0;
  #used = 0;

  ub(width: number, value: number): void {
    for (let bit = width - 1; bit >= 0; bit--) {
      this.#current = (this.#current << 1) | (Math.floor(value / 2 ** bit) & 1);
      this.#used += 1;
      if (this.#used === 8) {
        this.#bytes.push(this.#current);
        this.#current = 0;
        this.#used = 0;
      }
    }
  }

  sb(width: number, value: number): void {
    this.ub(width, value < 0 ? 2 ** width + value : value);
  }

  align(): void {
    if (this.#used > 0) this.ub(8 - this.#used, 0);
  }

  u8(value: number): void {
    this.raw([value & 0xff]);
  }

  u16(value: number): void {
    this.raw(u16(value));
  }

  u32(value: number): void {
    this.raw(u32(value));
  }

  raw(bytes: Iterable<number>): void {
    this.align();
    append(this.#bytes, bytes);
  }

  /** NUL-terminated UTF-8. */
  string(text: string): void {
    this.raw(new TextEncoder().encode(text));
    this.u8(0);
  }

  /** A u8 length and that many bytes of UTF-8. */
  shortString(text: string): void {
    const bytes = new TextEncoder().encode(text);
    this.u8(bytes.length);
    this.raw(bytes);
  }

  rgba(rgba: FixtureRgba, alpha: boolean): void {
    this.raw(alpha ? rgba : rgba.slice(0, 3));
  }

  bytes(): Uint8Array {
    this.align();
    return Uint8Array.from(this.#bytes);
  }
}

/** The fewest bits of a signed field that hold every one of `values`, at least 1. */
function signedBits(...values: ReadonlyArray<number>): number {
  let bits = 1;
  while (values.some((value) => value < -(2 ** (bits - 1)) || value >= 2 ** (bits - 1))) bits++;
  return bits;
}

/** The fewest unsigned bits that hold `value`. */
function unsignedBits(value: number): number {
  let bits = 0;
  while (2 ** bits <= value) bits++;
  return bits;
}

function writeRect(writer: BitWriter, [xMin, yMin, xMax, yMax]: FixtureRect): void {
  const bits = signedBits(xMin, yMin, xMax, yMax);
  writer.align();
  writer.ub(5, bits);
  for (const value of [xMin, xMax, yMin, yMax]) writer.sb(bits, value);
  writer.align();
}

/** A MATRIX with no rotation: no scale for scale 1 on both axes, a translation width of 0 for no translation. */
function writeMatrix(writer: BitWriter, matrix: FixtureMatrix = {}): void {
  writer.align();
  const scale = Math.round((matrix.scale ?? 1) * 65536);
  const scaleY = Math.round((matrix.scaleY ?? matrix.scale ?? 1) * 65536);
  if (scale === 65536 && scaleY === 65536) {
    writer.ub(1, 0);
  } else {
    const bits = signedBits(scale, scaleY);
    writer.ub(1, 1);
    writer.ub(5, bits);
    writer.sb(bits, scale);
    writer.sb(bits, scaleY);
  }
  writer.ub(1, 0);
  const { tx = 0, ty = 0 } = matrix;
  if (tx === 0 && ty === 0) {
    writer.ub(5, 0);
  } else {
    const bits = signedBits(tx, ty);
    writer.ub(5, bits);
    writer.sb(bits, tx);
    writer.sb(bits, ty);
  }
  writer.align();
}

/** The records of a shape or glyph with the given index widths, then the end record. */
function writeRecords(
  writer: BitWriter,
  records: ReadonlyArray<FixtureShapeRecord>,
  fillBits: number,
  lineBits: number,
): void {
  writer.ub(4, fillBits);
  writer.ub(4, lineBits);
  for (const record of records) {
    switch (record.kind) {
      case "style": {
        const flags = [record.line, record.fill1, record.fill0, record.moveTo];
        writer.ub(2, 0); // a style change without new styles
        for (const field of flags) writer.ub(1, field === undefined ? 0 : 1);
        if (record.moveTo !== undefined) {
          const bits = signedBits(...record.moveTo);
          writer.ub(5, bits);
          writer.sb(bits, record.moveTo[0]);
          writer.sb(bits, record.moveTo[1]);
        }
        if (record.fill0 !== undefined) writer.ub(fillBits, record.fill0);
        if (record.fill1 !== undefined) writer.ub(fillBits, record.fill1);
        if (record.line !== undefined) writer.ub(lineBits, record.line);
        break;
      }
      case "line": {
        const bits = Math.max(2, signedBits(record.dx, record.dy));
        writer.ub(2, 0b11);
        writer.ub(4, bits - 2);
        if (record.dx !== 0 && record.dy !== 0) {
          writer.ub(1, 1);
          writer.sb(bits, record.dx);
          writer.sb(bits, record.dy);
        } else {
          writer.ub(1, 0);
          writer.ub(1, record.dx === 0 ? 1 : 0);
          writer.sb(bits, record.dx === 0 ? record.dy : record.dx);
        }
        break;
      }
      case "curve": {
        const values = [record.cdx, record.cdy, record.adx, record.ady];
        const bits = Math.max(2, signedBits(...values));
        writer.ub(2, 0b10);
        writer.ub(4, bits - 2);
        for (const value of values) writer.sb(bits, value);
        break;
      }
    }
  }
  writer.ub(6, 0);
  writer.align();
}

function shapeBody(shape: Extract<FixtureCharacter, { readonly kind: "shape" }>): Uint8Array {
  const writer = new BitWriter();
  const alpha = shape.version >= 3;
  writer.u16(shape.id);
  writeRect(writer, shape.bounds);
  if (shape.version === 4) {
    writeRect(writer, shape.edgeBounds ?? shape.bounds);
    writer.u8(0x01); // scaling strokes only
  }
  writer.u8(shape.fills.length);
  for (const fill of shape.fills) {
    if (fill.kind === "solid") {
      writer.u8(0x00);
      writer.rgba(fill.rgba, alpha);
    } else {
      writer.u8(0x41);
      writer.u16(fill.bitmapId);
      writeMatrix(writer, fill.matrix);
    }
  }
  writer.u8(shape.lines.length);
  for (const line of shape.lines) {
    writer.u16(line.width);
    if (shape.version === 4) {
      writer.ub(2, line.cap);
      writer.ub(2, line.join);
      writer.ub(10, 0); // has fill, no scales, hinting, reserved, no close
      writer.ub(2, line.cap);
      if (line.join === 2) writer.u16(Math.round((line.miterLimit ?? 0) * 256));
      writer.rgba(line.rgba, true);
    } else {
      writer.rgba(line.rgba, alpha);
    }
  }
  writer.align();
  writeRecords(
    writer,
    shape.records,
    unsignedBits(shape.fills.length),
    unsignedBits(shape.lines.length),
  );
  return writer.bytes();
}

/** A tag: the short header, or the long one when `long` is set or the body is 63 bytes or longer. */
function tag(code: number, body: Uint8Array, long = false): Uint8Array {
  const writer = new BitWriter();
  if (long || body.length >= LONG_TAG_LENGTH) {
    writer.u16((code << 6) | LONG_TAG_LENGTH);
    writer.u32(body.length);
  } else {
    writer.u16((code << 6) | body.length);
  }
  writer.raw(body);
  return writer.bytes();
}

const dropped = (body: Uint8Array, bytes = 0): Uint8Array => body.subarray(0, body.length - bytes);

function controlTag(control: FixtureControl): Uint8Array {
  const writer = new BitWriter();
  switch (control.kind) {
    case "show":
      return tag(TAG.showFrame, new Uint8Array(0));
    case "label":
      writer.string(control.name);
      return tag(TAG.frameLabel, writer.bytes());
    case "remove":
      writer.u16(control.depth);
      return tag(TAG.removeObject2, writer.bytes());
    case "place":
      break;
  }
  const { matrix, colourTransform, name, clipDepth, filters, blendMode } = control;
  const three = control.version === 3;
  writer.u8(
    (clipDepth === undefined ? 0 : PLACE.clipDepth) |
      (name === undefined ? 0 : PLACE.name) |
      (colourTransform === undefined ? 0 : PLACE.colourTransform) |
      (matrix === undefined ? 0 : PLACE.matrix) |
      PLACE.character,
  );
  if (three) {
    writer.u8(
      (blendMode === undefined ? 0 : PLACE3.blendMode) |
        (filters === undefined ? 0 : PLACE3.filterList),
    );
  }
  writer.u16(control.depth);
  writer.u16(control.charId);
  if (matrix !== undefined) writeMatrix(writer, matrix);
  if (colourTransform !== undefined) {
    const values = [...colourTransform.multiply, ...colourTransform.add];
    const bits = signedBits(...values);
    writer.ub(2, 0b11); // has add, has multiply
    writer.ub(4, bits);
    for (const value of values) writer.sb(bits, value);
    writer.align();
  }
  if (name !== undefined) writer.string(name);
  if (clipDepth !== undefined) writer.u16(clipDepth);
  if (three && filters !== undefined) {
    writer.u8(filters.length);
    for (const filter of filters) {
      writer.u8(FILTER.dropShadow);
      writer.raw(filter.rgba);
      for (const value of [filter.blurX, filter.blurY, filter.angle, filter.distance]) {
        writer.u32(Math.round(value * 65536) >>> 0);
      }
      writer.u16(Math.round(filter.strength * 256));
      writer.u8(0x20 | filter.passes); // composite source; not inner, no knockout
    }
  }
  if (three && blendMode !== undefined) writer.u8(blendMode);
  return tag(three ? TAG.placeObject3 : TAG.placeObject2, writer.bytes());
}

function fontBody(font: Extract<FixtureCharacter, { readonly kind: "font" }>): Uint8Array {
  const glyphs = font.glyphs.map(({ records }) => {
    const writer = new BitWriter();
    writeRecords(writer, records, 1, 0);
    return writer.bytes();
  });
  const writer = new BitWriter();
  writer.u16(font.id);
  writer.u8(FONT.hasLayout | FONT.wideCodes);
  writer.u8(0); // language
  writer.shortString(font.name);
  writer.u16(glyphs.length);
  // The offsets count from the start of the offset table, which ends with the code table's offset.
  let offset = (glyphs.length + 1) * 2;
  for (const glyph of glyphs) {
    writer.u16(offset);
    offset += glyph.length;
  }
  writer.u16(offset);
  for (const glyph of glyphs) writer.raw(glyph);
  for (const glyph of font.glyphs) writer.u16(glyph.code);
  writer.u16(font.ascent);
  writer.u16(font.descent);
  writer.u16(0); // leading
  for (const glyph of font.glyphs) writer.u16(glyph.advance & 0xffff);
  for (let glyph = 0; glyph < font.glyphs.length; glyph++) writeRect(writer, [0, 0, 0, 0]);
  writer.u16(0); // kerning count
  return writer.bytes();
}

function characterTag(character: FixtureCharacter): Uint8Array {
  const writer = new BitWriter();
  switch (character.kind) {
    case "shape": {
      const code = [...SHAPE_TAGS].find(([, version]) => version === character.version)?.[0] ?? 0;
      return tag(
        code,
        dropped(shapeBody(character), character.dropLastBytes),
        character.longHeader,
      );
    }
    case "sprite": {
      writer.u16(character.id);
      writer.u16(character.tags.filter((control) => control.kind === "show").length);
      const body = Buffer.concat([
        writer.bytes(),
        ...character.tags.map(controlTag),
        tag(TAG.end, new Uint8Array(0)),
      ]);
      return tag(TAG.defineSprite, dropped(body, character.dropLastBytes));
    }
    case "opaque":
      writer.u16(character.id);
      writer.raw(character.rest);
      return tag(character.code, writer.bytes());
    case "subImage":
      for (const value of [character.id, character.imageId, ...character.rect]) writer.u16(value);
      return tag(TAG.defineSubImage, writer.bytes());
    case "externalImage":
      writer.u32(character.id);
      writer.u16(character.format);
      writer.u16(character.width);
      writer.u16(character.height);
      writer.shortString(character.exportName);
      writer.shortString(character.fileName);
      return tag(TAG.defineExternalImage2, writer.bytes());
    case "editText":
      writer.u16(character.id);
      writeRect(writer, character.bounds);
      writer.u8(EDIT_TEXT.hasText | 0x20 | 0x08 | EDIT_TEXT.hasTextColour); // and Multiline, ReadOnly
      writer.u8(EDIT_TEXT.hasFontClass | EDIT_TEXT.hasLayout | 0x10 | 0x04 | 0x01); // and NoSelect, WasStatic, UseOutlines
      writer.string(character.fontClass);
      writer.u16(character.height);
      writer.raw(character.rgba);
      writer.u8(character.align ?? 0);
      writer.u16(0); // left margin
      writer.u16(0); // right margin
      writer.u16(0); // indent
      writer.u16(character.leading & 0xffff);
      writer.string(""); // variable name
      writer.string(character.text);
      return tag(TAG.defineEditText, writer.bytes());
    case "font":
      return tag(TAG.defineFont3, fontBody(character));
  }
}

/**
 * A SWF body: the frame RECT, the frame rate as 8.8, a frame count of 1, one
 * tag per character in the given order, then the DefineScalingGrid tags, SymbolClass, the root controls,
 * ShowFrame and End, by the writer rules of the plan task "Pin symbols from
 * the world map movie".
 */
export function writeMovie(movie: MovieFixture): Uint8Array {
  const header = new BitWriter();
  writeRect(header, movie.frame);
  header.u16(Math.round(movie.frameRate * 256));
  header.u16(1);
  const classes = new BitWriter();
  classes.u16(movie.symbols.length);
  for (const [id, name] of movie.symbols) {
    classes.u16(id);
    classes.string(name);
  }
  return Buffer.concat([
    header.bytes(),
    ...movie.characters.map(characterTag),
    ...(movie.scalingGrids ?? []).map(([id, grid]) => {
      const writer = new BitWriter();
      writer.u16(id);
      writeRect(writer, grid);
      return tag(TAG.defineScalingGrid, writer.bytes());
    }),
    tag(TAG.symbolClass, classes.bytes()),
    ...(movie.root ?? []).map(controlTag),
    tag(TAG.showFrame, new Uint8Array(0)),
    tag(TAG.end, new Uint8Array(0)),
  ]);
}

/**
 * The tail of a `CSwfResource` chunk: the u32 size (8 + the stream's length),
 * the signature, the version byte, the u32 declared length, the body padded
 * with `padByte` to a multiple of `padTo` and deflated at level 9, and four
 * zero bytes.
 */
export function writeSwfTail(body: Uint8Array, options: TailOptions = {}): Uint8Array {
  const {
    version = SWF_VERSIONS[0] ?? 0,
    signature = SWF_SIGNATURE,
    declaredLength = body.length + 8,
    padTo = 4096,
    padByte = 0x5a,
  } = options;
  const padded = new Uint8Array(Math.ceil(body.length / padTo) * padTo).fill(padByte);
  padded.set(body);
  const stream = options.stream ?? deflateSync(padded, { level: 9 });
  const writer = new BitWriter();
  writer.u32(8 + stream.length);
  writer.raw(new TextEncoder().encode(signature));
  writer.u8(version);
  writer.u32(declaredLength);
  writer.raw(stream);
  writer.u32(0);
  return writer.bytes();
}

export function movieChunk(
  linkageName: string,
  movie: MovieFixture,
  options?: TailOptions,
): FixtureChunk {
  return {
    className: "CSwfResource",
    properties: [prop("linkageName", "String", linkageName)],
    tail: writeSwfTail(writeMovie(movie), options),
  };
}

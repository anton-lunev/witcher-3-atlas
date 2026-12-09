import { inflateSync } from "node:zlib";
import { ByteReader } from "./bytes.ts";
import { type Cr2wChunk, type Resource, parseResource } from "./cr2w.ts";
import { decodeDxt1, decodeDxt5, dxt1Size, dxt5Size } from "./dxt.ts";
import { CorruptInput, MissingResource, UnsupportedVersion } from "./errors.ts";
import { chunkFields } from "./stored-fields.ts";
import { BitReader, type SwfShape, readGlyphShape, readShape } from "./swf-shapes.ts";

export const SWF_SIGNATURE = "CFX";
/**
 * The world map movie is SWF 12; the font movie and the interface movies are
 * SWF 15, with the same tags and layouts. The reader checks that every tag it
 * decodes ends at its length, in both versions.
 */
export const SWF_VERSIONS: ReadonlyArray<number> = [12, 15];

/**
 * The tag codes of `docs/data-sources.md`, section Flash movies and map pin
 * symbols, that the reader decodes; the fixture writer writes them.
 */
export const TAG = {
  end: 0,
  showFrame: 1,
  defineShape: 2,
  defineShape2: 22,
  placeObject2: 26,
  removeObject2: 28,
  defineShape3: 32,
  defineEditText: 37,
  defineSprite: 39,
  frameLabel: 43,
  placeObject3: 70,
  defineFont3: 75,
  symbolClass: 76,
  defineScalingGrid: 78,
  defineShape4: 83,
  defineSubImage: 1008,
  defineExternalImage2: 1009,
} as const;

/** The shape version of each shape tag. */
export const SHAPE_TAGS: ReadonlyMap<number, 1 | 2 | 3 | 4> = new Map([
  [TAG.defineShape, 1],
  [TAG.defineShape2, 2],
  [TAG.defineShape3, 3],
  [TAG.defineShape4, 4],
]);

/** Character tags the reader does not decode: it records their first u16 as an `other` character. */
export const OTHER_CHARACTER_TAGS: ReadonlyArray<number> = [
  6, 7, 10, 11, 14, 20, 21, 33, 34, 35, 36, 46, 48, 60, 84, 87, 90,
];

/** A tag length of this value in the short header means a u32 length follows. */
export const LONG_TAG_LENGTH = 63;

/** The bits of the first PlaceObject flag byte. */
export const PLACE = {
  move: 0x01,
  character: 0x02,
  matrix: 0x04,
  colourTransform: 0x08,
  ratio: 0x10,
  name: 0x20,
  clipDepth: 0x40,
  clipActions: 0x80,
} as const;

/** The bits of the second flag byte of PlaceObject3. */
export const PLACE3 = {
  filterList: 0x01,
  blendMode: 0x02,
  className: 0x08,
} as const;

/** The filter IDs of the PlaceObject3 filter list. */
export const FILTER = { dropShadow: 0, blur: 1, glow: 2 } as const;

/** The DefineEditText flags the reader uses: the first byte, then the second. */
export const EDIT_TEXT = {
  hasFont: 0x01,
  hasMaxLength: 0x02,
  hasTextColour: 0x04,
  hasText: 0x80,
  html: 0x02,
  hasLayout: 0x20,
  hasFontClass: 0x80,
} as const;

/** The DefineFont3 flags the reader uses. */
export const FONT = {
  bold: 0x01,
  italic: 0x02,
  wideCodes: 0x04,
  wideOffsets: 0x08,
  hasLayout: 0x80,
} as const;

/** The high half of a DefineExternalImage2 ID that sub-images refer to by its low half. */
export const EXTERNAL_IMAGE_HIGH = 0x9 << 16;

export type SwfRgba = readonly [number, number, number, number];
export interface SwfRect {
  readonly xMin: number;
  readonly yMin: number;
  readonly xMax: number;
  readonly yMax: number;
}
export interface SwfMatrix {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
  readonly tx: number;
  readonly ty: number;
}
export interface SwfColourTransform {
  /** Already divided by 256. */
  readonly multiply: readonly [number, number, number, number];
  readonly add: readonly [number, number, number, number];
}
export type SwfFilter =
  | {
      readonly type: "dropShadow" | "glow";
      readonly rgba: SwfRgba;
      readonly blurX: number;
      readonly blurY: number;
      /** 0 for a glow. */
      readonly angle: number;
      /** 0 for a glow. */
      readonly distance: number;
      readonly strength: number;
      readonly inner: boolean;
      readonly knockout: boolean;
      readonly passes: number;
    }
  | { readonly type: "other"; readonly filterId: number };
export interface SwfPlacement {
  readonly depth: number;
  readonly characterId: number;
  readonly matrix: SwfMatrix;
  readonly colourTransform?: SwfColourTransform;
  readonly clipDepth?: number;
  readonly name?: string;
  readonly filters?: ReadonlyArray<SwfFilter>;
}
export interface SwfFrame {
  readonly index: number;
  readonly label?: string;
  /** Sorted by depth. */
  readonly display: ReadonlyArray<SwfPlacement>;
}
export type SwfCharacter =
  | {
      readonly kind: "shape";
      readonly id: number;
      readonly version: 1 | 2 | 3 | 4;
      readonly bounds: SwfRect;
      /** The edge bounds of a version 4 shape; the bounds for the others. */
      readonly edgeBounds: SwfRect;
      readonly shape: SwfShape;
    }
  | { readonly kind: "sprite"; readonly id: number; readonly frames: ReadonlyArray<SwfFrame> }
  | {
      readonly kind: "subImage";
      readonly id: number;
      readonly imageId: number;
      readonly x1: number;
      readonly y1: number;
      readonly x2: number;
      readonly y2: number;
    }
  | {
      readonly kind: "text";
      readonly id: number;
      readonly bounds: SwfRect;
      readonly fontId?: number;
      readonly fontClass?: string;
      /** Twips. */
      readonly height: number;
      readonly rgba?: SwfRgba;
      /** 0 left, 1 right, 2 centre, 3 justify; 0 without a layout. */
      readonly align: number;
      readonly leftMargin: number;
      readonly indent: number;
      readonly html: boolean;
      readonly text: string;
    }
  | {
      readonly kind: "font";
      readonly id: number;
      readonly name: string;
      readonly bold: boolean;
      readonly italic: boolean;
      /** Glyph units, 20480 per em. */
      readonly ascent: number;
      readonly glyphs: ReadonlyArray<{
        readonly code: number;
        readonly advance: number;
        readonly shape: SwfShape;
      }>;
    }
  | { readonly kind: "other"; readonly id: number; readonly code: number };
export interface SwfExternalImage {
  readonly id: number;
  readonly fileName: string;
  readonly width: number;
  readonly height: number;
}
export interface SwfMovie {
  readonly file: string;
  readonly version: number;
  readonly frame: SwfRect;
  readonly frameRate: number;
  readonly frameCount: number;
  readonly characters: ReadonlyMap<number, SwfCharacter>;
  /** SymbolClass name → character id. */
  readonly classes: ReadonlyMap<string, number>;
  /** DefineExternalImage2 by its u32 id. */
  readonly externalImages: ReadonlyMap<number, SwfExternalImage>;
  /** DefineScalingGrid: a sprite's nine-slice grid, in its own twips, by the sprite's id. */
  readonly scalingGrids: ReadonlyMap<number, SwfRect>;
  /** The movie's own timeline, by the display list rules of a sprite's frames. */
  readonly root: ReadonlyArray<SwfFrame>;
}
export interface SwfTexture {
  readonly linkageName: string;
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array;
}

const latin1 = new TextDecoder("latin1");

/**
 * The movie in the tail of a `CSwfResource` chunk, by the layout of
 * `docs/data-sources.md`, section Flash movies, part Container: the size, the
 * signature, the version and the declared length, then one zlib stream whose
 * first `declared length − 8` bytes are the body. Offsets count from the start
 * of the tail. The accepted versions are `SWF_VERSIONS`.
 */
export function readSwfTail(
  tail: Uint8Array,
  file: string,
): { readonly version: number; readonly body: Uint8Array } {
  const reader = new ByteReader(tail, file);
  const size = reader.u32();
  const signature = latin1.decode(reader.bytes(SWF_SIGNATURE.length));
  const version = reader.u8();
  const declared = reader.u32();
  if (signature !== SWF_SIGNATURE) {
    throw new UnsupportedVersion({
      file,
      found: `signature ${signature}`,
      supported: `signature ${SWF_SIGNATURE}`,
    });
  }
  if (!SWF_VERSIONS.includes(version)) {
    throw new UnsupportedVersion({
      file,
      found: `SWF ${version}`,
      supported: `SWF ${SWF_VERSIONS.join(", ")}`,
    });
  }
  if (4 + size > tail.length) {
    reader.fail(`the size ${size} runs past the ${tail.length}-byte tail`, 0);
  }
  let inflated: Uint8Array;
  try {
    inflated = inflateSync(tail.subarray(12, 4 + size));
  } catch (error) {
    return reader.fail(
      `zlib stream: ${error instanceof Error ? error.message : String(error)}`,
      12,
    );
  }
  // The declared length counts the 8-byte header too: the signature, the version and itself.
  if (declared < 8) {
    reader.fail(`declares ${declared} bytes, fewer than the 8 of the header`, 8);
  }
  const length = declared - 8;
  if (inflated.length < length) {
    reader.fail(`declares ${declared} bytes; the stream holds ${inflated.length + 8}`, 8);
  }
  return { version, body: new Uint8Array(inflated.buffer, inflated.byteOffset, length) };
}

/** One tag of a tag list: its code, where its header starts, and its body. */
interface Tag {
  readonly code: number;
  readonly at: number;
  readonly start: number;
  readonly end: number;
}

/**
 * The tags of the list in `[start, end)` of `body` up to its End tag, which
 * is not passed on; returns the offset after the End tag. A header may use the
 * short or the long form.
 */
function forEachTag(
  body: Uint8Array,
  file: string,
  start: number,
  end: number,
  visit: (tag: Tag) => void,
): number {
  let at = start;
  for (;;) {
    if (at >= end) {
      throw new CorruptInput({ file, offset: end, reason: "no End tag" });
    }
    const header = new BitReader(body, file, at, end);
    const word = header.u16();
    const code = word >> 6;
    const short = word & LONG_TAG_LENGTH;
    const length = short === LONG_TAG_LENGTH ? header.u32() : short;
    const tagEnd = header.offset + length;
    if (tagEnd > end) {
      throw new CorruptInput({ file, offset: at, reason: `tag ${code} runs past ${end}` });
    }
    if (code === TAG.end) {
      return tagEnd;
    }
    visit({ code, at, start: header.offset, end: tagEnd });
    at = tagEnd;
  }
}

/** A reader over the body of `tag`. */
const tagReader = (body: Uint8Array, file: string, tag: Tag): BitReader =>
  new BitReader(body, file, tag.start, tag.end);

/** Throws unless the decoding of `tag` stopped at `end`, by default where `reader` is, exactly at the tag's end. */
function decodedExactly(reader: BitReader, tag: Tag, end = reader.offset): void {
  if (end !== tag.end) {
    reader.fail(
      `tag ${tag.code}: decoded ${end - tag.start} of ${tag.end - tag.start} bytes`,
      tag.at,
    );
  }
}

/** Reads one PlaceObject3 filter; an ID other than DropShadow and Glow is read to its length and kept as `other`. */
function readFilter(reader: BitReader): SwfFilter {
  const filterId = reader.u8();
  const fixed = () => reader.u32() / 65536;
  const signedFixed = () => reader.s32() / 65536;
  switch (filterId) {
    case FILTER.dropShadow:
    case FILTER.glow: {
      const rgba = reader.rgba();
      const blurX = fixed();
      const blurY = fixed();
      const shadow = filterId === FILTER.dropShadow;
      const angle = shadow ? signedFixed() : 0;
      const distance = shadow ? signedFixed() : 0;
      const strength = reader.s16() / 256;
      const flags = reader.u8();
      return {
        type: shadow ? "dropShadow" : "glow",
        rgba,
        blurX,
        blurY,
        angle,
        distance,
        strength,
        inner: (flags & 0x80) !== 0,
        knockout: (flags & 0x40) !== 0,
        passes: flags & 0x1f,
      };
    }
    case 1: // Blur
      reader.bytes(9);
      break;
    case 3: // Bevel
      reader.bytes(27);
      break;
    case 4: // GradientGlow
    case 7: {
      // GradientBevel
      const colours = reader.u8();
      reader.bytes(colours * 5 + 19);
      break;
    }
    case 5: {
      // Convolution
      const columns = reader.u8();
      const rows = reader.u8();
      reader.bytes(8 + columns * rows * 4 + 5);
      break;
    }
    case 6: // ColorMatrix
      reader.bytes(80);
      break;
    default:
      return reader.fail(`filter ${filterId}`, reader.offset - 1);
  }
  return { type: "other", filterId };
}

/** What a PlaceObject2 or PlaceObject3 changes at its depth. */
interface PlaceChange {
  readonly move: boolean;
  readonly depth: number;
  readonly fields: Omit<Partial<SwfPlacement>, "depth">;
}

/** A PlaceObject2 or PlaceObject3 up to its filter list; what follows is skipped by the tag length. */
function readPlace(reader: BitReader, code: number): PlaceChange {
  const flags = reader.u8();
  const flags3 = code === TAG.placeObject3 ? reader.u8() : 0;
  const depth = reader.u16();
  const has = (bit: number) => (flags & bit) !== 0;
  // Only on HasClassName: the world map movie has PlaceObject3 tags with HasImage and
  // HasCharacter set and no class name, where the specification would read one.
  if ((flags3 & PLACE3.className) !== 0) {
    reader.string();
  }
  const characterId = has(PLACE.character) ? reader.u16() : undefined;
  const matrix = has(PLACE.matrix) ? reader.matrix() : undefined;
  const colourTransform = has(PLACE.colourTransform) ? reader.colourTransform() : undefined;
  if (has(PLACE.ratio)) reader.u16();
  const name = has(PLACE.name) ? reader.string() : undefined;
  const clipDepth = has(PLACE.clipDepth) ? reader.u16() : undefined;
  const filters =
    (flags3 & PLACE3.filterList) !== 0
      ? Array.from({ length: reader.u8() }, () => readFilter(reader))
      : undefined;
  return {
    move: has(PLACE.move),
    depth,
    fields: {
      ...(characterId === undefined ? {} : { characterId }),
      ...(matrix === undefined ? {} : { matrix }),
      ...(colourTransform === undefined ? {} : { colourTransform }),
      ...(name === undefined ? {} : { name }),
      ...(clipDepth === undefined ? {} : { clipDepth }),
      ...(filters === undefined ? {} : { filters }),
    },
  };
}

export const IDENTITY: SwfMatrix = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };

/**
 * The frames of one timeline, a sprite's or the movie's own, built from its
 * control tags by the display list rules of the data sources section:
 * `control` applies a tag; it ignores a tag that is not a control tag.
 */
function timeline(
  body: Uint8Array,
  file: string,
): { readonly frames: ReadonlyArray<SwfFrame>; readonly control: (tag: Tag) => void } {
  const display = new Map<number, SwfPlacement>();
  const frames: Array<SwfFrame> = [];
  let label: string | undefined;
  const control = (tag: Tag): void => {
    const reader = tagReader(body, file, tag);
    switch (tag.code) {
      case TAG.placeObject2:
      case TAG.placeObject3: {
        const { move, depth, fields } = readPlace(reader, tag.code);
        const placed = display.get(depth);
        if (move !== (placed !== undefined)) {
          reader.fail(
            move ? `moves the empty depth ${depth}` : `places on the occupied depth ${depth}`,
            tag.at,
          );
        }
        if (placed !== undefined) {
          display.set(depth, { ...placed, ...fields });
        } else if (fields.characterId === undefined) {
          reader.fail(`places no character at depth ${depth}`, tag.at);
        } else {
          display.set(depth, {
            matrix: IDENTITY,
            ...fields,
            depth,
            characterId: fields.characterId,
          });
        }
        break;
      }
      case TAG.removeObject2:
        display.delete(reader.u16());
        decodedExactly(reader, tag);
        break;
      case TAG.frameLabel:
        label = reader.string();
        // An optional anchor byte may follow the name.
        if (reader.offset !== tag.end) reader.u8();
        decodedExactly(reader, tag);
        break;
      case TAG.showFrame:
        decodedExactly(reader, tag);
        frames.push({
          index: frames.length,
          ...(label === undefined ? {} : { label }),
          display: [...display.values()].toSorted((a, b) => a.depth - b.depth),
        });
        label = undefined;
        break;
    }
  };
  return { frames, control };
}

/** The frames of a DefineSprite whose tag list is `[start, end)`. */
function readSpriteFrames(
  body: Uint8Array,
  file: string,
  start: number,
  end: number,
): { readonly frames: ReadonlyArray<SwfFrame>; readonly end: number } {
  const sprite = timeline(body, file);
  const listEnd = forEachTag(body, file, start, end, sprite.control);
  return { frames: sprite.frames, end: listEnd };
}

/** DefineEditText as a `text` character. */
function readEditText(reader: BitReader, id: number): SwfCharacter {
  const bounds = reader.rect();
  const flags = reader.u8();
  const flags2 = reader.u8();
  const fontId = (flags & EDIT_TEXT.hasFont) !== 0 ? reader.u16() : undefined;
  const fontClass = (flags2 & EDIT_TEXT.hasFontClass) !== 0 ? reader.string() : undefined;
  const height = fontId !== undefined || fontClass !== undefined ? reader.u16() : 0;
  const rgba = (flags & EDIT_TEXT.hasTextColour) !== 0 ? reader.rgba() : undefined;
  if ((flags & EDIT_TEXT.hasMaxLength) !== 0) reader.u16();
  let [align, leftMargin, indent] = [0, 0, 0];
  if ((flags2 & EDIT_TEXT.hasLayout) !== 0) {
    align = reader.u8();
    leftMargin = reader.u16();
    reader.u16(); // right margin
    indent = reader.u16();
    reader.s16(); // leading
  }
  reader.string(); // variable name
  const text = (flags & EDIT_TEXT.hasText) !== 0 ? reader.string() : "";
  return {
    kind: "text",
    id,
    bounds,
    ...(fontId === undefined ? {} : { fontId }),
    ...(fontClass === undefined ? {} : { fontClass }),
    height,
    ...(rgba === undefined ? {} : { rgba }),
    align,
    leftMargin,
    indent,
    html: (flags2 & EDIT_TEXT.html) !== 0,
    text,
  };
}

/** DefineFont3 as a `font` character; the layout's bounds and kerning tables are read past, to the tag's end. */
function readFont(body: Uint8Array, file: string, tag: Tag, reader: BitReader, id: number) {
  const flags = reader.u8();
  reader.u8(); // language
  const name = reader.shortString();
  const count = reader.u16();
  const tableAt = reader.offset;
  const offset = (flags & FONT.wideOffsets) !== 0 ? () => reader.u32() : () => reader.u16();
  const offsets = Array.from({ length: count }, offset);
  const codeTable = offset();
  const shapes = offsets.map((start, index) =>
    readGlyphShape(
      new BitReader(body, file, tableAt + start, tableAt + (offsets[index + 1] ?? codeTable)),
    ),
  );
  const codes = new BitReader(body, file, tableAt + codeTable, tag.end);
  const code = (flags & FONT.wideCodes) !== 0 ? () => codes.u16() : () => codes.u8();
  const glyphCodes = Array.from({ length: count }, code);
  let ascent = 0;
  let advances: ReadonlyArray<number> = glyphCodes.map(() => 0);
  if ((flags & FONT.hasLayout) !== 0) {
    ascent = codes.u16();
    codes.u16(); // descent
    codes.s16(); // leading
    advances = Array.from({ length: count }, () => codes.s16());
    for (let glyph = 0; glyph < count; glyph++) codes.rect();
    // KERNINGRECORD: two codes as wide as the code table's, and an s16 adjustment.
    const kernings = codes.u16();
    for (let kerning = 0; kerning < kernings; kerning++) {
      code();
      code();
      codes.s16();
    }
  }
  decodedExactly(codes, tag);
  return {
    kind: "font",
    id,
    name,
    bold: (flags & FONT.bold) !== 0,
    italic: (flags & FONT.italic) !== 0,
    ascent,
    glyphs: shapes.map((shape, index) => ({
      code: glyphCodes[index] ?? 0,
      advance: advances[index] ?? 0,
      shape,
    })),
  } as const;
}

/**
 * Reads the header and the tags of a SWF body, by `docs/data-sources.md`,
 * section Flash movies and map pin symbols, and the SWF File Format
 * Specification v19 for DefineEditText and DefineFont3. Every offset counts
 * from the start of `body`.
 */
export function parseMovie(body: Uint8Array, version: number, file: string): SwfMovie {
  const header = new BitReader(body, file, 0, body.length);
  const frame = header.rect();
  const frameRate = header.u16() / 256;
  const frameCount = header.u16();
  const characters = new Map<number, SwfCharacter>();
  const classes = new Map<string, number>();
  const externalImages = new Map<number, SwfExternalImage>();
  const scalingGrids = new Map<number, SwfRect>();
  const root = timeline(body, file);
  const define = (character: SwfCharacter, at: number): void => {
    if (characters.has(character.id)) {
      throw new CorruptInput({ file, offset: at, reason: `character ${character.id} again` });
    }
    characters.set(character.id, character);
  };

  forEachTag(body, file, header.offset, body.length, (tag) => {
    const reader = tagReader(body, file, tag);
    const shapeVersion = SHAPE_TAGS.get(tag.code);
    if (shapeVersion !== undefined) {
      const id = reader.u16();
      const bounds = reader.rect();
      const edgeBounds = shapeVersion === 4 ? reader.rect() : bounds;
      if (shapeVersion === 4) reader.u8();
      const shape = readShape(reader, shapeVersion);
      decodedExactly(reader, tag);
      define({ kind: "shape", id, version: shapeVersion, bounds, edgeBounds, shape }, tag.at);
      return;
    }
    if (OTHER_CHARACTER_TAGS.includes(tag.code)) {
      define({ kind: "other", id: reader.u16(), code: tag.code }, tag.at);
      return;
    }
    switch (tag.code) {
      case TAG.defineSprite: {
        const id = reader.u16();
        reader.u16(); // frame count
        const sprite = readSpriteFrames(body, file, reader.offset, tag.end);
        decodedExactly(reader, tag, sprite.end);
        define({ kind: "sprite", id, frames: sprite.frames }, tag.at);
        break;
      }
      case TAG.symbolClass: {
        const count = reader.u16();
        for (let entry = 0; entry < count; entry++) {
          const id = reader.u16();
          classes.set(reader.string(), id);
        }
        decodedExactly(reader, tag);
        break;
      }
      case TAG.defineEditText: {
        const text = readEditText(reader, reader.u16());
        decodedExactly(reader, tag);
        define(text, tag.at);
        break;
      }
      case TAG.defineFont3:
        define(readFont(body, file, tag, reader, reader.u16()), tag.at);
        break;
      case TAG.defineSubImage: {
        const [id, imageId, x1, y1, x2, y2] = Array.from({ length: 6 }, () => reader.u16());
        decodedExactly(reader, tag);
        define(
          {
            kind: "subImage",
            id: id ?? 0,
            imageId: imageId ?? 0,
            x1: x1 ?? 0,
            y1: y1 ?? 0,
            x2: x2 ?? 0,
            y2: y2 ?? 0,
          },
          tag.at,
        );
        break;
      }
      case TAG.defineScalingGrid: {
        const id = reader.u16();
        scalingGrids.set(id, reader.rect());
        decodedExactly(reader, tag);
        break;
      }
      case TAG.defineExternalImage2: {
        const id = reader.u32();
        reader.u16(); // bitmap format
        const width = reader.u16();
        const height = reader.u16();
        reader.shortString(); // export name
        const fileName = reader.shortString();
        decodedExactly(reader, tag);
        externalImages.set(id, { id, fileName, width, height });
        break;
      }
      default:
        root.control(tag);
    }
  });
  return {
    file,
    version,
    frame,
    frameRate,
    frameCount,
    characters,
    classes,
    externalImages,
    scalingGrids,
    root: root.frames,
  };
}

/** The chunk of class `CSwfResource` of `resource`; a missing resource named `file` when it has none. */
export function swfChunk(resource: Resource, file: string): Cr2wChunk {
  const chunk = resource.chunks.find((each) => each.className === "CSwfResource");
  if (chunk === undefined) {
    throw new MissingResource({ depotPath: file });
  }
  return chunk;
}

/** The movie of a parsed `.redswf` resource named `file`: the tail of its `CSwfResource` chunk, read with `readSwfTail` and `parseMovie`. */
export function swfMovieOf(resource: Resource, file: string): SwfMovie {
  const { version, body } = readSwfTail(swfChunk(resource, file).tail, file);
  return parseMovie(body, version, `${file}:movie`);
}

/** `swfMovieOf` the `.redswf` resource in `bytes`. */
export const readSwfResource = (bytes: Uint8Array, file: string): SwfMovie =>
  swfMovieOf(parseResource(bytes, file), file);

const DECODERS: ReadonlyMap<
  string,
  {
    readonly size: (width: number, height: number) => number;
    readonly decode: (data: Uint8Array, width: number, height: number) => Uint8Array;
  }
> = new Map([
  ["TCM_DXTAlpha", { size: dxt5Size, decode: decodeDxt5 }],
  ["TCM_DXTNoAlpha", { size: dxt1Size, decode: decodeDxt1 }],
]);

/**
 * The textures of every `CSwfTexture` chunk of a parsed `.redswf` resource
 * named `file` by their linkage name. The chunk's tail is a u32 that is not
 * read, the mip count, and per mip five u32 (width, height, pitch, size, one
 * more) and `size` bytes. The sizes and the tail are checked here; mip 0 is
 * decoded to RGBA when `rgba` is first read.
 */
export function swfTexturesOf(resource: Resource, file: string): ReadonlyMap<string, SwfTexture> {
  const textures = new Map<string, SwfTexture>();
  for (const chunk of resource.chunks.filter((each) => each.className === "CSwfTexture")) {
    const fields = chunkFields(resource, chunk);
    const linkageName = fields.required("linkageName", fields.string);
    const width = fields.required("width", fields.number);
    const height = fields.required("height", fields.number);
    const compression = fields.required("compression", fields.string);
    const decoder = DECODERS.get(compression);
    if (decoder === undefined) {
      throw new UnsupportedVersion({
        file,
        found: `texture ${compression}`,
        supported: [...DECODERS.keys()].join(", "),
      });
    }
    // Annotated, so that a call to `fail`, which returns never, narrows `mip0` below.
    const reader: ByteReader = new ByteReader(chunk.tail, file);
    reader.u32();
    const mips = reader.u32();
    let mip0: Uint8Array | undefined;
    for (let mip = 0; mip < mips; mip++) {
      const at = reader.offset;
      const [mipWidth, mipHeight] = [reader.u32(), reader.u32()];
      reader.u32(); // pitch
      const size = reader.u32();
      reader.u32();
      const data = reader.bytes(size);
      if (mip === 0) {
        if (mipWidth !== width || mipHeight !== height || size < decoder.size(width, height)) {
          reader.fail(
            `chunk ${chunk.index}: mip 0 is ${mipWidth} × ${mipHeight} in ${size} bytes for a ${width} × ${height} texture`,
            at,
          );
        }
        mip0 = data;
      }
    }
    if (reader.offset !== chunk.tail.length || mip0 === undefined) {
      reader.fail(
        `chunk ${chunk.index}: the tail holds ${chunk.tail.length - reader.offset} bytes after ${mips} mips`,
        chunk.tail.length,
      );
    }
    const data = mip0;
    let decoded: Uint8Array | undefined;
    textures.set(linkageName, {
      linkageName,
      width,
      height,
      get rgba() {
        return (decoded ??= decoder.decode(data, width, height));
      },
    });
  }
  return textures;
}

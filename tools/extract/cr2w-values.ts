import { ByteReader } from "./bytes.ts";
import { CorruptInput } from "./errors.ts";

/**
 * A stored value that was not decoded: its type name, a view of its stored
 * bytes, and why it was kept as bytes.
 */
export class RawValue {
  readonly type: string;
  readonly raw: Uint8Array;
  readonly #reason: string;

  constructor(type: string, raw: Uint8Array, reason: string) {
    this.type = type;
    this.raw = raw;
    this.#reason = reason;
  }

  get reason(): string {
    return this.#reason;
  }
}

/** One code point per byte: names, paths and single-byte strings are stored in an undetermined code page. */
export function singleByteText(view: Uint8Array): string {
  return Buffer.from(view.buffer, view.byteOffset, view.byteLength).toString("latin1");
}

// A property's name index, type index and size.
const PROPERTY_HEADER = 8;

/**
 * How deeply structs, arrays and variants may nest, counting the chunk's own
 * property list as the first level. The game's resources nest a few levels;
 * a value nested deeper is kept as a `RawValue`, so damaged input cannot
 * overflow the stack.
 */
export const CR2W_MAX_DEPTH = 64;
const TOO_DEEP = `values are nested deeper than ${CR2W_MAX_DEPTH} levels`;

/** The bits of a transform's flags byte, in the order its parts are stored. */
export const CR2W_TRANSFORM_POSITION = 1;
export const CR2W_TRANSFORM_ROTATION = 2;
export const CR2W_TRANSFORM_SCALE = 4;

/** The forms of a type name that wrap another type, which the reader and the fixture writer share. */
export type TypeForm =
  /** `array:A,B,T`, with no fixed count; `static:N,T` and `[N]T`, with the count `N`. */
  | { readonly kind: "array"; readonly element: string; readonly count: number | undefined }
  /** `handle:T`, `ptr:T` and `#T`. */
  | { readonly kind: "handle" }
  /** `soft:T`. */
  | { readonly kind: "soft" }
  | { readonly kind: "other" };

const ARRAY = /^array:\d+,\d+,(.+)$/;
const STATIC_ARRAY = /^static:(\d+),(.+)$/;
const BRACKET_ARRAY = /^\[(\d+)\](.+)$/;

export function typeForm(type: string): TypeForm {
  const element = ARRAY.exec(type)?.[1];
  if (element !== undefined) {
    return { kind: "array", element, count: undefined };
  }
  const [, count, fixedElement] = STATIC_ARRAY.exec(type) ?? BRACKET_ARRAY.exec(type) ?? [];
  if (count !== undefined && fixedElement !== undefined) {
    return { kind: "array", element: fixedElement, count: Number(count) };
  }
  if (type.startsWith("handle:") || type.startsWith("ptr:") || type.startsWith("#")) {
    return { kind: "handle" };
  }
  return type.startsWith("soft:") ? { kind: "soft" } : { kind: "other" };
}

/** The name at `index` of `names`, which was read at `at`; `what` names the index in the error. */
export function nameAt(
  names: ReadonlyArray<string>,
  reader: ByteReader,
  index: number,
  at: number,
  what = "name index",
): string {
  return (
    names[index] ?? reader.fail(`${what} ${index} is not one of the ${names.length} names`, at)
  );
}

type Read = (reader: ByteReader) => unknown;

/**
 * How the values of one type name are read: a reader, or "named" for an enum,
 * a bit field or a struct, which only the bytes tell apart.
 */
type ValueType = Read | "named";

type NamedKind = "enum" | "bitField" | "struct";

/** The value is kept as a `RawValue`, through the failure it raises. */
const keepRaw: Read = (reader) => reader.fail("the layout of this type is not decoded");

const readBool: Read = (reader) => {
  const start = reader.offset;
  const byte = reader.u8();
  if (byte > 1) {
    reader.fail(`Bool ${byte} is neither 0 nor 1`, start);
  }
  return byte === 1;
};

// Two upper-case hex digits per byte value.
const HEX = Array.from({ length: 256 }, (_, byte) =>
  byte.toString(16).toUpperCase().padStart(2, "0"),
);

/** Four little-endian u32s, each as eight hex digits, joined by `-`. */
const readGuid = (reader: ByteReader): string => {
  const bytes = reader.bytes(16);
  let text = "";
  for (let group = 0; group < 16; group += 4) {
    text +=
      (group === 0 ? "" : "-") +
      HEX[bytes[group + 3] ?? 0] +
      HEX[bytes[group + 2] ?? 0] +
      HEX[bytes[group + 1] ?? 0] +
      HEX[bytes[group] ?? 0];
  }
  return text;
};

const readXyz = (reader: ByteReader): { x: number; y: number; z: number } => ({
  x: reader.f32(),
  y: reader.f32(),
  z: reader.f32(),
});

const TRANSFORM_FLAGS = CR2W_TRANSFORM_POSITION | CR2W_TRANSFORM_ROTATION | CR2W_TRANSFORM_SCALE;

/** A flags byte, then the parts it names: a position, a rotation and a scale. */
const transformReader =
  (readRotation: Read): Read =>
  (reader) => {
    const start = reader.offset;
    const flags = reader.u8();
    if ((flags & ~TRANSFORM_FLAGS) !== 0) {
      reader.fail(`transform flags ${flags} have a bit above bit 2`, start);
    }
    return {
      ...((flags & CR2W_TRANSFORM_POSITION) !== 0 && { position: readXyz(reader) }),
      ...((flags & CR2W_TRANSFORM_ROTATION) !== 0 && { rotation: readRotation(reader) }),
      ...((flags & CR2W_TRANSFORM_SCALE) !== 0 && { scale: readXyz(reader) }),
    };
  };

/** A variable-length count of 0 with the sign flag set, which a `TagList` can store for no tags. */
const SIGNED_EMPTY_COUNT = 0x80;

const readString: Read = (reader) => {
  const { value: length, sign } = reader.varInt();
  if (sign) {
    return singleByteText(reader.bytes(length));
  }
  const units = reader.bytes(length * 2);
  return Buffer.from(units.buffer, units.byteOffset, units.byteLength).toString("utf16le");
};

const readEntityHandle: Read = (reader) => {
  const start = reader.offset;
  const kind = reader.u8();
  switch (kind) {
    case 0:
      return null;
    case 1: {
      const guid = readGuid(reader);
      reader.bytes(16);
      return { guid };
    }
    case 2:
      reader.u8();
      return { guid: readGuid(reader) };
    default:
      return reader.fail(`entity handle kind ${kind} is not 0, 1 or 2`, start);
  }
};

const readDataBuffer: Read = (reader) => reader.bytes(reader.u32());

/** The types that decode without the resource's names, imports or chunks. */
const READERS: ReadonlyMap<string, Read> = new Map<string, Read>([
  ["Bool", readBool],
  ["Int8", (reader) => reader.i8()],
  ["Uint8", (reader) => reader.u8()],
  ["Int16", (reader) => reader.i16()],
  ["Uint16", (reader) => reader.u16()],
  ["Int32", (reader) => reader.i32()],
  ["Uint32", (reader) => reader.u32()],
  ["Int64", (reader) => reader.bigInt64()],
  ["Uint64", (reader) => reader.bigUint64()],
  ["Float", (reader) => reader.f32()],
  ["Double", (reader) => reader.f64()],
  ["SMeshTypeResourceLODLevel", (reader) => reader.f32()],
  ["String", readString],
  ["LocalizedString", (reader) => ({ stringId: reader.u32() })],
  ["CGUID", readGuid],
  ["IdTag", (reader) => ({ dynamic: reader.u8() !== 0, guid: readGuid(reader) })],
  ["EntityHandle", readEntityHandle],
  [
    "EngineTransform",
    // Euler angles stored in the order roll, pitch, yaw.
    transformReader((reader) => ({ roll: reader.f32(), pitch: reader.f32(), yaw: reader.f32() })),
  ],
  [
    "EngineQsTransform",
    // A quaternion.
    transformReader((reader) => ({
      x: reader.f32(),
      y: reader.f32(),
      z: reader.f32(),
      w: reader.f32(),
    })),
  ],
  ["DeferredDataBuffer", (reader) => ({ buffer: reader.u16() })],
  ["DataBuffer", readDataBuffer],
  ["SharedDataBuffer", readDataBuffer],
  // Not decoded, or not confirmed in this build.
  ["CDateTime", keepRaw],
  ["StringAnsi", keepRaw],
  ["CPhysicalCollision", keepRaw],
  ["SAppearanceAttachment", keepRaw],
]);

/** The key a property is stored under: a second one of the same name is `<name>#2`, a third `<name>#3`. */
function propertyKey(properties: Readonly<Record<string, unknown>>, name: string): string {
  if (!Object.hasOwn(properties, name)) {
    return name;
  }
  let number = 2;
  while (Object.hasOwn(properties, `${name}#${number}`)) {
    number++;
  }
  return `${name}#${number}`;
}

/** An even number of bytes, at least four, ending in a u16 of 0 with no zero u16 before it. */
function isBitField(bytes: Uint8Array): boolean {
  if (bytes.length < 4 || bytes.length % 2 !== 0) {
    return false;
  }
  for (let at = 0; at < bytes.length; at += 2) {
    const zero = bytes[at] === 0 && bytes[at + 1] === 0;
    if (zero !== (at === bytes.length - 2)) {
      return false;
    }
  }
  return true;
}

/**
 * Decodes the values of one resource, the encodings of
 * `docs/data-sources.md`, section Pin resources, part Value encodings. It
 * describes each type name once, and remembers for each named type whether it
 * was found to be an enum, a bit field or a struct, for the rest of the
 * resource.
 */
export class Values {
  readonly #names: ReadonlyArray<string>;
  readonly #imports: ReadonlyArray<{ readonly path: string; readonly className: string }>;
  readonly #chunkCount: number;
  readonly #types = new Map<string, ValueType>();
  readonly #named = new Map<string, NamedKind>();
  // The types in `#named`, in the order they were added, so a discarded attempt can forget what it added.
  readonly #learned: Array<string> = [];
  #depth = 0;

  constructor(resource: {
    readonly names: ReadonlyArray<string>;
    readonly imports: ReadonlyArray<{ readonly path: string; readonly className: string }>;
    readonly chunkCount: number;
  }) {
    this.#names = resource.names;
    this.#imports = resource.imports;
    this.#chunkCount = resource.chunkCount;
  }

  /**
   * A chunk's data: a struct value, then a tail of class-specific bytes. Data
   * that does not start with `00`, such as `CClipMapCookedData`, is all tail.
   * A damaged property list is corrupt input at the property. `reader` is
   * over the chunk's data alone, from its start.
   */
  chunk(reader: ByteReader): { properties: Readonly<Record<string, unknown>>; tail: Uint8Array } {
    const isList = reader.length > 0 && reader.u8() === 0;
    reader.seek(0);
    const properties = isList ? this.#struct(reader) : {};
    return { properties, tail: reader.bytes(reader.length - reader.offset) };
  }

  /**
   * Reads properties from the reader's offset up to the ending zero. A
   * damaged list is corrupt input at the property; a value that fails to
   * decode is kept as a `RawValue`.
   */
  #properties(reader: ByteReader): Readonly<Record<string, unknown>> {
    const properties: Record<string, unknown> = {};
    for (;;) {
      const at = reader.offset;
      if (reader.length - at < 2) {
        reader.fail("the property list reaches the end without its ending zero", at);
      }
      const nameIndex = reader.u16();
      if (nameIndex === 0) {
        return properties;
      }
      if (reader.length - at < PROPERTY_HEADER) {
        reader.fail("the property's header passes the end", at);
      }
      const typeIndex = reader.u16();
      const size = reader.u32();
      const name = nameAt(this.#names, reader, nameIndex, at);
      const type = nameAt(this.#names, reader, typeIndex, at, "type index");
      // The size counts its own four bytes.
      if (size < 4 || at + 4 + size > reader.length) {
        reader.fail(`${name}: size ${size} is below 4 or passes the end at ${reader.length}`, at);
      }
      const key = propertyKey(properties, name);
      const value = this.#sized(type, reader.part(reader.offset, size - 4));
      reader.seek(reader.offset + size - 4);
      if (key === "__proto__") {
        // Assigning would set the prototype; defining keeps it a property.
        Object.defineProperty(properties, key, {
          value,
          enumerable: true,
          writable: true,
          configurable: true,
        });
      } else {
        properties[key] = value;
      }
    }
  }

  /**
   * A value with a known size, a property or a variant payload, over all of
   * `reader`: what does not decode to exactly its bytes stays raw.
   */
  #sized(type: string, reader: ByteReader): unknown {
    try {
      const described = this.#describe(type);
      const value = described === "named" ? this.#namedSized(type, reader) : described(reader);
      if (reader.offset !== reader.length) {
        reader.fail(`${type} decodes to ${reader.offset} of its ${reader.length} bytes`);
      }
      return value;
    } catch (error) {
      if (error instanceof CorruptInput) {
        reader.seek(0);
        return new RawValue(type, reader.bytes(reader.length), error.reason);
      }
      throw error;
    }
  }

  #describe(type: string): ValueType {
    let described = this.#types.get(type);
    if (described === undefined) {
      described = this.#build(type);
      this.#types.set(type, described);
    }
    return described;
  }

  #build(type: string): ValueType {
    const plain = READERS.get(type);
    if (plain !== undefined) {
      return plain;
    }
    switch (type) {
      case "CName":
        return (reader) => this.#name(reader);
      case "TagList":
        return (reader) => {
          // 1,089 of the 126,874 entities placed in the layers of novigrad store `tags` as the
          // single byte 0x80, a count of 0 with the sign flag; no other signed count occurs in the 34,627 layers.
          // That byte alone is the empty list; any other signed count stays corrupt input.
          const start = reader.offset;
          if (reader.u8() === SIGNED_EMPTY_COUNT) {
            return [];
          }
          reader.seek(start);
          const tags: Array<string> = [];
          for (let count = reader.count(); count > 0; count--) {
            tags.push(this.#name(reader));
          }
          return tags;
        };
      case "CVariant":
        return (reader) => this.#variant(reader);
    }
    const form = typeForm(type);
    switch (form.kind) {
      case "array":
        return (reader) => this.#array(form.element, reader, form.count);
      case "handle":
        return (reader) => this.#handle(reader);
      case "soft":
        return (reader) => this.#soft(reader);
      case "other":
        return "named";
    }
  }

  /** A name index, read as the name. */
  #name(reader: ByteReader): string {
    const start = reader.offset;
    return nameAt(this.#names, reader, reader.u16(), start);
  }

  /** Name indices up to a zero. */
  #bitField(reader: ByteReader): Array<string> {
    const names: Array<string> = [];
    for (;;) {
      const start = reader.offset;
      const index = reader.u16();
      if (index === 0) {
        return names;
      }
      names.push(nameAt(this.#names, reader, index, start));
    }
  }

  /** A `00`, then a property list. */
  #struct(reader: ByteReader): Readonly<Record<string, unknown>> {
    const start = reader.offset;
    if (reader.u8() !== 0) {
      reader.fail("a struct does not start with 00", start);
    }
    return this.#nested(reader, () => this.#properties(reader));
  }

  /** What `read` returns, one level deeper; past `CR2W_MAX_DEPTH` levels, corrupt input at the reader's offset. */
  #nested<T>(reader: ByteReader, read: () => T): T {
    if (this.#depth >= CR2W_MAX_DEPTH) {
      reader.fail(TOO_DEEP);
    }
    this.#depth++;
    try {
      return read();
    } finally {
      this.#depth--;
    }
  }

  #remember(type: string, kind: NamedKind): void {
    if (!this.#named.has(type)) {
      this.#named.set(type, kind);
      this.#learned.push(type);
    }
  }

  /** Forgets the named types remembered since `#learned` had `mark` entries. */
  #forgetSince(mark: number): void {
    for (const type of this.#learned.splice(mark)) {
      this.#named.delete(type);
    }
  }

  /** A named type whose size is known: all of `reader`'s bytes decide what it is. */
  #namedSized(type: string, reader: ByteReader): unknown {
    const bytes = reader.bytes(reader.length);
    reader.seek(0);
    if (bytes.length === 2) {
      const index = reader.u16();
      // Index 0 is an empty bit field.
      if (index === 0) {
        return [];
      }
      const value = nameAt(this.#names, reader, index, 0);
      this.#remember(type, "enum");
      return value;
    }
    if (bytes[0] === 0) {
      // A struct attempt that is thrown away must not leave what its values taught about other types.
      const mark = this.#learned.length;
      let tooDeep: CorruptInput | undefined;
      try {
        const value = this.#struct(reader);
        if (reader.offset === reader.length) {
          this.#remember(type, "struct");
          return value;
        }
      } catch (error) {
        if (!(error instanceof CorruptInput)) {
          throw error;
        }
        if (error.reason === TOO_DEEP) {
          tooDeep = error;
        }
      }
      this.#forgetSince(mark);
      // Nesting too deep is no reason to try another kind; the value stays raw for that reason.
      if (tooDeep !== undefined) {
        throw tooDeep;
      }
      reader.seek(0);
    }
    if (isBitField(bytes)) {
      const value = this.#bitField(reader);
      this.#remember(type, "bitField");
      return value;
    }
    return reader.fail(
      `${type}: ${bytes.length} bytes are not an enum, a bit field or a struct`,
      0,
    );
  }

  /** A named type inside an array, which has no size of its own. */
  #namedElement(type: string, reader: ByteReader): unknown {
    const kind = this.#named.get(type);
    if (kind === "enum") {
      return this.#name(reader);
    }
    if (kind === "struct" || this.#looksLikeStruct(reader)) {
      return this.#struct(reader);
    }
    return kind === "bitField" ? this.#bitField(reader) : this.#name(reader);
  }

  /**
   * A `00`, then either the ending zero or the header of a property: a name
   * index, the index of a non-empty type name and a size of at least 4 that fits.
   */
  #looksLikeStruct(reader: ByteReader): boolean {
    const start = reader.offset;
    const left = reader.length - start;
    if (left < 3 || reader.u8() !== 0) {
      reader.seek(start);
      return false;
    }
    const nameIndex = reader.u16();
    let looks = nameIndex === 0;
    if (!looks && left >= 1 + PROPERTY_HEADER) {
      const type = this.#names[reader.u16()];
      const size = reader.u32();
      looks =
        nameIndex < this.#names.length &&
        type !== undefined &&
        type !== "" &&
        size >= 4 &&
        start + 1 + 4 + size <= reader.length;
    }
    reader.seek(start);
    return looks;
  }

  /** A u32 count, which `expected` fixes for `static:N,T` and `[N]T`, then the elements. */
  #array(element: string, reader: ByteReader, expected: number | undefined): unknown {
    const start = reader.offset;
    const count = reader.u32();
    if (expected !== undefined && count !== expected) {
      reader.fail(`${count} elements where the type fixes ${expected}`, start);
    }
    if (element === "Uint8") {
      return reader.bytes(count);
    }
    if (element === "Int8") {
      const bytes = reader.bytes(count);
      return new Int8Array(bytes.buffer, bytes.byteOffset, bytes.length);
    }
    const described = this.#describe(element);
    // Two bytes per element of a named type are enum values.
    if (described === "named" && count > 0 && reader.length - reader.offset === 2 * count) {
      this.#remember(element, "enum");
    }
    // Every element takes at least one byte, so a damaged count fails at the end of the value.
    return this.#nested(reader, () => {
      const values: Array<unknown> = [];
      for (let index = 0; index < count; index++) {
        values.push(
          described === "named" ? this.#namedElement(element, reader) : described(reader),
        );
      }
      return values;
    });
  }

  /** A type index, a size that counts itself, then a value of that type. */
  #variant(reader: ByteReader): unknown {
    const start = reader.offset;
    const typeIndex = reader.u16();
    const size = reader.u32();
    if (size < 4) {
      reader.fail(`variant size ${size} is below 4`, start);
    }
    const payload = reader.part(reader.offset, size - 4);
    reader.seek(reader.offset + size - 4);
    if (typeIndex === 0) {
      return null;
    }
    const variantType = nameAt(this.#names, reader, typeIndex, start, "variant type index");
    return { variantType, value: this.#nested(reader, () => this.#sized(variantType, payload)) };
  }

  /** 0 for none, a chunk index plus one, or minus an import index plus one. */
  #handle(reader: ByteReader): unknown {
    const start = reader.offset;
    const value = reader.i32();
    if (value === 0) {
      return null;
    }
    if (value > 0) {
      if (value > this.#chunkCount) {
        reader.fail(`chunk reference ${value} is above the ${this.#chunkCount} chunks`, start);
      }
      return { chunk: value - 1 };
    }
    return this.#importReference(reader, -value - 1, start);
  }

  /** 0 for none, otherwise an import index plus one. */
  #soft(reader: ByteReader): unknown {
    const start = reader.offset;
    const value = reader.u16();
    return value === 0 ? null : this.#importReference(reader, value - 1, start);
  }

  #importReference(
    reader: ByteReader,
    index: number,
    start: number,
  ): { import: string; className: string } {
    const target =
      this.#imports[index] ??
      reader.fail(`import ${index} is not one of the ${this.#imports.length} imports`, start);
    return { import: target.path, className: target.className };
  }
}

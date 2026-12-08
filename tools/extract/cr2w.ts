import { ByteReader } from "./bytes.ts";
import { CorruptInput, UnsupportedVersion } from "./errors.ts";

/** One export of a resource: a class instance with its stored properties. */
export interface Cr2wChunk {
  readonly index: number;
  readonly className: string;
  /** A chunk index, `-1` for none. */
  readonly parent: number;
  readonly properties: Readonly<Record<string, unknown>>;
  /** The number of bytes after the property list; they are not decoded. */
  readonly tailLength: number;
}

/** Another resource this one refers to, with its depot path in forward slashes. */
export interface Cr2wImport {
  readonly path: string;
  readonly className: string;
  readonly flags: number;
}

/** One decoded `CR2W` resource. */
export interface Resource {
  readonly file: string;
  readonly names: ReadonlyArray<string>;
  readonly imports: ReadonlyArray<Cr2wImport>;
  readonly chunks: ReadonlyArray<Cr2wChunk>;
}

/** The layout values of `docs/data-sources.md`, section Pin resources, part Container layout; the fixture writer uses them too. */
export const CR2W_MAGIC = "CR2W";
export const CR2W_VERSION = 164;
export const CR2W_FILE_SIZE_FIELD = 24;
export const CR2W_TABLE_HEADERS_AT = 40;
export const CR2W_TABLE_HEADER = 12;
export const CR2W_TABLES_AT = 160;
export const CR2W_NAME_RECORD = 8;
export const CR2W_IMPORT_RECORD = 8;
export const CR2W_PROPERTY_RECORD = 16;
export const CR2W_EXPORT_RECORD = 24;
const BUFFER_RECORD = 24;
const EMBEDDED_RECORD = 24;
// A property's name index, type index and size.
const PROPERTY_HEADER = 8;

/**
 * Decodes a `CR2W` resource of version 164, the layout of
 * `docs/data-sources.md`, section Pin resources, parts Container layout and
 * Value encodings. Bytes after the header's file size are ignored, and CRCs
 * and name hashes are not checked: `Bundle.read` has already checked the
 * CRC-32 of the whole resource. A value that fails to decode is kept as
 * `{ type, raw }`; a damaged table, record or property list is corrupt input.
 */
export function parseResource(bytes: Uint8Array, file: string): Resource {
  if (bytes.length < CR2W_TABLES_AT) {
    throw new CorruptInput({
      file,
      offset: 0,
      reason: `${bytes.length} bytes is shorter than the ${CR2W_TABLES_AT}-byte header and table headers`,
    });
  }
  const header = new ByteReader(bytes, file);
  header.magic(CR2W_MAGIC, "a CR2W resource");
  const version = header.u32();
  if (version !== CR2W_VERSION) {
    throw new UnsupportedVersion({ file, found: String(version), supported: String(CR2W_VERSION) });
  }
  header.seek(CR2W_FILE_SIZE_FIELD);
  const fileSize = header.u32();
  if (fileSize > bytes.length) {
    header.fail(
      `the header records ${fileSize} bytes but ${bytes.length} are given`,
      CR2W_FILE_SIZE_FIELD,
    );
  }

  // In table order, so that the first damaged table is the one reported.
  // Tables 3, 5 and 6 are only checked: no reader needs their records.
  const table = (index: number, recordSize: number): { offset: number; count: number } => {
    const field = CR2W_TABLE_HEADERS_AT + index * CR2W_TABLE_HEADER;
    header.seek(field);
    const offset = header.u32();
    const count = header.u32();
    if (count > 0 && offset + count * recordSize > fileSize) {
      header.fail(
        `table ${index}: ${count} records of ${recordSize} bytes at ${offset} pass the file size ${fileSize}`,
        field,
      );
    }
    return { offset, count };
  };
  const tables = {
    strings: table(0, 1),
    names: table(1, CR2W_NAME_RECORD),
    imports: table(2, CR2W_IMPORT_RECORD),
    properties: table(3, CR2W_PROPERTY_RECORD),
    exports: table(4, CR2W_EXPORT_RECORD),
    buffers: table(5, BUFFER_RECORD),
    embedded: table(6, EMBEDDED_RECORD),
  };

  // More bytes can follow the resource, such as a layer's appended layer info.
  const body = new ByteReader(bytes.subarray(0, fileSize), file);
  const strings = bytes.subarray(
    tables.strings.offset,
    tables.strings.offset + tables.strings.count,
  );
  const stringAt = (record: number, offset: number): string => {
    const end = offset < strings.length ? strings.indexOf(0, offset) : -1;
    if (end === -1) {
      return body.fail(
        `string offset ${offset} is not a string in the ${strings.length}-byte strings table`,
        record,
      );
    }
    return singleByteText(strings.subarray(offset, end));
  };

  const names: Array<string> = [];
  for (let index = 0; index < tables.names.count; index++) {
    const record = tables.names.offset + index * CR2W_NAME_RECORD;
    body.seek(record);
    names.push(stringAt(record, body.u32()));
  }
  const nameAt = (record: number, index: number): string =>
    names[index] ??
    body.fail(`name index ${index} is not one of the ${names.length} names`, record);

  const imports: Array<Cr2wImport> = [];
  for (let index = 0; index < tables.imports.count; index++) {
    const record = tables.imports.offset + index * CR2W_IMPORT_RECORD;
    body.seek(record);
    const path = stringAt(record, body.u32()).replaceAll("\\", "/");
    const className = nameAt(record, body.u16());
    imports.push({ path, className, flags: body.u16() });
  }

  const exports: Array<{ className: string; parent: number; data: Uint8Array }> = [];
  for (let index = 0; index < tables.exports.count; index++) {
    const record = tables.exports.offset + index * CR2W_EXPORT_RECORD;
    body.seek(record);
    const className = nameAt(record, body.u16());
    body.u16(); // object flags
    const parent = body.u32();
    const size = body.u32();
    const offset = body.u32();
    if (parent > tables.exports.count) {
      body.fail(`parent ${parent} is above the ${tables.exports.count} chunks`, record);
    }
    if (offset + size > fileSize) {
      body.fail(`${size} bytes at ${offset} pass the file size ${fileSize}`, record);
    }
    // The stored parent is 1-based with 0 for none.
    exports.push({ className, parent: parent - 1, data: bytes.subarray(offset, offset + size) });
  }

  const values = new Values(bytes, file, names, imports, exports.length);
  const chunks = exports.map(({ className, parent, data }, index): Cr2wChunk => {
    // Such as `CClipMapCookedData`, whose data is its own binary layout.
    if (data[0] !== 0) {
      return { index, className, parent, properties: {}, tailLength: data.length };
    }
    const reader = values.readerOf(data);
    reader.seek(1);
    const properties = values.properties(reader);
    return { index, className, parent, properties, tailLength: reader.length - reader.offset };
  });
  return { file, names, imports, chunks };
}

/** True for a plain object: the form of every decoded struct, class and engine value. */
export function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** A stored `Vector` in lower case, with a component that is not stored as 0. */
export function vectorOf(
  value: unknown,
): { readonly x: number; readonly y: number; readonly z: number } | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const { X: x = 0, Y: y = 0, Z: z = 0 } = value;
  return typeof x === "number" && typeof y === "number" && typeof z === "number"
    ? { x, y, z }
    : undefined;
}

/** One code point per byte: names, paths and single-byte strings are stored in an undetermined code page. */
function singleByteText(view: Uint8Array): string {
  return Buffer.from(view.buffer, view.byteOffset, view.byteLength).toString("latin1");
}

type Read = (reader: ByteReader) => unknown;

/**
 * How the values of one type name are read. A named type is an enum, a bit
 * field or a struct, which only the bytes tell apart. A raw type is kept as its
 * stored bytes.
 */
type ValueType =
  | { readonly kind: "read"; readonly read: Read }
  | { readonly kind: "named" }
  | { readonly kind: "raw" };

type NamedKind = "enum" | "bitField" | "struct";

const NAMED: ValueType = { kind: "named" };
const RAW: ValueType = { kind: "raw" };

/** Types whose layout is not decoded, or not confirmed in this build. */
const RAW_TYPES: ReadonlySet<string> = new Set([
  "CDateTime",
  "StringAnsi",
  "CPhysicalCollision",
  "SAppearanceAttachment",
]);

const readBool: Read = (reader) => {
  const start = reader.offset;
  const byte = reader.u8();
  if (byte > 1) {
    reader.fail(`Bool ${byte} is neither 0 nor 1`, start);
  }
  return byte === 1;
};

const readGuid = (reader: ByteReader): string =>
  [reader.u32(), reader.u32(), reader.u32(), reader.u32()]
    .map((part) => part.toString(16).toUpperCase().padStart(8, "0"))
    .join("-");

const readXyz = (reader: ByteReader): { x: number; y: number; z: number } => ({
  x: reader.f32(),
  y: reader.f32(),
  z: reader.f32(),
});

/** A flags byte, then the parts it names: bit 0 a position, bit 1 a rotation, bit 2 a scale. */
const transformReader =
  (readRotation: Read): Read =>
  (reader) => {
    const start = reader.offset;
    const flags = reader.u8();
    if (flags > 0b111) {
      reader.fail(`transform flags ${flags} have a bit above bit 2`, start);
    }
    return {
      ...((flags & 1) !== 0 && { position: readXyz(reader) }),
      ...((flags & 2) !== 0 && { rotation: readRotation(reader) }),
      ...((flags & 4) !== 0 && { scale: readXyz(reader) }),
    };
  };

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
]);

const ARRAY = /^array:\d+,\d+,(.+)$/;
const STATIC_ARRAY = /^static:(\d+),(.+)$/;
const BRACKET_ARRAY = /^\[(\d+)\](.+)$/;

/** The key a property is stored under: a second one of the same name is `<name>#2`, a third `<name>#3`. */
function propertyKey(properties: ReadonlyMap<string, unknown>, name: string): string {
  if (!properties.has(name)) {
    return name;
  }
  let number = 2;
  while (properties.has(`${name}#${number}`)) {
    number++;
  }
  return `${name}#${number}`;
}

/**
 * Decodes the values of one resource. It describes each type name once, and
 * remembers for each named type whether it was found to be an enum, a bit field
 * or a struct, for the rest of the resource.
 */
class Values {
  readonly #bytes: Uint8Array;
  readonly #file: string;
  readonly #names: ReadonlyArray<string>;
  readonly #imports: ReadonlyArray<Cr2wImport>;
  readonly #chunkCount: number;
  readonly #types = new Map<string, ValueType>();
  readonly #named = new Map<string, NamedKind>();

  constructor(
    bytes: Uint8Array,
    file: string,
    names: ReadonlyArray<string>,
    imports: ReadonlyArray<Cr2wImport>,
    chunkCount: number,
  ) {
    this.#bytes = bytes;
    this.#file = file;
    this.#names = names;
    this.#imports = imports;
    this.#chunkCount = chunkCount;
  }

  /** A reader over `view`, a part of the resource, whose errors name file offsets. */
  readerOf(view: Uint8Array): ByteReader {
    return new ByteReader(view, this.#file, 0, view.byteOffset - this.#bytes.byteOffset);
  }

  /**
   * Reads properties from the reader's offset up to the ending zero. A
   * damaged list is corrupt input at the property; a value that fails to
   * decode is kept as `{ type, raw }`.
   */
  properties(reader: ByteReader): Readonly<Record<string, unknown>> {
    const properties = new Map<string, unknown>();
    for (;;) {
      const at = reader.offset;
      if (reader.length - at < 2) {
        reader.fail("the property list reaches the end without its ending zero", at);
      }
      const nameIndex = reader.u16();
      if (nameIndex === 0) {
        // `fromEntries` defines each key, so a property named `__proto__` stays a property.
        return Object.fromEntries(properties);
      }
      if (reader.length - at < PROPERTY_HEADER) {
        reader.fail("the property's header passes the end", at);
      }
      const typeIndex = reader.u16();
      const size = reader.u32();
      const name = this.#names[nameIndex];
      const type = this.#names[typeIndex];
      if (name === undefined || type === undefined) {
        return reader.fail(
          `name index ${nameIndex} or type index ${typeIndex} is not one of the ${this.#names.length} names`,
          at,
        );
      }
      // The size counts its own four bytes.
      if (size < 4 || at + 4 + size > reader.length) {
        reader.fail(`${name}: size ${size} is below 4 or passes the end at ${reader.length}`, at);
      }
      properties.set(propertyKey(properties, name), this.#sized(type, reader.bytes(size - 4)));
    }
  }

  /** A value with a known size, a property or a variant payload: what does not decode to exactly `bytes` stays raw. */
  #sized(type: string, bytes: Uint8Array): unknown {
    try {
      const described = this.#describe(type);
      if (described.kind === "raw") {
        return { type, raw: bytes };
      }
      const reader = this.readerOf(bytes);
      const value =
        described.kind === "named" ? this.#namedSized(type, bytes, reader) : described.read(reader);
      if (reader.offset !== reader.length) {
        reader.fail(`${type} decodes to ${reader.offset} of its ${reader.length} bytes`);
      }
      return value;
    } catch (error) {
      if (error instanceof CorruptInput) {
        return { type, raw: bytes };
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
    const read = (reader: Read): ValueType => ({ kind: "read", read: reader });
    const plain = READERS.get(type);
    if (plain !== undefined) {
      return read(plain);
    }
    if (RAW_TYPES.has(type)) {
      return RAW;
    }
    switch (type) {
      case "CName":
        return read((reader) => this.#name(reader));
      case "TagList":
        return read((reader) => {
          const tags: Array<string> = [];
          for (let count = reader.count(); count > 0; count--) {
            tags.push(this.#name(reader));
          }
          return tags;
        });
      case "CVariant":
        return read((reader) => this.#variant(reader));
    }
    const element = ARRAY.exec(type)?.[1];
    if (element !== undefined) {
      return read((reader) => this.#array(element, reader, undefined));
    }
    const [, count, fixedElement] = STATIC_ARRAY.exec(type) ?? BRACKET_ARRAY.exec(type) ?? [];
    if (count !== undefined && fixedElement !== undefined) {
      return read((reader) => this.#array(fixedElement, reader, Number(count)));
    }
    if (type.startsWith("handle:") || type.startsWith("ptr:") || type.startsWith("#")) {
      return read((reader) => this.#handle(reader));
    }
    if (type.startsWith("soft:")) {
      return read((reader) => this.#soft(reader));
    }
    return NAMED;
  }

  /** A name index, read as the name. */
  #name(reader: ByteReader): string {
    const start = reader.offset;
    return this.#nameAt(reader, reader.u16(), start);
  }

  /** The name at `index`, which was read at `start`. */
  #nameAt(reader: ByteReader, index: number, start: number): string {
    return (
      this.#names[index] ??
      reader.fail(`name index ${index} is not one of the ${this.#names.length} names`, start)
    );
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
      names.push(this.#nameAt(reader, index, start));
    }
  }

  #struct(reader: ByteReader): Readonly<Record<string, unknown>> {
    const start = reader.offset;
    if (reader.u8() !== 0) {
      reader.fail("a struct does not start with 00", start);
    }
    return this.properties(reader);
  }

  #remember(type: string, kind: NamedKind): void {
    if (!this.#named.has(type)) {
      this.#named.set(type, kind);
    }
  }

  /** A named type whose size is known: `bytes`, which `reader` reads from the start, decide what it is. */
  #namedSized(type: string, bytes: Uint8Array, reader: ByteReader): unknown {
    if (bytes.length === 2) {
      const index = reader.u16();
      // Index 0 is an empty bit field.
      if (index === 0) {
        return [];
      }
      const value = this.#nameAt(reader, index, 0);
      this.#remember(type, "enum");
      return value;
    }
    if (bytes[0] === 0) {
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
    if (described.kind === "raw") {
      return count === 0
        ? []
        : reader.fail(`${element} has no size of its own to be read as an array element`, start);
    }
    if (
      described.kind === "named" &&
      !this.#named.has(element) &&
      count > 0 &&
      reader.length - reader.offset === 2 * count
    ) {
      this.#named.set(element, "enum");
    }
    // Every element takes at least one byte, so a damaged count fails at the end of the value.
    const values: Array<unknown> = [];
    for (let index = 0; index < count; index++) {
      values.push(
        described.kind === "named" ? this.#namedElement(element, reader) : described.read(reader),
      );
    }
    return values;
  }

  /** A type index, a size that counts itself, then a value of that type. */
  #variant(reader: ByteReader): unknown {
    const start = reader.offset;
    const typeIndex = reader.u16();
    const size = reader.u32();
    if (size < 4) {
      reader.fail(`variant size ${size} is below 4`, start);
    }
    const payload = reader.bytes(size - 4);
    if (typeIndex === 0) {
      return null;
    }
    const variantType =
      this.#names[typeIndex] ??
      reader.fail(
        `variant type index ${typeIndex} is not one of the ${this.#names.length} names`,
        start,
      );
    return { variantType, value: this.#sized(variantType, payload) };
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

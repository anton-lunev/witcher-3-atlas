import { inspect } from "node:util";
import { crc32 } from "node:zlib";
import {
  CR2W_TRANSFORM_POSITION,
  CR2W_TRANSFORM_ROTATION,
  CR2W_TRANSFORM_SCALE,
  typeForm,
} from "../extract/cr2w-values.ts";
import {
  CR2W_EXPORT_RECORD,
  CR2W_FILE_SIZE_FIELD,
  CR2W_IMPORT_RECORD,
  CR2W_MAGIC,
  CR2W_NAME_RECORD,
  CR2W_PROPERTY_RECORD,
  CR2W_TABLE_HEADER,
  CR2W_TABLE_HEADERS_AT,
  CR2W_TABLES_AT,
  CR2W_VERSION,
} from "../extract/cr2w.ts";
import { append, encodeVarInt, f32, scalar, u16, u32 } from "./encode.ts";

/** A property value; how it is written follows from the property's type name. */
export type FixtureValue =
  | boolean
  | number
  | bigint
  | string
  | null
  | ReadonlyArray<FixtureValue>
  | { readonly chunk: number }
  | { readonly import: number }
  | { readonly stringId: number }
  | { readonly struct: ReadonlyArray<FixtureProperty> }
  | { readonly transform: FixtureTransform }
  | { readonly variant: { readonly type: string; readonly value: FixtureValue } }
  | { readonly raw: Uint8Array };

export interface FixtureTransform {
  readonly position?: { readonly x: number; readonly y: number; readonly z: number };
  readonly rotation?: { readonly roll: number; readonly pitch: number; readonly yaw: number };
  readonly scale?: { readonly x: number; readonly y: number; readonly z: number };
}

export interface FixtureProperty {
  readonly name: string;
  readonly type: string;
  readonly value: FixtureValue;
}

export interface FixtureChunk {
  readonly className: string;
  /** A chunk index. */
  readonly parent?: number;
  readonly properties: ReadonlyArray<FixtureProperty>;
  readonly tail?: Uint8Array;
  /** A property list after the raw tail, without the leading zero, as a scene script's parameters. */
  readonly tailProperties?: ReadonlyArray<FixtureProperty>;
  /** A scene section's events after the raw tail (docs/data-sources.md, Quest givers). */
  readonly sceneEvents?: ReadonlyArray<{
    readonly className: string;
    readonly properties: ReadonlyArray<FixtureProperty>;
  }>;
}

export interface FixtureImport {
  /** A depot path in forward slashes. */
  readonly path: string;
  readonly className: string;
  readonly flags: number;
}

export interface ResourceFixture {
  readonly chunks: ReadonlyArray<FixtureChunk>;
  readonly imports?: ReadonlyArray<FixtureImport>;
  /** Written into the header only; the layout is always that of version 164. */
  readonly version?: number;
}

export const templateImport = (path: string): FixtureImport => ({
  path,
  className: "CEntityTemplate",
  flags: 0,
});

export const struct = (properties: ReadonlyArray<FixtureProperty>): FixtureValue => ({
  struct: properties,
});

export function prop(name: string, type: string, value: FixtureValue): FixtureProperty {
  return { name, type, value };
}

/** The property as a list of one, or no property when `value` is `undefined`: spread into a property list. */
export function optionalProp(
  name: string,
  type: string,
  value: FixtureValue | undefined,
): ReadonlyArray<FixtureProperty> {
  return value === undefined ? [] : [prop(name, type, value)];
}

/** A `Vector` struct with all four components stored. */
export function vector(x: number, y: number, z: number, w = 1): FixtureValue {
  return {
    struct: [
      prop("X", "Float", x),
      prop("Y", "Float", y),
      prop("Z", "Float", z),
      prop("W", "Float", w),
    ],
  };
}

const BUFFER_SIZE_FIELD = 28;
const CRC_FIELD = 32;
// The field the reference calls a chunk count; it is 6 in every resource of the game.
const UNKNOWN_FIELD = 36;
const UNKNOWN_VALUE = 6;
const CRC_PLACEHOLDER = 0xdeadbeef;
const OBJECT_FLAGS = 0x2000;
const FNV_OFFSET_BASIS = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

/** FNV-1a 32 over each byte as a signed char, then over the terminating NUL. */
function nameHash(bytes: Uint8Array): number {
  let hash = FNV_OFFSET_BASIS;
  for (const byte of [...bytes, 0]) {
    hash = Math.imul(hash ^ ((byte << 24) >> 24), FNV_PRIME) >>> 0;
  }
  return hash;
}

/** True when a UTF-16 code unit is above 0xFF, which includes both halves of a surrogate pair. */
function aboveOneByte(text: string): boolean {
  for (let index = 0; index < text.length; index++) {
    if (text.charCodeAt(index) > 0xff) {
      return true;
    }
  }
  return false;
}

/** One byte per code point; a code point above U+00FF is a fixture mistake. */
function singleByte(text: string): Uint8Array {
  if (aboveOneByte(text)) {
    throw new Error(`${JSON.stringify(text)} has a character above U+00FF`);
  }
  return Uint8Array.from(Buffer.from(text, "latin1"));
}

interface NumberType<T> {
  readonly encode: (value: T) => Array<number>;
  /** The smallest and largest value of an integer type; a float type takes any number. */
  readonly range?: readonly [T, T];
}

const NUMBERS: ReadonlyMap<string, NumberType<number>> = new Map<string, NumberType<number>>([
  [
    "Int8",
    { encode: (value) => scalar(1, (view) => view.setInt8(0, value)), range: [-0x80, 0x7f] },
  ],
  ["Uint8", { encode: (value) => scalar(1, (view) => view.setUint8(0, value)), range: [0, 0xff] }],
  [
    "Int16",
    {
      encode: (value) => scalar(2, (view) => view.setInt16(0, value, true)),
      range: [-0x8000, 0x7fff],
    },
  ],
  ["Uint16", { encode: u16, range: [0, 0xffff] }],
  [
    "Int32",
    {
      encode: (value) => scalar(4, (view) => view.setInt32(0, value, true)),
      range: [-0x8000_0000, 0x7fff_ffff],
    },
  ],
  ["Uint32", { encode: u32, range: [0, 0xffff_ffff] }],
  ["Float", { encode: f32 }],
  ["Double", { encode: (value) => scalar(8, (view) => view.setFloat64(0, value, true)) }],
]);

const BIGINTS: ReadonlyMap<string, NumberType<bigint>> = new Map<string, NumberType<bigint>>([
  [
    "Int64",
    {
      encode: (value) => scalar(8, (view) => view.setBigInt64(0, value, true)),
      range: [-(2n ** 63n), 2n ** 63n - 1n],
    },
  ],
  [
    "Uint64",
    {
      encode: (value) => scalar(8, (view) => view.setBigUint64(0, value, true)),
      range: [0n, 2n ** 64n - 1n],
    },
  ],
]);

/** True when `value` is in `range`, and an integer when the range is a number range. */
function fits<T extends number | bigint>(value: T, range: readonly [T, T] | undefined): boolean {
  if (range === undefined) {
    return true;
  }
  return (
    (typeof value === "bigint" || Number.isInteger(value)) && value >= range[0] && value <= range[1]
  );
}

/** True when `index` is an index of a list of `count` items. */
const isIndex = (index: number, count: number): boolean =>
  Number.isInteger(index) && index >= 0 && index < count;

const MAX_NAMES = 0x1_0000;

const GUID = /^([0-9A-F]{8})-([0-9A-F]{8})-([0-9A-F]{8})-([0-9A-F]{8})$/;

const isList = (value: FixtureValue): value is ReadonlyArray<FixtureValue> => Array.isArray(value);
const isStrings = (value: FixtureValue): value is ReadonlyArray<string> =>
  isList(value) && value.every((item) => typeof item === "string");

/** A `String`: single-byte when every character fits one byte, otherwise UTF-16LE. */
function encodeString(text: string): Array<number> {
  return aboveOneByte(text)
    ? [...encodeVarInt(text.length), ...Buffer.from(text, "utf16le")]
    : [...encodeVarInt(text.length, true), ...singleByte(text)];
}

/**
 * Writes the values of one fixture: the names table fills in order of first
 * use as values are written, references are checked against the chunks and
 * imports, and integers against the range of their type. A value that does not
 * fit is a fixture mistake, a plain `Error`.
 */
class ValueWriter {
  readonly names: Array<string> = [""];
  readonly #indices = new Map<string, number>([["", 0]]);
  readonly #chunkCount: number;
  readonly #importCount: number;

  constructor(chunkCount: number, importCount: number) {
    this.#chunkCount = chunkCount;
    this.#importCount = importCount;
  }

  name(text: string): number {
    let index = this.#indices.get(text);
    if (index === undefined) {
      index = this.names.length;
      if (index === MAX_NAMES) {
        throw new Error(`${JSON.stringify(text)} would be name ${index}, past what a u16 indexes`);
      }
      this.names.push(text);
      this.#indices.set(text, index);
    }
    return index;
  }

  /** Each property's header and value, then the zero that ends the list. */
  properties(properties: ReadonlyArray<FixtureProperty>): Array<number> {
    const out: Array<number> = [];
    for (const { name, type, value } of properties) {
      const nameIndex = this.name(name);
      const typeIndex = this.name(type);
      const bytes = this.value(type, value);
      append(out, [...u16(nameIndex), ...u16(typeIndex), ...u32(4 + bytes.length)]);
      append(out, bytes);
    }
    append(out, u16(0));
    return out;
  }

  value(type: string, value: FixtureValue): Array<number> {
    const object =
      value !== null && typeof value === "object" && !isList(value) ? value : undefined;
    const mistake = (): Error => new Error(`cannot write ${inspect(value)} as ${type}`);
    if (object !== undefined && "raw" in object) {
      return [...object.raw];
    }
    const number = NUMBERS.get(type);
    if (number !== undefined) {
      if (typeof value !== "number" || !fits(value, number.range)) throw mistake();
      return number.encode(value);
    }
    const big = BIGINTS.get(type);
    if (big !== undefined) {
      if (typeof value !== "bigint" || !fits(value, big.range)) throw mistake();
      return big.encode(value);
    }
    switch (type) {
      case "Bool":
        if (typeof value !== "boolean") throw mistake();
        return [value ? 1 : 0];
      case "CName":
        if (typeof value !== "string") throw mistake();
        return u16(this.name(value));
      case "String":
        if (typeof value !== "string") throw mistake();
        return encodeString(value);
      case "LocalizedString":
        if (object === undefined || !("stringId" in object)) throw mistake();
        if (!fits(object.stringId, [0, 0xffff_ffff])) throw mistake();
        return u32(object.stringId);
      case "CGUID": {
        const parts = typeof value === "string" ? GUID.exec(value)?.slice(1) : undefined;
        if (parts === undefined) throw mistake();
        return parts.flatMap((part) => u32(Number.parseInt(part, 16)));
      }
      case "TagList":
        if (!isStrings(value)) throw mistake();
        return [...encodeVarInt(value.length), ...value.flatMap((tag) => u16(this.name(tag)))];
      case "EngineTransform":
        if (object === undefined || !("transform" in object)) throw mistake();
        return encodeTransform(object.transform);
      case "CVariant": {
        if (object === undefined || !("variant" in object)) throw mistake();
        // The type name is used before the names of the value, as the bytes run.
        const typeIndex = this.name(object.variant.type);
        const bytes = this.value(object.variant.type, object.variant.value);
        return [...u16(typeIndex), ...u32(4 + bytes.length), ...bytes];
      }
    }
    const form = typeForm(type);
    switch (form.kind) {
      case "array":
        if (!isList(value) || (form.count !== undefined && value.length !== form.count)) {
          throw mistake();
        }
        return [...u32(value.length), ...value.flatMap((item) => this.value(form.element, item))];
      case "handle":
        if (value === null) return u32(0);
        if (object !== undefined && "chunk" in object && isIndex(object.chunk, this.#chunkCount)) {
          return u32(object.chunk + 1);
        }
        if (
          object !== undefined &&
          "import" in object &&
          isIndex(object.import, this.#importCount)
        ) {
          return scalar(4, (view) => view.setInt32(0, -(object.import + 1), true));
        }
        throw mistake();
      case "soft":
        if (value === null) return u16(0);
        if (
          object !== undefined &&
          "import" in object &&
          isIndex(object.import, this.#importCount)
        ) {
          return u16(object.import + 1);
        }
        throw mistake();
      case "other":
        break;
    }
    // A named type: an enum, a bit field or a struct, from the shape of the value.
    if (typeof value === "string") {
      return u16(this.name(value));
    }
    if (isStrings(value)) {
      return [...value.flatMap((name) => u16(this.name(name))), ...u16(0)];
    }
    if (object !== undefined && "struct" in object) {
      return [0, ...this.properties(object.struct)];
    }
    throw mistake();
  }
}

/** A flags byte, then the stored parts; the rotation in the order roll, pitch, yaw. */
function encodeTransform({ position, rotation, scale }: FixtureTransform): Array<number> {
  const flags =
    (position ? CR2W_TRANSFORM_POSITION : 0) |
    (rotation ? CR2W_TRANSFORM_ROTATION : 0) |
    (scale ? CR2W_TRANSFORM_SCALE : 0);
  const floats = [
    ...(position ? [position.x, position.y, position.z] : []),
    ...(rotation ? [rotation.roll, rotation.pitch, rotation.yaw] : []),
    ...(scale ? [scale.x, scale.y, scale.z] : []),
  ];
  return [flags, ...floats.flatMap(f32)];
}

/**
 * Writes a resource in the layout of `docs/data-sources.md`, section Pin
 * resources, part Container layout: the header, the table headers, the strings,
 * names, imports, the one all-zero properties record and the exports, then the
 * data of each chunk with no padding. Names are numbered in order of first use
 * walking the chunks, with the imports' class names last. Every CRC-32 and name
 * hash is computed as the game computes it.
 */
export function writeResource(fixture: ResourceFixture): Uint8Array {
  const imports = fixture.imports ?? [];
  const values = new ValueWriter(fixture.chunks.length, imports.length);
  // The data first: writing the values is what fills the names table.
  const chunks = fixture.chunks.map((chunk, index) => {
    if (chunk.parent !== undefined && !isIndex(chunk.parent, fixture.chunks.length)) {
      throw new Error(
        `chunk ${index}: parent ${chunk.parent} is not one of the ${fixture.chunks.length} chunks`,
      );
    }
    const className = values.name(chunk.className);
    const events = chunk.sceneEvents?.map((event) => {
      const className = values.name(event.className);
      const body = [0, ...values.properties(event.properties)];
      return [...u32(6 + body.length), ...u16(className), ...body];
    });
    const data = Uint8Array.from([
      0,
      ...values.properties(chunk.properties),
      ...(chunk.tail ?? []),
      ...(chunk.tailProperties === undefined ? [] : values.properties(chunk.tailProperties)),
      ...(events === undefined ? [] : [...u32(events.length), ...events.flat()]),
    ]);
    const parent = chunk.parent === undefined ? 0 : chunk.parent + 1;
    const flags = index === 0 || chunk.parent !== undefined ? OBJECT_FLAGS : 0;
    return { className, data, parent, flags };
  });
  // The imports' class names are the last names.
  for (const entry of imports) {
    if (!fits(entry.flags, [0, 0xffff])) {
      throw new Error(`${entry.path}: import flags ${entry.flags} do not fit a u16`);
    }
    values.name(entry.className);
  }

  const strings: Array<number> = [];
  const names: Array<number> = [];
  for (const [index, name] of values.names.entries()) {
    const bytes = singleByte(name);
    // The empty name has hash 0.
    append(names, [...u32(strings.length), ...u32(index === 0 ? 0 : nameHash(bytes))]);
    append(strings, [...bytes, 0]);
  }
  const importRecords: Array<number> = [];
  for (const entry of imports) {
    append(importRecords, [
      ...u32(strings.length),
      ...u16(values.name(entry.className)),
      ...u16(entry.flags),
    ]);
    append(strings, [...singleByte(entry.path.replaceAll("/", "\\")), 0]);
  }

  const namesAt = CR2W_TABLES_AT + strings.length;
  const importsAt = namesAt + names.length;
  const propertiesAt = importsAt + importRecords.length;
  const exportsAt = propertiesAt + CR2W_PROPERTY_RECORD;
  let dataAt = exportsAt + chunks.length * CR2W_EXPORT_RECORD;
  const exportRecords: Array<number> = [];
  for (const { className, data, parent, flags } of chunks) {
    append(exportRecords, [
      ...u16(className),
      ...u16(flags),
      ...u32(parent),
      ...u32(data.length),
      ...u32(dataAt),
      ...u32(0),
      ...u32(crc32(data)),
    ]);
    dataAt += data.length;
  }

  const bytes = new Uint8Array(dataAt);
  const view = new DataView(bytes.buffer);
  const tables = [
    { offset: CR2W_TABLES_AT, count: strings.length, records: strings },
    { offset: namesAt, count: names.length / CR2W_NAME_RECORD, records: names },
    { offset: importsAt, count: importRecords.length / CR2W_IMPORT_RECORD, records: importRecords },
    { offset: propertiesAt, count: 1, records: new Array<number>(CR2W_PROPERTY_RECORD).fill(0) },
    { offset: exportsAt, count: chunks.length, records: exportRecords },
  ];
  for (const [index, { offset, count, records }] of tables.entries()) {
    bytes.set(records, offset);
    // An empty table has offset 0, count 0 and CRC 0.
    if (count > 0) {
      const field = CR2W_TABLE_HEADERS_AT + index * CR2W_TABLE_HEADER;
      view.setUint32(field, offset, true);
      view.setUint32(field + 4, count, true);
      view.setUint32(field + 8, crc32(Uint8Array.from(records)), true);
    }
  }
  let at = exportsAt + exportRecords.length;
  for (const { data } of chunks) {
    bytes.set(data, at);
    at += data.length;
  }

  bytes.set(new TextEncoder().encode(CR2W_MAGIC), 0);
  view.setUint32(4, fixture.version ?? CR2W_VERSION, true);
  view.setUint32(CR2W_FILE_SIZE_FIELD, bytes.length, true);
  view.setUint32(BUFFER_SIZE_FIELD, bytes.length, true);
  view.setUint32(UNKNOWN_FIELD, UNKNOWN_VALUE, true);
  view.setUint32(CRC_FIELD, CRC_PLACEHOLDER, true);
  view.setUint32(CRC_FIELD, crc32(bytes.subarray(0, CR2W_TABLES_AT)), true);
  return bytes;
}

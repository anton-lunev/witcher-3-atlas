import type { Game } from "./game.ts";
import { ByteReader } from "./bytes.ts";
import { Values, nameAt, singleByteText } from "./cr2w-values.ts";
import { CorruptInput, UnsupportedVersion } from "./errors.ts";

/** One export of a resource: a class instance with its stored properties. */
export interface Cr2wChunk {
  readonly index: number;
  readonly className: string;
  /** A chunk index, `-1` for none. */
  readonly parent: number;
  readonly properties: Readonly<Record<string, unknown>>;
  /** The bytes after the property list, a view of the caller's bytes; they are not decoded. */
  readonly tail: Uint8Array;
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

export function readResource(game: Game, path: string): Resource {
  return parseResource(game.read(path), path);
}

export function findResource(game: Game, path: string): Resource | undefined {
  return game.find(path) === undefined ? undefined : readResource(game, path);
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

/**
 * Decodes a `CR2W` resource of version 164, the layout of
 * `docs/data-sources.md`, section Pin resources, parts Container layout and
 * Value encodings. Bytes after the header's file size are ignored, and CRCs
 * and name hashes are not checked: `Bundle.read` has already checked the
 * CRC-32 of the whole resource. A value that fails to decode is kept as
 * a `RawValue`; a damaged table, record or property list is corrupt input.
 */
export function parseResource(input: Uint8Array, file: string): Resource {
  // A plain view of a Node `Buffer`: its `subarray` is slower, and raw values come back as plain `Uint8Array`s.
  const bytes = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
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
  // Decoded once, not once per name: one byte is one character, so text offsets are byte offsets.
  const strings = singleByteText(
    bytes.subarray(tables.strings.offset, tables.strings.offset + tables.strings.count),
  );
  const stringAt = (record: number, offset: number): string => {
    const end = strings.indexOf("\0", offset);
    if (end === -1) {
      return body.fail(
        `string offset ${offset} is not a string in the ${strings.length}-byte strings table`,
        record,
      );
    }
    return strings.slice(offset, end);
  };

  const names: Array<string> = [];
  for (let index = 0; index < tables.names.count; index++) {
    const record = tables.names.offset + index * CR2W_NAME_RECORD;
    body.seek(record);
    names.push(stringAt(record, body.u32()));
  }

  const imports: Array<Cr2wImport> = [];
  for (let index = 0; index < tables.imports.count; index++) {
    const record = tables.imports.offset + index * CR2W_IMPORT_RECORD;
    body.seek(record);
    const path = stringAt(record, body.u32()).replaceAll("\\", "/");
    const className = nameAt(names, body, body.u16(), record);
    imports.push({ path, className, flags: body.u16() });
  }

  // Every export record is checked before any chunk is decoded.
  const exports: Array<{ className: string; parent: number; offset: number; size: number }> = [];
  for (let index = 0; index < tables.exports.count; index++) {
    const record = tables.exports.offset + index * CR2W_EXPORT_RECORD;
    body.seek(record);
    const className = nameAt(names, body, body.u16(), record);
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
    exports.push({ className, parent: parent - 1, offset, size });
  }

  const values = new Values({ names, imports, chunkCount: exports.length });
  const chunks = exports.map(({ className, parent, offset, size }, index): Cr2wChunk => ({
    index,
    className,
    parent,
    ...values.chunk(body.part(offset, size)),
  }));
  return { file, names, imports, chunks };
}

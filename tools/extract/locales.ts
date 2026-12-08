import { ByteReader } from "./bytes.ts";
import { CorruptInput, UnsupportedVersion } from "./errors.ts";
import { openFile } from "./files.ts";

/** One decoded `.w3strings` file. */
export interface StringTable {
  readonly version: 164;
  readonly languageKey: number;
  /** String ID to text. */
  readonly strings: ReadonlyMap<number, string>;
  /** Hash of a localisation key to string ID. */
  readonly keys: ReadonlyMap<number, number>;
}

/** The layout values of `docs/data-sources.md`, section Text tables; the fixture writer uses them too. */
export const STRING_TABLE_MAGIC = "RTSW";
export const STRING_TABLE_VERSION = 164;

/** The language key of the English table; the fixture writer uses it too. */
export const ENGLISH_LANGUAGE_KEY = 0x43975139;
/** The language key of the tables whose text is not obfuscated, such as `ar`; the fixture writer uses it too. */
export const PLAIN_LANGUAGE_KEY = 0x00000000;

/** Each language key of `docs/data-sources.md`, section Text tables, and the magic it selects. */
export const LANGUAGE_MAGIC: ReadonlyMap<number, number> = new Map([
  [PLAIN_LANGUAGE_KEY, 0x00000000],
  [0x24987354, 0x21793217],
  [0x75886138, 0x42791159],
  [ENGLISH_LANGUAGE_KEY, 0x79321793],
  [0x18796651, 0x42387566],
  [0x23863176, 0x75921975],
  [0x42378932, 0x67823218],
  [0x45931894, 0x12375973],
  [0x54834893, 0x59825646],
  [0x83496237, 0x73946816],
  [0x63481486, 0x42386347],
  [0x18632176, 0x16875467],
]);

// Magic, version, the key's high half and its low half: the parts every table has.
const MINIMUM_SIZE = 12;
const KEY_LOW_SIZE = 2;
// A string may start with U+FEFF, which is text here and not a byte order mark.
const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

const utf8Bytes = new TextEncoder();

/**
 * The hash a text table's key index stores for the localisation key `key`, the
 * rule of `docs/data-sources.md`, section Text tables: from 0, for each UTF-8
 * byte multiply by 31 and add the byte, keeping the low 32 bits, unsigned.
 */
export function keyHash(key: string): number {
  let hash = 0;
  for (const byte of utf8Bytes.encode(key)) {
    hash = (Math.imul(hash, 31) + byte) >>> 0;
  }
  return hash;
}

/**
 * XORs `text` in place with the key stream that `magic` selects. The stream
 * depends only on the magic and the text's length, so the same call undoes it.
 */
export function obfuscate(text: Uint8Array, magic: number): void {
  if (magic === 0) {
    return;
  }
  const factor = text.length + 1;
  let k = (magic >>> 8) & 0xffff;
  // An index loop: `entries()` allocates a pair per byte, over 160 MB of text per run.
  for (let index = 0; index < text.length; index++) {
    // `index` is below `text.length`, so the element is there.
    text[index] = text[index]! ^ ((factor * k) & 0xff);
    k = ((k << 1) | (k >>> 15)) & 0xffff;
  }
}

/**
 * Decodes a `.w3strings` table of version 164, the layout of
 * `docs/data-sources.md`, section Text tables. A second index record with the
 * same string ID is corrupt input at that record. A second key with the same
 * 32-bit hash is ignored: `keys` holds the first, because distinct keys can
 * share a hash.
 */
export function decodeStringTable(bytes: Uint8Array, file: string): StringTable {
  if (bytes.length < MINIMUM_SIZE) {
    throw new CorruptInput({
      file,
      offset: 0,
      reason: `${bytes.length} bytes is shorter than the ${MINIMUM_SIZE} bytes every table has`,
    });
  }
  // The key's low half is the last two bytes, so the body reader stops before
  // it and a count that runs on fails instead of reading the key as data.
  const body = new ByteReader(bytes.subarray(0, bytes.length - KEY_LOW_SIZE), file);
  body.magic(STRING_TABLE_MAGIC, "a text table");
  const version = body.u32();
  if (version !== STRING_TABLE_VERSION) {
    throw new UnsupportedVersion({
      file,
      found: String(version),
      supported: String(STRING_TABLE_VERSION),
    });
  }
  const keyField = body.offset;
  const keyHigh = body.u16();
  const keyLow = new ByteReader(bytes, file, bytes.length - KEY_LOW_SIZE).u16();
  const languageKey = ((keyHigh << 16) | keyLow) >>> 0;
  const magic = LANGUAGE_MAGIC.get(languageKey);
  if (magic === undefined) {
    return body.fail(
      `language key 0x${languageKey.toString(16).padStart(8, "0")} is not a known language`,
      keyField,
    );
  }

  const index: Array<{ record: number; id: number; offset: number; length: number }> = [];
  const ids = new Set<number>();
  const stringCount = body.count();
  for (let read = 0; read < stringCount; read++) {
    const record = body.offset;
    const id = (body.u32() ^ magic) >>> 0;
    const offset = body.u32();
    const length = body.u32();
    if (ids.has(id)) {
      return body.fail(`string ID ${id} is in the index twice`, record);
    }
    ids.add(id);
    index.push({ record, id, offset, length });
  }

  const keys = new Map<number, number>();
  const keyCount = body.count();
  for (let read = 0; read < keyCount; read++) {
    const hash = body.u32();
    const id = (body.u32() ^ magic) >>> 0;
    // Two keys can share a 32-bit hash; the first one is kept.
    if (!keys.has(hash)) {
      keys.set(hash, id);
    }
  }

  const bufferField = body.offset;
  const bufferLength = body.count();
  if (body.offset + bufferLength !== body.length) {
    return body.fail(
      `a text buffer of ${bufferLength} bytes at ${body.offset} does not end where the key's low half starts, at ${body.length}`,
      bufferField,
    );
  }
  const buffer = body.bytes(bufferLength);

  const strings = new Map<number, string>();
  // One working copy for every string: undoing the obfuscation must leave the
  // caller's bytes alone, and two index records may name the same bytes.
  const scratch = new Uint8Array(bufferLength);
  for (const { record, id, offset, length } of index) {
    if (offset + length > bufferLength) {
      return body.fail(
        `string ${id}: ${length} bytes at ${offset} pass the end of the ${bufferLength}-byte buffer`,
        record,
      );
    }
    const text = scratch.subarray(0, length);
    text.set(buffer.subarray(offset, offset + length));
    obfuscate(text, magic);
    try {
      strings.set(id, utf8.decode(text));
    } catch {
      return body.fail(`string ${id} is not valid UTF-8`, record);
    }
  }

  return { version: STRING_TABLE_VERSION, languageKey, strings, keys };
}

/**
 * Reads and decodes the `.w3strings` table at `file`. A file that does not
 * exist is `MissingResource` naming it; a damaged one is what
 * `decodeStringTable` throws.
 */
export function readStringTable(file: string): StringTable {
  const source = openFile(file);
  try {
    return decodeStringTable(source.read(0, source.size), file);
  } finally {
    source.close();
  }
}

import {
  LANGUAGE_MAGIC,
  STRING_TABLE_MAGIC,
  STRING_TABLE_VERSION,
  obfuscate,
} from "../extract/locales.ts";

/** The content of a fixture `.w3strings` table. */
export interface StringTableFixture {
  readonly languageKey: number;
  readonly strings: ReadonlyArray<{ readonly id: number; readonly text: string }>;
  readonly keys: ReadonlyArray<{ readonly hash: number; readonly id: number }>;
  /** Written into the header only; the layout is always that of version 164. */
  readonly version?: number;
}

/**
 * Writes a table in the layout of `docs/data-sources.md`, section Text tables:
 * one index record per string in the given order, and the strings in the same
 * order in the buffer with no separator. A language key that is not in
 * `LANGUAGE_MAGIC` is written unobfuscated, so that a test can produce a table
 * the reader refuses.
 */
export function writeStringTable(fixture: StringTableFixture): Uint8Array {
  const magic = LANGUAGE_MAGIC.get(fixture.languageKey) ?? 0;
  const encoder = new TextEncoder();
  const strings = fixture.strings.map((entry) => {
    const text = encoder.encode(entry.text);
    obfuscate(text, magic);
    return { id: entry.id, text };
  });

  const out: Array<number> = [];
  const append = (bytes: Iterable<number>): void => {
    for (const byte of bytes) {
      out.push(byte);
    }
  };
  const u16 = (value: number): void => append([value & 0xff, value >>> 8]);
  const u32 = (value: number): void =>
    append([value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, value >>> 24]);

  append(encoder.encode(STRING_TABLE_MAGIC));
  u32(fixture.version ?? STRING_TABLE_VERSION);
  u16(fixture.languageKey >>> 16);
  append(encodeCount(strings.length));
  let offset = 0;
  for (const { id, text } of strings) {
    u32((id ^ magic) >>> 0);
    u32(offset);
    u32(text.length);
    offset += text.length;
  }
  append(encodeCount(fixture.keys.length));
  for (const key of fixture.keys) {
    u32(key.hash);
    u32((key.id ^ magic) >>> 0);
  }
  append(encodeCount(offset));
  for (const { text } of strings) {
    append(text);
  }
  u16(fixture.languageKey & 0xffff);
  return Uint8Array.from(out);
}

/** The variable-length count of the layout, the inverse of the reader's. */
function encodeCount(value: number): Array<number> {
  const bytes: Array<number> = [];
  let low = value % 0x40;
  let rest = Math.floor(value / 0x40);
  let flag = 0x40;
  while (rest > 0) {
    bytes.push(low | flag);
    low = rest % 0x80;
    rest = Math.floor(rest / 0x80);
    flag = 0x80;
  }
  bytes.push(low);
  return bytes;
}

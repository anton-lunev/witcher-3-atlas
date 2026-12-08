import {
  LANGUAGE_MAGIC,
  STRING_TABLE_MAGIC,
  STRING_TABLE_VERSION,
  obfuscate,
} from "../extract/locales.ts";
import { append, encodeVarInt, u16, u32 } from "./encode.ts";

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
  append(out, encoder.encode(STRING_TABLE_MAGIC));
  append(out, u32(fixture.version ?? STRING_TABLE_VERSION));
  append(out, u16(fixture.languageKey >>> 16));
  append(out, encodeVarInt(strings.length));
  let offset = 0;
  for (const { id, text } of strings) {
    append(out, [...u32((id ^ magic) >>> 0), ...u32(offset), ...u32(text.length)]);
    offset += text.length;
  }
  append(out, encodeVarInt(fixture.keys.length));
  for (const key of fixture.keys) {
    append(out, [...u32(key.hash), ...u32((key.id ^ magic) >>> 0)]);
  }
  append(out, encodeVarInt(offset));
  for (const { text } of strings) {
    append(out, text);
  }
  append(out, u16(fixture.languageKey & 0xffff));
  return Uint8Array.from(out);
}

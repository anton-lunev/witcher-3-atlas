import type { SaveReader } from "./reader.ts";

// Repeated entries compress well. Bound the arrays we build as well as the bytes we read.
export const SAVE_LIST_LIMIT = 1 << 17;

interface RecordTree {
  readonly reader: SaveReader;
  nameAt(at: number): string;
}

export interface SaveRecord {
  readonly tag: "BLCK" | "AVAL" | "PORP" | "ROTS";
  readonly name: string;
  readonly type?: string;
  readonly at: number;
  readonly value: number;
  readonly size: number;
}

interface Property {
  readonly name: string;
  readonly type: string;
  readonly value: number;
  readonly size: number;
}

function recordTag(reader: SaveReader, at: number): SaveRecord["tag"] | undefined {
  if (reader.is(at, "PORP")) return "PORP";
  if (reader.is(at, "AVAL")) return "AVAL";
  if (reader.is(at, "BLCK")) return "BLCK";
  if (reader.is(at, "ROTS")) return "ROTS";
  return undefined;
}

// A block bounds its children by size. Only an entity needs the state and components after them.
function* recordEntries(
  tree: RecordTree,
  start: number,
  end: number,
): Generator<SaveRecord, number> {
  const { reader } = tree;
  reader.need(start, end - start, "a record list");
  let at = start;
  let count = 0;
  while (at + 4 <= end) {
    const tag = recordTag(reader, at);
    if (!tag) break;
    if (++count > SAVE_LIST_LIMIT) reader.fail("too many records in a list", at);
    const value = at + (tag === "ROTS" ? 8 : tag === "BLCK" ? 10 : 12);
    if (value > end) reader.fail("a record header runs past its list", at);
    const size = reader.u32(value - 4);
    const next = value + size;
    if (next > end) reader.fail("a record runs past its list", at);
    if (tag === "ROTS") {
      if (size < 16 || next + 4 > end) reader.fail("invalid nested stream size", at);
      reader.expect(value, "SXAP");
      reader.expect(next, "STOR");
      yield { tag, name: "", at, value, size };
      at = next + 4;
    } else {
      const name = tree.nameAt(at + 4);
      if (tag === "BLCK") yield { tag, name, at, value, size };
      else yield { tag, name, type: tree.nameAt(at + 6), at, value, size };
      at = next;
    }
  }
  return at;
}

// Visit blocks in file order. A complete group of properties can precede damaged component data.
export function findPropertyGroup(tree: RecordTree, start: number, end: number, name: string) {
  const list = (from: number, to: number) => ({
    entries: recordEntries(tree, from, to),
    properties: new Array<SaveRecord>(),
  });
  const stack = [list(start, end)];
  while (stack.length) {
    const { entries, properties } = stack.at(-1)!;
    const next = entries.next();
    if (next.done) {
      stack.pop();
      continue;
    }
    const entry = next.value;
    if (entry.tag === "BLCK") {
      if (stack.length >= SAVE_LIST_LIMIT) tree.reader.fail("too many nested blocks", entry.at);
      stack.push(list(entry.value, entry.value + entry.size));
    } else if (entry.tag === "PORP") {
      properties.push(entry);
      if (entry.name !== name) continue;
      for (const sibling of entries) {
        if (sibling.tag === "PORP") properties.push(sibling);
      }
      return { marker: entry, properties };
    }
  }
  return undefined;
}

export function walkRecords(
  tree: RecordTree,
  start: number,
  end: number,
): {
  readonly records: ReadonlyArray<SaveRecord>;
  readonly end: number;
  readonly state: string | undefined;
} {
  const records: Array<SaveRecord> = [];
  const entries = recordEntries(tree, start, end);
  let entry = entries.next();
  while (!entry.done) {
    records.push(entry.value);
    entry = entries.next();
  }
  const at = entry.value;
  if (at + 2 > end) tree.reader.fail("the record list has no state", at);
  const state = tree.reader.u16(at) === 0 ? undefined : tree.nameAt(at);
  return { records, end: at + 2, state };
}

export function walkProperties(
  tree: RecordTree,
  start: number,
  end: number,
): ReadonlyArray<Property> {
  const { reader } = tree;
  reader.need(start, end - start, "a property list");
  const properties: Array<Property> = [];
  let at = start;
  while (at + 2 <= end) {
    if (reader.u16(at) === 0) return properties;
    if (properties.length >= SAVE_LIST_LIMIT) reader.fail("too many properties in a list", at);
    if (at + 8 > end) reader.fail("a property header runs past its list", at);
    const size = reader.u32(at + 4) - 4;
    const value = at + 8;
    if (size < 0 || value + size > end) reader.fail("a property runs past its list", at);
    properties.push({ name: tree.nameAt(at), type: tree.nameAt(at + 2), value, size });
    at = value + size;
  }
  return reader.fail("the property list has no end", at);
}

export function propertiesEnd(start: number, fields: ReadonlyArray<Property>): number {
  const last = fields.at(-1);
  return (last ? last.value + last.size : start) + 2;
}

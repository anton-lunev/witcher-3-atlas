import {
  CorruptSave,
  type EquipmentSlot,
  type JournalStatus,
  type SavePart,
} from "../../data/schema.ts";
import { decodeLz4Into } from "./lz4.ts";
import { SaveReader } from "./reader.ts";

// docs/data-sources.md, Save files.
export const SAVE_FILE_LIMIT = 64 * 1024 * 1024;
export const SAVE_HEADER_SIZE = 3084;
export const SAVE_CHUNK_SIZE = 1_048_576;
export const SAVE_CHUNK_LIMIT = 64;
// Name indexes are u16, so a larger string table could not be addressed.
export const SAVE_NAME_LIMIT = 0xffff;
// 34 roots in the newest save.
export const SAVE_ROOT_LIMIT = 1 << 10;
// 89,823 variables in a 5.7 MB body; at that density a 64 MiB body holds about 1.05 million.
export const SAVE_VARIABLE_LIMIT = 1 << 21;
// The facts are the largest list, 12,192 in the newest save. The atlas tracks about 57,726 keys,
// so 131,072 leaves more than twice that.
export const SAVE_LIST_LIMIT = 1 << 17;

export interface SaveVersions {
  readonly saveVersion: number;
  readonly gameVersion: number;
  readonly resourceVersion: number;
}

export interface SaveJournalEntry {
  readonly guid: string;
  readonly parent: string | undefined;
  readonly status: JournalStatus;
}

export interface SaveContainer {
  readonly dynamic: boolean;
  readonly guid: string;
}

// A row as the file names it; the schema's SaveItem is the same row with a branded ItemId.
export interface SaveRow {
  readonly item: string;
  readonly quantity: number;
}

interface EquippedItem {
  readonly slot: EquipmentSlot;
  readonly item: string;
  readonly seed: number;
  readonly abilities: ReadonlyArray<readonly [string, number]>;
}

export interface SaveInventory {
  readonly items: ReadonlyArray<SaveRow>;
  readonly equipped: ReadonlyArray<EquippedItem>;
  readonly stash: ReadonlyArray<SaveRow> | undefined;
}

interface SavePlayer {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly level: number | undefined;
}

interface MapPins {
  readonly known: ReadonlyArray<string>;
  readonly discovered: ReadonlyArray<string>;
  readonly disabled: ReadonlyArray<string>;
}

export interface SaveBody {
  readonly playthrough: string | undefined;
  readonly world: string;
  readonly failures: ReadonlyArray<{ readonly part: SavePart; readonly error: CorruptSave }>;
  readonly player: SavePlayer | undefined;
  readonly journal: ReadonlyArray<SaveJournalEntry> | undefined;
  readonly mapPins: MapPins | undefined;
  readonly containers: ReadonlyArray<SaveContainer> | undefined;
  readonly gwent: ReadonlyArray<readonly [number, number]> | undefined;
  readonly trackedQuest: string | undefined;
  readonly knownRecipes: ReadonlyArray<string> | undefined;
  readonly inventory: SaveInventory | undefined;
  readonly facts: ReadonlyArray<string> | undefined;
}

export function readContainer(bytes: Uint8Array): Uint8Array {
  const file = new SaveReader(bytes);
  if (bytes.length > SAVE_FILE_LIMIT) file.fail("the file is larger than 64 MiB", 0);
  if (bytes.length < 16) file.fail("the file ends inside its header", bytes.length, true);
  file.expect(0, "SNFHFZLC");
  const count = file.u32(8);
  if (count < 1 || count > SAVE_CHUNK_LIMIT) {
    file.fail(`the chunk count ${count} is not 1 to ${SAVE_CHUNK_LIMIT}`, 8);
  }
  const headerSize = file.u32(12);
  if (headerSize !== SAVE_HEADER_SIZE) {
    file.fail(`the header size ${headerSize} is not ${SAVE_HEADER_SIZE}`, 12);
  }
  if (bytes.length < SAVE_HEADER_SIZE)
    file.fail("the file ends inside its header", bytes.length, true);

  const chunks: Array<{ readonly compressed: number; readonly size: number }> = [];
  let compressed = 0;
  let total = 0;
  for (let index = 0; index < count; index++) {
    const at = 16 + index * 12;
    const chunk = { compressed: file.u32(at), size: file.u32(at + 4) };
    if (chunk.size > SAVE_CHUNK_SIZE) {
      file.fail(`chunk ${index} declares ${chunk.size} bytes, more than 1 MiB`, at + 4);
    }
    if (index < count - 1 && chunk.size !== SAVE_CHUNK_SIZE) {
      file.fail(
        `chunk ${index} declares ${chunk.size} bytes, but only the last chunk is short`,
        at + 4,
      );
    }
    compressed += chunk.compressed;
    total += chunk.size;
    const next = index === count - 1 ? 0 : SAVE_HEADER_SIZE + compressed;
    if (file.u32(at + 8) !== next) file.fail(`chunk ${index} names the wrong next chunk`, at + 8);
    chunks.push(chunk);
  }
  const available = bytes.length - SAVE_HEADER_SIZE;
  if (compressed > available) {
    file.fail(
      `the chunks need ${compressed} bytes and ${available} follow the header`,
      bytes.length,
      true,
    );
  }
  if (compressed < available) {
    file.fail(
      `${available - compressed} bytes follow the last chunk`,
      SAVE_HEADER_SIZE + compressed,
    );
  }

  const body = new Uint8Array(total);
  let at = SAVE_HEADER_SIZE;
  let written = 0;
  for (const chunk of chunks) {
    decodeLz4Into(
      bytes.subarray(at, at + chunk.compressed),
      body.subarray(written, written + chunk.size),
      at,
    );
    at += chunk.compressed;
    written += chunk.size;
  }
  return body;
}

export function readVersions(body: Uint8Array): SaveVersions {
  const reader = new SaveReader(body, SAVE_HEADER_SIZE);
  reader.expect(0, "SAV3");
  return {
    saveVersion: reader.u32(4),
    gameVersion: reader.u32(8),
    resourceVersion: reader.u32(12),
  };
}

const STATUSES = new Map<string, JournalStatus>([
  ["JS_Inactive", "inactive"],
  ["JS_Active", "active"],
  ["JS_Success", "success"],
  ["JS_Failed", "failed"],
]);

// EEquipmentSlots (content0 scripts/game/gameplay/items/itemsTypes.ws) by index; 0 is EES_InvalidSlot.
const SLOTS: ReadonlyArray<EquipmentSlot | undefined> = [
  undefined,
  "silverSword",
  "steelSword",
  "armor",
  "boots",
  "pants",
  "gloves",
  "petard1",
  "petard2",
  "rangedWeapon",
  "quickslot1",
  "quickslot2",
  "unused",
  "hair",
  "potion1",
  "potion2",
  "mask",
  "bolt",
  "potionMutagen1",
  "potionMutagen2",
  "potionMutagen3",
  "potionMutagen4",
  "skillMutagen1",
  "skillMutagen2",
  "skillMutagen3",
  "skillMutagen4",
  "horseBlinders",
  "horseSaddle",
  "horseBag",
  "horseTrophy",
  "potion3",
  "potion4",
];

// Upper-case hex of each byte value, for GUIDs in the extractor's `readGuid` form.
const HEX = Array.from({ length: 256 }, (_, byte) =>
  byte.toString(16).toUpperCase().padStart(2, "0"),
);

// The record tree through the variable index: a record's size comes from the index, and a block's
// children follow each other with no gap, so the next sibling starts where the index says one ends.
class SaveTree {
  readonly reader: SaveReader;
  readonly names: ReadonlyArray<string>;
  readonly roots: ReadonlyMap<string, number>;
  readonly rootIndex: number;
  readonly #knownNames: ReadonlySet<string>;
  readonly #sizes: ReadonlyMap<number, number>;
  readonly #saveVersion: number;

  constructor(body: Uint8Array, saveVersion: number) {
    const reader = new SaveReader(body, SAVE_HEADER_SIZE);
    this.reader = reader;
    this.#saveVersion = saveVersion;
    const end = body.length;
    reader.need(0, 22, "the body");
    reader.expect(end - 2, "SE");
    const variables = this.#offset(reader.u32(end - 6), end - 6);
    reader.expect(variables - 2, "SC");
    const count = reader.u32(variables);
    limit(reader, count, SAVE_VARIABLE_LIMIT, "variables", variables);
    if (count * 8 !== end - 6 - (variables + 4)) {
      reader.fail(
        `the variable index lists ${count} variables in ${end - 10 - variables} bytes`,
        variables,
      );
    }
    const enod = variables - 14;
    reader.expect(enod, "ENOD");
    const table = this.#offset(reader.u32(enod + 4), enod + 4);
    const rootIndex = this.#offset(reader.u32(enod + 8), enod + 8);
    this.rootIndex = rootIndex;

    reader.expect(table, "NMMANU");
    const nameCount = reader.u32(table + 6);
    let at = table + 14;
    limit(reader, nameCount, SAVE_NAME_LIMIT, "names", table + 6);
    if (nameCount > enod - at) {
      reader.fail(`the string table lists ${nameCount} names in ${enod - at} bytes`, table + 6);
    }
    const names: Array<string> = [];
    for (let index = 0; index < nameCount; index++) {
      const length = reader.u8(at);
      if (at + 1 + length > enod) reader.fail("a name runs past the string table", at);
      const name = reader.text(at + 1, length, "a name");
      names.push(name);
      at += 1 + length;
    }
    this.names = names;
    this.#knownNames = new Set(names);

    reader.expect(rootIndex, "RB");
    const rootCount = reader.u32(rootIndex + 2);
    limit(reader, rootCount, SAVE_ROOT_LIMIT, "roots", rootIndex + 2);
    if (rootCount * 6 > table - (rootIndex + 6)) {
      reader.fail(
        `the root index lists ${rootCount} roots in ${table - rootIndex - 6} bytes`,
        rootIndex + 2,
      );
    }
    const roots = new Map<string, number>();
    for (let index = 0; index < rootCount; index++) {
      const entry = rootIndex + 6 + index * 6;
      const name = this.nameAt(entry);
      if (!roots.has(name)) roots.set(name, this.#offset(reader.u32(entry + 2), entry + 2));
    }
    this.roots = roots;

    // The count was checked against the index's bytes above, so the loop reads the view directly.
    const view = new DataView(body.buffer, body.byteOffset, body.byteLength);
    const sizes = new Map<number, number>();
    for (let variable = 0; variable < count; variable++) {
      const entry = variables + 4 + variable * 8;
      const offset = view.getUint32(entry, true) - SAVE_HEADER_SIZE;
      const size = view.getUint32(entry + 4, true);
      if (offset < 0 || offset + size > end) reader.fail("a variable lies outside the body", entry);
      if (sizes.has(offset)) reader.fail("two variables share an offset", entry);
      sizes.set(offset, size);
    }
    this.#sizes = sizes;
  }

  #offset(stored: number, at: number): number {
    const offset = stored - SAVE_HEADER_SIZE;
    if (offset < 0 || offset >= this.reader.length) {
      this.reader.fail(`the stored offset ${stored} is outside the body`, at);
    }
    return offset;
  }

  hasName(name: string): boolean {
    return this.#knownNames.has(name);
  }

  nameAt(at: number): string {
    const index = this.reader.u16(at);
    const name = this.names[index - 1];
    if (index === 0 || name === undefined) {
      this.reader.fail(`the name index ${index} is outside the string table`, at);
    }
    return name;
  }

  size(at: number): number {
    const size = this.#sizes.get(at);
    if (size === undefined) this.reader.fail("a record has no entry in the variable index", at);
    return size;
  }

  // The innermost `SS` record around `at`: an entity's store inside the layer blocks.
  streamAround(at: number | undefined): number | undefined {
    if (at === undefined) return undefined;
    let found: number | undefined;
    let least = Number.POSITIVE_INFINITY;
    for (const [offset, size] of this.#sizes) {
      if (offset < at && at < offset + size && size < least && this.reader.is(offset, "SS")) {
        found = offset;
        least = size;
      }
    }
    return found;
  }

  root(name: string): number | undefined {
    return this.roots.get(name);
  }

  requireRoot(name: string): number {
    return this.root(name) ?? this.reader.fail(`the save has no ${name} block`, this.rootIndex);
  }

  // The records of block `at`, checked to fit inside it.
  children(at: number): Array<number> {
    this.reader.expect(at, "BS");
    const end = at + this.size(at);
    const children: Array<number> = [];
    let child = at + 4;
    while (child < end) {
      const tag = this.reader.text(child, 2, "a record tag");
      if (tag !== "BS" && tag !== "VL" && tag !== "OP" && tag !== "SS") {
        this.reader.fail(`a record starts with "${tag}"`, child);
      }
      const size = this.size(child);
      if (size < 4 || child + size > end) this.reader.fail("a record runs past its block", child);
      children.push(child);
      child += size;
    }
    return children;
  }

  // The first child named `name`; an `SS` record has no name and never matches.
  child(at: number, name: string): number | undefined {
    if (!this.hasName(name)) return undefined;
    for (const child of this.children(at)) {
      if (!this.reader.is(child, "SS") && this.nameAt(child + 2) === name) return child;
    }
    return undefined;
  }

  requireChild(at: number, name: string): number {
    return this.child(at, name) ?? this.reader.fail(`the block has no ${name}`, at);
  }

  // The value bytes of the `VL` record at `at`, checked to be of `type`.
  value(at: number, type: string): { readonly start: number; readonly length: number } {
    this.reader.expect(at, "VL");
    const name = this.nameAt(at + 2);
    const found = this.nameAt(at + 4);
    if (found !== type) this.reader.fail(`${name} is a ${found}, not a ${type}`, at);
    return { start: at + 6, length: this.size(at) - 6 };
  }

  fixed(at: number, type: string, length: number): number {
    const value = this.value(at, type);
    if (value.length !== length) {
      this.reader.fail(`a ${type} takes ${value.length} bytes, not ${length}`, at);
    }
    return value.start;
  }

  // A String's header has bit 7 set for one byte per character and the length in the low 7 bits.
  // Version 64 writes StringAnsi instead: a plain u8 length, and text that ends with a NUL.
  string(at: number): string {
    const ansi =
      this.#saveVersion === 64 && this.reader.is(at, "VL") && this.nameAt(at + 4) === "StringAnsi";
    const { start, length } = this.value(at, ansi ? "StringAnsi" : "String");
    const header = this.reader.u8(start);
    if (!ansi && (header & 0x80) === 0)
      this.reader.fail("a String is not one byte per character", start);
    const count = ansi ? header : header & 0x7f;
    if (length !== 1 + count)
      this.reader.fail("a string's length disagrees with its record", start);
    const text = this.reader.text(start + 1, count, "a string");
    return ansi && text.endsWith("\0") ? text.slice(0, -1) : text;
  }

  guidAt(at: number): string {
    this.reader.need(at, 16, "a GUID");
    const bytes = this.reader.bytes;
    let text = "";
    for (let group = 0; group < 16; group += 4) {
      text +=
        (group === 0 ? "" : "-") +
        HEX[bytes[at + group + 3] ?? 0] +
        HEX[bytes[at + group + 2] ?? 0] +
        HEX[bytes[at + group + 1] ?? 0] +
        HEX[bytes[at + group] ?? 0];
    }
    return text;
  }

  guid(at: number): string {
    return this.guidAt(this.fixed(at, "CGUID", 16));
  }

  // The `Size` that opens a list block, after a check that `count` items of at least `least`
  // bytes fit in what remains of the block.
  listSize(
    block: number,
    least: number,
  ): { readonly count: number; readonly first: number; readonly end: number } {
    const end = block + this.size(block);
    const sizeAt = block + 4;
    this.reader.expect(sizeAt, "VL");
    if (this.nameAt(sizeAt + 2) !== "Size")
      this.reader.fail("a list does not start with its Size", sizeAt);
    const count = this.reader.u32(this.fixed(sizeAt, "Uint32", 4));
    limit(this.reader, count, SAVE_LIST_LIMIT, "items", sizeAt);
    const first = sizeAt + this.size(sizeAt);
    if (count * least > end - first) {
      this.reader.fail(`a list of ${count} items has only ${end - first} bytes`, sizeAt);
    }
    return { count, first, end };
  }

  // Vector and EulerAngles: one byte, then (u16 name, u16 type, f32) per field up to a 0 name.
  floats(at: number, type: string): ReadonlyMap<string, number> {
    const { start, length } = this.value(at, type);
    const end = start + length;
    const fields = new Map<string, number>();
    let field = start + 1;
    for (;;) {
      if (field + 2 > end) this.reader.fail(`a ${type} has no end`, field);
      if (this.reader.u16(field) === 0) break;
      if (field + 8 > end) this.reader.fail(`a ${type} field runs past its value`, field);
      const name = this.nameAt(field);
      if (this.nameAt(field + 2) !== "Float")
        this.reader.fail(`a ${type} field is not a Float`, field);
      fields.set(name, this.reader.f32(field + 4, `${type} ${name}`));
      field += 8;
    }
    if (field + 2 !== end) this.reader.fail(`a ${type} has bytes after its fields`, field);
    return fields;
  }
}

// Checked before the bytes, since a list of repeated entries compresses into a small file.
function limit(reader: SaveReader, count: number, most: number, what: string, at: number): void {
  if (count > most) reader.fail(`${count} ${what} exceed the limit of ${most}`, at);
}

function field(
  tree: SaveTree,
  fields: ReadonlyMap<string, number>,
  name: string,
  at: number,
): number {
  return fields.get(name) ?? tree.reader.fail(`the player has no ${name}`, at);
}

function readPlayer(tree: SaveTree, universe: number, manager: number | undefined): SavePlayer {
  const player = tree.requireChild(universe, "Player");
  const positionAt = tree.requireChild(player, "position");
  const rotationAt = tree.requireChild(player, "rotation");
  const position = tree.floats(positionAt, "Vector");
  const rotation = tree.floats(rotationAt, "EulerAngles");
  return {
    x: field(tree, position, "X", positionAt),
    y: field(tree, position, "Y", positionAt),
    z: field(tree, position, "Z", positionAt),
    yaw: field(tree, rotation, "Yaw", rotationAt),
    level:
      manager === undefined ? undefined : readLevel(tree, manager, universe + tree.size(universe)),
  };
}

// The first `PORP name` from `from` to `end`, of `type` when one is given. The decoder's scans:
// entity stores are opaque streams that the variable index does not divide.
function findProperty(
  tree: SaveTree,
  from: number,
  end: number,
  name: string,
  type: string | undefined,
): number | undefined {
  const reader: SaveReader = tree.reader;
  if (!tree.hasName(name) || (type !== undefined && !tree.hasName(type))) return undefined;
  const bytes = reader.bytes;
  for (
    let at = bytes.indexOf(0x50, from);
    at !== -1 && at + 12 <= end;
    at = bytes.indexOf(0x50, at + 1)
  ) {
    if (
      reader.is(at, "PORP") &&
      tree.names[reader.u16(at + 4) - 1] === name &&
      (type === undefined || tree.names[reader.u16(at + 6) - 1] === type)
    ) {
      return at;
    }
  }
  return undefined;
}

// The handle holds a CR2W property list after 9 bytes (u8, u8, u32, u16 class name, u8).
function readLevel(tree: SaveTree, at: number, end: number): number | undefined {
  const reader: SaveReader = tree.reader;
  const start = at + 12;
  const stop = start + reader.u32(at + 8);
  if (stop > end) reader.fail("the levelManager runs past the universe block", at);
  if (stop - start < 9 || tree.nameAt(start + 6) !== "W3LevelManager") {
    reader.fail("the levelManager handle is not a W3LevelManager", start);
  }
  for (let property = start + 9; ;) {
    if (property + 2 > stop) reader.fail("the levelManager properties have no end", property);
    if (reader.u16(property) === 0) return undefined;
    if (property + 8 > stop) reader.fail("a levelManager property runs past its value", property);
    const size = reader.u32(property + 4);
    if (size < 4 || property + 4 + size > stop) {
      reader.fail("a levelManager property runs past its value", property);
    }
    if (tree.nameAt(property) === "level" && tree.nameAt(property + 2) === "Int32" && size === 8) {
      return reader.i32(property + 8);
    }
    property += 4 + size;
  }
}

interface StoredItem extends SaveRow {
  readonly seed: number;
  readonly uid: number;
  readonly abilitiesAt: number;
}

interface EquippedCopy extends EquippedItem {
  readonly uid: number;
}

interface EntityInventory {
  readonly items: ReadonlyArray<StoredItem>;
  readonly equipped: ReadonlyArray<EquippedCopy>;
}

// Only the single-component layout is known. A store can also have no inventory component.
function findInventory(tree: SaveTree, stream: number, end: number): number | undefined {
  const reader: SaveReader = tree.reader;
  if (stream + 22 > end || reader.u32(stream + 2) !== end - stream - 6)
    reader.fail("the entity store's size disagrees with the index", stream);
  reader.expect(stream + 6, "SXAP");

  let at = stream + 22;
  while (at + 3 <= end) {
    let header: number;
    if (reader.is(at, "BLCK")) header = 10;
    else if (reader.is(at, "AVAL") || reader.is(at, "PORP")) header = 12;
    else {
      if (reader.u16(at) !== 0) tree.nameAt(at);
      const count = reader.u8(at + 2);
      if (count === 0 && at + 3 === end) return undefined;
      if (count !== 1 || at + 9 > end) reader.fail("invalid entity component list", at);
      return tree.nameAt(at + 7) === "CInventoryComponent" ? at + 11 : undefined;
    }
    if (at + header > end) reader.fail("a record header runs past its entity store", at);
    at += header + reader.u32(at + header - 4);
  }
  return reader.fail("the entity store has no component list", stream);
}

// docs/data-sources.md, Save files, Inventory.
function readItems(
  tree: SaveTree,
  countAt: number,
  end: number,
  saveVersion: number,
): ReadonlyArray<StoredItem> {
  const reader: SaveReader = tree.reader;
  if (countAt + 2 > end) reader.fail("the inventory header runs past its stream", countAt - 2);
  const count = reader.u16(countAt);
  const first = countAt + 2;
  // The least an item takes (docs/data-sources.md, Inventory): 28 bytes in version 64, 30 later.
  const least = saveVersion === 64 ? 28 : 30;
  if (count * least > end - first) {
    reader.fail(`an inventory of ${count} items has only ${end - first} bytes`, countAt);
  }
  const items: Array<StoredItem> = [];
  const need = (at: number, size: number): void => {
    if (at + size > end) reader.fail("an item runs past its inventory", at);
  };
  let at = first;
  for (let index = 0; index < count; index++) {
    need(at, 24);
    const item = tree.nameAt(at);
    const seed = reader.u16(at + 2);
    const flags = reader.u8(at + 4);
    const quantity = reader.u16(at + 17);
    // Attributes: u16 name, u32 value, u8 type each.
    let next = at + 24 + reader.u8(at + 23) * 7;
    need(next, 4);
    const uid = reader.u16(next);
    const enhancements = reader.u8(next + 2);
    next += 3;
    for (let enhancement = 0; enhancement < enhancements; enhancement++) {
      need(next, 7);
      next += 7 + reader.u8(next + 6) * 2;
    }
    need(next, 1);
    const abilitiesAt = next;
    next += 1 + reader.u8(next) * 2;
    if (saveVersion > 64) {
      for (;;) {
        if (next + 2 > end) reader.fail("an item's tags have no end", next);
        next += 2;
        if (reader.u16(next - 2) === 0) break;
      }
    } else if ((flags & 0x20) !== 0) {
      // Version 64 writes one tag, and only when flag 0x20 is set.
      next += 2;
    }
    need(next, 0);
    items.push({ item, quantity, seed, uid, abilitiesAt });
    at = next;
  }
  if (end - at !== 6) {
    reader.fail(
      `the inventory has ${end - at} bytes after its items, not 6 (a second component, or a save a mod edited)`,
      at,
    );
  }
  return items;
}

// `itemSlots`, one SItemUniqueId per EEquipmentSlots value (docs/data-sources.md, Inventory).
function readSlots(
  tree: SaveTree,
  stream: number,
  end: number,
  items: ReadonlyArray<StoredItem>,
): EntityInventory["equipped"] {
  const reader: SaveReader = tree.reader;
  const at = findProperty(tree, stream, end, "itemSlots", "array:2,0,SItemUniqueId");
  if (at === undefined) reader.fail("the inventory has no itemSlots", stream);
  const start = at + 12;
  const stop = start + reader.u32(at + 8);
  if (stop > end || stop - start < 4) reader.fail("itemSlots runs past its entity", at);
  const count = reader.u32(start);
  if (count !== SLOTS.length)
    reader.fail(`itemSlots has ${count} slots, not ${SLOTS.length}`, start);
  // A unique ID that two items share maps to undefined: no slot can say which one it holds.
  const byUid = new Map<number, StoredItem | undefined>();
  for (const row of items) byUid.set(row.uid, byUid.has(row.uid) ? undefined : row);
  const equipped: Array<EquippedCopy> = [];
  let property = start + 4;
  for (const slot of SLOTS) {
    let uid = 0;
    for (property += 1; ;) {
      if (property + 2 > stop) reader.fail("an item slot has no end", property);
      if (reader.u16(property) === 0) break;
      if (property + 8 > stop) reader.fail("an item slot runs past itemSlots", property);
      const size = reader.u32(property + 4);
      if (size < 4 || property + 4 + size > stop) {
        reader.fail("an item slot runs past itemSlots", property);
      }
      if (
        tree.nameAt(property) === "value" &&
        tree.nameAt(property + 2) === "Uint32" &&
        size === 8
      ) {
        uid = reader.u32(property + 8);
      }
      property += 4 + size;
    }
    property += 2;
    if (uid === 0) continue;
    if (slot === undefined) reader.fail("an item sits in EES_InvalidSlot", property);
    if (!byUid.has(uid)) {
      reader.fail(`the ${slot} slot holds item ${uid}, which the inventory lacks`, property);
    }
    const { item, seed, abilitiesAt } =
      byUid.get(uid) ??
      reader.fail(`the ${slot} slot holds item ${uid}, which two items share`, property);
    const abilities = new Map<string, number>();
    const abilityCount = reader.u8(abilitiesAt);
    for (let index = 0; index < abilityCount; index++) {
      const name = tree.nameAt(abilitiesAt + 1 + index * 2);
      abilities.set(name, (abilities.get(name) ?? 0) + 1);
    }
    equipped.push({ slot, item, uid, seed, abilities: [...abilities] });
  }
  if (property !== stop) reader.fail("itemSlots has bytes after its slots", property);
  return equipped;
}

function readKnownRecipes(tree: SaveTree, stream: number | undefined): ReadonlyArray<string> {
  if (stream === undefined) return [];
  const reader: SaveReader = tree.reader;
  const end = stream + tree.size(stream);
  const recipes: Array<string> = [];
  for (const name of ["alchemyRecipes", "craftingSchematics"]) {
    const at = findProperty(tree, stream, end, name, undefined);
    if (at === undefined) continue;
    const type = tree.nameAt(at + 6);
    if (type !== "array:2,0,CName")
      reader.fail(`${name} has type ${type}, expected array:2,0,CName`, at);
    const start = at + 12;
    const size = reader.u32(at + 8);
    if (size < 4 || start + size > end) reader.fail(`${name} runs past its entity`, at);
    const count = reader.u32(start);
    limit(reader, count, SAVE_LIST_LIMIT, "recipes", start);
    if (count * 2 !== size - 4) {
      reader.fail(`${name} lists ${count} recipes in ${size - 4} bytes`, start);
    }
    for (let index = 0; index < count; index++) {
      recipes.push(tree.nameAt(start + 4 + index * 2));
    }
  }
  return recipes;
}

function readEntityInventory(
  tree: SaveTree,
  stream: number | undefined,
  saveVersion: number,
): EntityInventory | undefined {
  if (stream === undefined) return undefined;
  const end = stream + tree.size(stream);
  const countAt = findInventory(tree, stream, end);
  if (countAt === undefined) return undefined;
  const items = readItems(tree, countAt, end, saveVersion);
  const equipped = readSlots(tree, stream, end, items);
  return { items, equipped };
}

const row = ({ item, quantity }: StoredItem): SaveRow => ({ item, quantity });

// Geralt's store is the one with `levelManager`; the shared stash is the inventory of the horse
// manager (W3HorseManager, the only class with `horseAbilities`), less the gear the horse wears.
function readInventory(
  tree: SaveTree,
  universe: number,
  playerStore: number | undefined,
  saveVersion: number,
): SaveInventory | undefined {
  const player = readEntityInventory(tree, playerStore, saveVersion);
  if (player === undefined) return undefined;
  const end = universe + tree.size(universe);
  const abilities = findProperty(tree, universe, end, "horseAbilities", undefined);
  const horse = readEntityInventory(tree, tree.streamAround(abilities), saveVersion);
  const worn = new Set(horse?.equipped.map(({ uid }) => uid));
  return {
    items: player.items.map(row),
    equipped: [...player.equipped, ...(horse?.equipped ?? [])].map(
      ({ slot, item, seed, abilities }) => ({ slot, item, seed, abilities }),
    ),
    stash: horse?.items.filter(({ uid }) => !worn.has(uid)).map(row),
  };
}

function readJournal(tree: SaveTree): ReadonlyArray<SaveJournalEntry> {
  const manager = tree.requireRoot("CJournalManager");
  const list = tree.requireChild(manager, "JActiveEntries");
  // The least an entry can be: its block, a path block with one CGUID, and the status.
  const { count, first, end } = tree.listSize(list, 4 + 4 + 22 + 8);
  const entries: Array<SaveJournalEntry> = [];
  let at = first;
  for (let index = 0; index < count; index++) {
    if (at >= end) tree.reader.fail("the journal has fewer entries than its Size", at);
    if (tree.nameAt(at + 2) !== "SJournalEntryStatus")
      tree.reader.fail("a journal entry has another name", at);
    entries.push(readEntry(tree, at));
    at += tree.size(at);
  }
  if (at !== end) tree.reader.fail("the journal has more entries than its Size", at);
  return entries;
}

function readEntry(tree: SaveTree, entry: number): SaveJournalEntry {
  const path = tree.requireChild(entry, "path");
  const guids: Array<string> = [];
  for (const child of tree.children(path)) {
    if (tree.reader.is(child, "VL") && tree.nameAt(child + 2) === "guid")
      guids.push(tree.guid(child));
  }
  const guid = guids.at(-1) ?? tree.reader.fail("a journal path has no GUID", path);
  const statusAt = tree.fixed(tree.requireChild(entry, "status"), "EJournalStatus", 2);
  const name = tree.nameAt(statusAt);
  const status =
    STATUSES.get(name) ?? tree.reader.fail(`the journal status ${name} is unknown`, statusAt);
  return { guid, parent: guids.at(-2), status };
}

function readTags(tree: SaveTree, manager: number, name: string): ReadonlyArray<string> {
  const list = tree.requireChild(manager, name);
  const { count, first, end } = tree.listSize(list, 8);
  const tags: Array<string> = [];
  let at = first;
  for (let index = 0; index < count; index++, at += 8) {
    tree.reader.expect(at, "VL");
    if (tree.nameAt(at + 2) !== "MapPinTag" || tree.nameAt(at + 4) !== "CName") {
      tree.reader.fail(`${name} holds something other than a MapPinTag CName`, at);
    }
    tags.push(tree.nameAt(at + 6));
  }
  if (at !== end) tree.reader.fail(`${name} has more tags than its Size`, at);
  return tags;
}

// `SS`, u32 payload size, `SXAP` and three u32, u32 count, then 19 bytes per container.
function readContainers(tree: SaveTree): ReadonlyArray<SaveContainer> {
  const reader: SaveReader = tree.reader;
  const block = tree.requireRoot("ContainerManagerSaveInfo");
  const [stream] = tree.children(block);
  if (stream === undefined || !reader.is(stream, "SS"))
    reader.fail("the container list is not a stream", block);
  const end = stream + tree.size(stream);
  if (reader.u32(stream + 2) !== end - stream - 6)
    reader.fail("the container stream's size disagrees with the index", stream);
  reader.expect(stream + 6, "SXAP");
  const count = reader.u32(stream + 22);
  limit(reader, count, SAVE_LIST_LIMIT, "containers", stream + 22);
  const first = stream + 26;
  if (count * 19 > end - first)
    reader.fail(`the container list of ${count} has only ${end - first} bytes`, stream + 22);
  const containers: Array<SaveContainer> = [];
  for (let index = 0, at = first; index < count; index++, at += 19) {
    const flag = reader.u8(at);
    if (flag > 1) reader.fail(`a container's dynamic flag is ${flag}`, at);
    containers.push({ dynamic: flag === 1, guid: tree.guidAt(at + 1) });
  }
  if (first + count * 19 !== end)
    reader.fail("the container list has bytes after its entries", first + count * 19);
  return containers;
}

// Limit the text cloned to the page and stored in IndexedDB (106,123 bytes in the newest save).
const FACT_TEXT_LIMIT = 1 << 20;

// The facts database's names, each a length byte (bit 7 set: one byte per character; bit 6 set:
// more length follows in 7-bit bytes, as in a CR2W string) and the text.
function factNameRange(reader: SaveReader, at: number, end: number) {
  if (at >= end) reader.fail("missing fact name", at);
  const header = reader.u8(at);
  if ((header & 0x80) === 0) reader.fail("a fact name is not one byte per character", at);
  let length = header & 0x3f;
  let next = at + 1;
  for (let shift = 6, more = (header & 0x40) !== 0; more; shift += 7) {
    if (shift >= 20 || next >= end) reader.fail("a fact name's length runs on", at);
    const byte = reader.u8(next);
    length |= (byte & 0x7f) << shift;
    more = (byte & 0x80) !== 0;
    next += 1;
  }
  if (next + length + 4 > end) reader.fail("a fact runs past the facts", at);
  return { start: next, length };
}

// `SS`, `SXAP`, three u32, `SBDF`, u32 count, per fact a name, a u16, a u16 entry count and 10
// bytes per entry, then `EBDF`. Returns the facts that hold an entry, which `FactsDoesExist` finds.
function readFactsTable(tree: SaveTree): ReadonlyArray<string> | undefined {
  const reader: SaveReader = tree.reader;
  const block = tree.root("facts");
  if (block === undefined) return undefined;
  reader.expect(block, "BS");
  const stream = block + 4;
  const end = block + tree.size(block);
  if (stream + 34 > end || !reader.is(stream, "SS") || stream + tree.size(stream) !== end)
    reader.fail("the facts are not a stream", block);
  if (reader.u32(stream + 2) !== end - stream - 6)
    reader.fail("the facts stream's size disagrees with the index", stream);
  reader.expect(stream + 6, "SXAP");
  reader.expect(stream + 22, "SBDF");
  const count = reader.u32(stream + 26);
  limit(reader, count, SAVE_LIST_LIMIT, "facts", stream + 26);
  const last = end - 4;
  if (count * 5 > last - (stream + 30))
    reader.fail(`the facts list of ${count} has only ${last - stream - 30} bytes`, stream + 26);
  const facts: Array<string> = [];
  let textBytes = 0;
  let at = stream + 30;
  for (let index = 0; index < count; index++) {
    const { start, length } = factNameRange(reader, at, last);
    const next = start + length;
    const entries = reader.u16(next + 2);
    at = next + 4 + entries * 10;
    if (at > last) reader.fail("fact entries run past the facts", next);
    if (entries === 0) continue;
    textBytes += length;
    limit(reader, textBytes, FACT_TEXT_LIMIT, "bytes of fact names", start);
    facts.push(reader.text(start, length, "a fact name"));
  }
  if (at !== last) reader.fail("the facts list has bytes after its entries", at);
  reader.expect(last, "EBDF");
  return facts;
}

function readCards(
  tree: SaveTree,
  manager: number,
  name: string,
  item: string,
): Array<readonly [number, number]> {
  const list = tree.requireChild(manager, name);
  const { count, first, end } = tree.listSize(list, 4 + 10 + 10);
  const cards: Array<readonly [number, number]> = [];
  let at = first;
  for (let index = 0; index < count; index++) {
    if (at >= end) tree.reader.fail(`${name} has fewer cards than its Size`, at);
    if (tree.nameAt(at + 2) !== item)
      tree.reader.fail(`${name} holds something other than ${item}`, at);
    const card = tree.reader.i32(tree.fixed(tree.requireChild(at, "cardIndex"), "Int32", 4));
    const copies = tree.reader.i32(tree.fixed(tree.requireChild(at, "numCopies"), "Int32", 4));
    cards.push([card, copies]);
    at += tree.size(at);
  }
  if (at !== end) tree.reader.fail(`${name} has more cards than its Size`, at);
  return cards;
}

function readTrackedQuest(tree: SaveTree): string | undefined {
  const manager = tree.root("CWitcherJournalManager");
  const tracked = manager === undefined ? undefined : tree.child(manager, "JTrackedQuest");
  const guid = tracked === undefined ? undefined : tree.child(tracked, "guid");
  if (guid === undefined) return undefined;
  const text = tree.guid(guid);
  // An all-zero GUID means no quest is tracked.
  return text === "00000000-00000000-00000000-00000000" ? undefined : text;
}

function readMapPins(tree: SaveTree): MapPins {
  const maps = tree.requireRoot("CCommonMapManager");
  return {
    known: readTags(tree, maps, "KnownMapPinTags"),
    discovered: readTags(tree, maps, "DiscoveredMapPinTags"),
    disabled: readTags(tree, maps, "DisabledMapPinTags"),
  };
}

function readGwent(tree: SaveTree) {
  const gwent = tree.requireRoot("CR4GwintManager");
  return [
    ...readCards(tree, gwent, "SBCollectionCardSize", "SBCollectionCard"),
    ...readCards(tree, gwent, "SBLeaderCollectionCardSize", "SBLeaderCollectionCard"),
  ];
}

function findPlayerStore(tree: SaveTree) {
  const universe = tree.requireRoot("universe");
  const manager = findProperty(
    tree,
    universe,
    universe + tree.size(universe),
    "levelManager",
    "handle:W3LevelManager",
  );
  return { universe, manager, stream: tree.streamAround(manager) };
}

export function readBody(body: Uint8Array, saveVersion: number): SaveBody {
  const tree = new SaveTree(body, saveVersion);
  const saveInfo = tree.requireRoot("saveInfo");
  const playthrough = tree.child(saveInfo, "playthroughId");
  const world = tree.requireChild(tree.requireRoot("worldInfo"), "world");
  const failures: Array<SaveBody["failures"][number]> = [];
  function readPart<A>(part: SavePart, read: () => A): A | undefined {
    try {
      return read();
    } catch (error) {
      if (!(error instanceof CorruptSave) || error.truncated) throw error;
      failures.push({ part, error });
      return undefined;
    }
  }

  // Share the store scan but keep a missing universe inside each dependent part's boundary.
  let store: ReturnType<typeof findPlayerStore> | undefined;
  const playerStore = () => (store ??= findPlayerStore(tree));
  return {
    playthrough: playthrough === undefined ? undefined : tree.string(playthrough),
    world: tree.string(world),
    player: readPart("player", () => {
      const { universe, manager } = playerStore();
      return readPlayer(tree, universe, manager);
    }),
    mapPins: readPart("mapPins", () => readMapPins(tree)),
    journal: readPart("journal", () => readJournal(tree)),
    trackedQuest: readPart("trackedQuest", () => readTrackedQuest(tree)),
    containers: readPart("containers", () => readContainers(tree)),
    gwent: readPart("gwent", () => readGwent(tree)),
    knownRecipes: readPart("recipes", () => readKnownRecipes(tree, playerStore().stream)),
    inventory: readPart("inventory", () => {
      const { universe, stream } = playerStore();
      return readInventory(tree, universe, stream, saveVersion);
    }),
    facts:
      saveVersion === 66 || saveVersion === 68
        ? readPart("facts", () => readFactsTable(tree))
        : undefined,
    failures,
  };
}

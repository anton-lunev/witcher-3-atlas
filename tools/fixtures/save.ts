import { compressLz4 } from "./lz4.ts";

// Writes a whole SNFH/FZLC/SAV3 save from a spec, following docs/data-sources.md, Save files.
// Every value comes from the spec; no byte is copied from a real save.

export type SaveFixtureStatus = "JS_Inactive" | "JS_Active" | "JS_Success" | "JS_Failed";

type SaveList = "journal" | "known" | "disabled" | "cards" | "leaders";

// A damage the decoder must report. `StringCount` with `fill` pads the table with empty names up
// to `count`, so the count fits the bytes; `NameZero` names worldInfo/world with index 0.
export type SaveFault =
  | { readonly _tag: "None" }
  | { readonly _tag: "StringCount"; readonly count: number; readonly fill: boolean }
  | { readonly _tag: "NameZero" }
  | { readonly _tag: "NoUniverse" }
  | { readonly _tag: "PlayerRotation" }
  | { readonly _tag: "ManagerType" }
  | { readonly _tag: "ManagerTypeIndex" }
  | { readonly _tag: "RecipeTypeIndex" }
  | { readonly _tag: "SlotsTypeIndex" }
  | { readonly _tag: "SlotsOverrun" }
  | { readonly _tag: "LevelType" }
  | { readonly _tag: "LevelSize" }
  | { readonly _tag: "LevelTrailer" }
  | { readonly _tag: "HorseHeader" }
  | { readonly _tag: "HorseType" }
  | { readonly _tag: "HorseSize" }
  | { readonly _tag: "SlotType" }
  | { readonly _tag: "SlotSize" }
  | { readonly _tag: "TrackedGuid" }
  | { readonly _tag: "DuplicateName"; readonly name: string }
  | {
      readonly _tag: "ListSize";
      readonly list: SaveList;
      readonly size: number;
    }
  | { readonly _tag: "ContainerCount"; readonly count: number }
  | { readonly _tag: "RootCount"; readonly count: number }
  | { readonly _tag: "VariableCount"; readonly count: number }
  | { readonly _tag: "DuplicateVariable" }
  | { readonly _tag: "ItemCount"; readonly count: number }
  | { readonly _tag: "RecipeCount"; readonly count: number }
  | { readonly _tag: "RecipeType" }
  | { readonly _tag: "RecipeNameZero" }
  | { readonly _tag: "ItemTrailer" }
  | { readonly _tag: "SlotCount"; readonly count: number }
  | { readonly _tag: "LostSlotItem" }
  // The entity has no itemSlots property.
  | { readonly _tag: "NoSlots" }
  // One byte follows the 32 slots inside itemSlots.
  | { readonly _tag: "SlotsTrailer" }
  // Every item declares 255 attributes, or every rune 255 enhancements.
  | { readonly _tag: "AttributeCount" }
  | { readonly _tag: "EnhancementCount" }
  // The last item's tags have no ending 0, and its inventory ends in bytes that are no 0 either.
  | { readonly _tag: "TagsNoEnd" }
  // The entity's one component is not an inventory.
  | { readonly _tag: "OtherComponent" }
  | { readonly _tag: "StateOutsideTable"; readonly store: "player" | "horse" }
  | { readonly _tag: "EntityRecordOverrun" }
  | { readonly _tag: "ComponentCount"; readonly count: number }
  | { readonly _tag: "MissingItemCount" }
  // One byte follows the last fact, before `EBDF`.
  | { readonly _tag: "FactsTrailer" };

const NO_FAULT: SaveFault = { _tag: "None" };

const listSize = (spec: SaveSpec, list: SaveList, size: number): number =>
  spec.fault._tag === "ListSize" && spec.fault.list === list ? spec.fault.size : size;

// One item of an inventory component, written as docs/data-sources.md, Save files, Inventory says.
export interface SaveFixtureItem {
  readonly name: string;
  readonly quantity: number;
  readonly uid: number;
  // The u16 that picks the copy's rolled stats; 0x1234 when absent.
  readonly seed?: number;
  // Version 64 writes at most one tag.
  readonly tags: ReadonlyArray<string>;
  readonly abilities: ReadonlyArray<string>;
  readonly runes: ReadonlyArray<string>;
}

// An entity with an inventory: its items, and [EEquipmentSlots index, unique ID] per filled slot.
export interface SaveFixtureInventory {
  readonly items: ReadonlyArray<SaveFixtureItem>;
  readonly slots: ReadonlyArray<readonly [number, number]>;
  // The name after the store's records, `breathing` in game version 29; absent writes None.
  readonly state?: string;
}

export interface SaveSpec {
  readonly saveVersion: number;
  readonly gameVersion: number;
  readonly resourceVersion: number;
  // Absent in version 64 saves from game version 18.
  readonly playthrough: string | undefined;
  // With "\" separators, as the game writes it.
  readonly world: string;
  readonly player: {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly yaw: number;
    readonly level: number | undefined;
  };
  // Each entry's path of GUIDs, from its journal group down to the entry.
  readonly journal: ReadonlyArray<{
    readonly path: ReadonlyArray<string>;
    readonly status: SaveFixtureStatus;
  }>;
  readonly known: ReadonlyArray<string>;
  readonly discovered: ReadonlyArray<string>;
  readonly disabled: ReadonlyArray<string>;
  readonly opened: ReadonlyArray<{ readonly guid: string; readonly dynamic: boolean }>;
  // The facts table, each fact with its number of entries; absent writes no `facts` block.
  readonly facts?: ReadonlyArray<{ readonly name: string; readonly entries: number }>;
  readonly cards: ReadonlyArray<readonly [number, number]>;
  readonly leaderCards: ReadonlyArray<readonly [number, number]>;
  // Absent writes an all-zero GUID, as the game does when no quest is tracked.
  readonly trackedQuest: string | undefined;
  readonly alchemyRecipes?: ReadonlyArray<string>;
  readonly craftingSchematics?: ReadonlyArray<string>;
  readonly extraFields?: boolean;
  readonly splitProperties?: boolean;
  readonly inlineProperties?: boolean;
  readonly extraStore?: {
    readonly before: "player" | "horse";
    readonly payload: Uint8Array;
    readonly size?: number;
  };
  // Geralt's inventory, in the store with the level manager, which needs a level.
  readonly inventory: SaveFixtureInventory | undefined;
  // The horse manager's inventory, which holds the stash.
  readonly horse: SaveFixtureInventory | undefined;
  // Bytes of a filler root; more than 1 MiB of body makes a save of two chunks.
  readonly padding: number;
  readonly fault: SaveFault;
}

const HEADER_SIZE = 3084;
const CHUNK_SIZE = 1_048_576;

class ByteWriter {
  #bytes = new Uint8Array(4096);
  #view = new DataView(this.#bytes.buffer);
  length = 0;

  // Returns where the `size` bytes go; it may replace `#bytes` and `#view`, so callers read
  // those only after calling it.
  #room(size: number): number {
    const at = this.length;
    if (at + size > this.#bytes.length) {
      const grown = new Uint8Array(Math.max(this.#bytes.length * 2, at + size));
      grown.set(this.#bytes);
      this.#bytes = grown;
      this.#view = new DataView(grown.buffer);
    }
    this.length += size;
    return at;
  }

  u8(value: number): this {
    const at = this.#room(1);
    this.#view.setUint8(at, value);
    return this;
  }

  u16(value: number): this {
    const at = this.#room(2);
    this.#view.setUint16(at, value, true);
    return this;
  }

  u32(value: number): this {
    const at = this.#room(4);
    this.#view.setUint32(at, value, true);
    return this;
  }

  i32(value: number): this {
    const at = this.#room(4);
    this.#view.setInt32(at, value, true);
    return this;
  }

  f32(value: number): this {
    const at = this.#room(4);
    this.#view.setFloat32(at, value, true);
    return this;
  }

  ascii(text: string): this {
    for (let index = 0; index < text.length; index++) this.u8(text.charCodeAt(index));
    return this;
  }

  bytes(bytes: Uint8Array): this {
    const at = this.#room(bytes.length);
    this.#bytes.set(bytes, at);
    return this;
  }

  setU32(at: number, value: number): void {
    this.#view.setUint32(at, value, true);
  }

  done(): Uint8Array {
    return this.#bytes.slice(0, this.length);
  }
}

// Name indexes are 1-based, in the order of first use.
class Names {
  readonly list: Array<string> = [];
  readonly #ids = new Map<string, number>();

  id(name: string): number {
    const known = this.#ids.get(name);
    if (known !== undefined) return known;
    this.list.push(name);
    this.#ids.set(name, this.list.length);
    return this.list.length;
  }
}

type SaveNode =
  | { readonly kind: "BS"; readonly name: string; readonly children: ReadonlyArray<SaveNode> }
  | {
      readonly kind: "VL";
      readonly name: string;
      readonly type: string;
      readonly value: Uint8Array;
      readonly nameId?: number;
    }
  | { readonly kind: "SS"; readonly payload: Uint8Array; readonly size?: number };

const block = (name: string, children: ReadonlyArray<SaveNode>): SaveNode => ({
  kind: "BS",
  name,
  children,
});

const variable = (name: string, type: string, value: Uint8Array): SaveNode => ({
  kind: "VL",
  name,
  type,
  value,
});

const build = (write: (writer: ByteWriter) => void): Uint8Array => {
  const writer = new ByteWriter();
  write(writer);
  return writer.done();
};

// Four little-endian u32s from the atlas's GUID text.
export function guidBytes(guid: string): Uint8Array {
  const groups = guid.split("-");
  if (groups.length !== 4 || groups.some((group) => !/^[0-9A-F]{8}$/.test(group))) {
    throw new Error(`${guid} is not four groups of eight upper-case hex digits`);
  }
  return build((writer) => {
    for (const group of groups) writer.u32(Number.parseInt(group, 16));
  });
}

const u32Value = (value: number) => build((writer) => writer.u32(value));
const i32Value = (value: number) => build((writer) => writer.i32(value));
const u16Value = (value: number) => build((writer) => writer.u16(value));
const sizeNode = (count: number) => variable("Size", "Uint32", u32Value(count));

function stringNode(spec: SaveSpec, name: string, text: string): SaveNode {
  if (spec.saveVersion === 64) {
    return variable(
      name,
      "StringAnsi",
      build((writer) =>
        writer
          .u8(text.length + 1)
          .ascii(text)
          .u8(0),
      ),
    );
  }
  if (text.length > 0x7f) throw new Error(`"${text}" is longer than a one-byte String holds`);
  return variable(
    name,
    "String",
    build((writer) => writer.u8(0x80 | text.length).ascii(text)),
  );
}

function floatsNode(
  names: Names,
  name: string,
  type: string,
  fields: ReadonlyArray<readonly [string, number]>,
): SaveNode {
  return variable(
    name,
    type,
    build((writer) => {
      writer.u8(0);
      for (const [field, value] of fields)
        writer.u16(names.id(field)).u16(names.id("Float")).f32(value);
      writer.u16(0);
    }),
  );
}

const sxap = (spec: SaveSpec, writer: ByteWriter): ByteWriter =>
  writer.ascii("SXAP").u32(spec.saveVersion).u32(spec.gameVersion).u32(spec.resourceVersion);

const SLOT_COUNT = 32;

function extraProperty(writer: ByteWriter, names: Names): void {
  writer.u16(names.id("future")).u16(names.id("FutureType")).u32(7).ascii("abc");
}

function slotsProperty(
  spec: SaveSpec,
  names: Names,
  slots: SaveFixtureInventory["slots"],
): Uint8Array {
  if (spec.fault._tag === "NoSlots") return new Uint8Array(0);
  const count = spec.fault._tag === "SlotCount" ? spec.fault.count : SLOT_COUNT;
  const value = build((writer) => {
    writer.u32(count);
    for (let index = 0; index < count; index++) {
      writer.u8(0);
      if (spec.extraFields) extraProperty(writer, names);
      const uid = slots.find(([slot]) => slot === index)?.[1];
      if (uid !== undefined) {
        const stored = spec.fault._tag === "LostSlotItem" ? uid + 1000 : uid;
        const type = spec.fault._tag === "SlotType" ? "Int32" : "Uint32";
        writer.u16(names.id("value")).u16(names.id(type));
        if (spec.fault._tag === "SlotSize") writer.u32(6).u16(stored);
        else writer.u32(8).u32(stored);
      }
      writer.u16(0);
    }
    if (spec.fault._tag === "SlotsTrailer") writer.u8(0);
  });
  return build((writer) =>
    writer
      .ascii("PORP")
      .u16(names.id("itemSlots"))
      .u16(spec.fault._tag === "SlotsTypeIndex" ? 0 : names.id("array:2,0,SItemUniqueId"))
      .u32(spec.fault._tag === "SlotsOverrun" ? 0xffffffff : value.length)
      .bytes(value),
  );
}

function writeItem(
  spec: SaveSpec,
  names: Names,
  writer: ByteWriter,
  item: SaveFixtureItem,
  last: boolean,
): void {
  if (spec.saveVersion === 64 && item.tags.length > 1) {
    throw new Error(`version 64 writes one tag, and ${item.name} has ${item.tags.length}`);
  }
  const flags = spec.saveVersion === 64 && item.tags.length === 1 ? 0x20 : 0;
  writer
    .u16(names.id(item.name))
    .u16(item.seed ?? 0x1234)
    .u8(flags)
    .u8(0)
    .u8(1);
  writer.bytes(new Uint8Array(6));
  writer.u16(names.id("Dye Default")).u16(names.id("dye_default"));
  writer.u16(item.quantity).f32(-1);
  writer
    .u8(spec.fault._tag === "AttributeCount" ? 255 : 1)
    .u16(names.id("is_initialized"))
    .u32(1)
    .u8(2);
  writer.u16(item.uid);
  writer.u8(item.runes.length);
  const enhanced = spec.fault._tag === "EnhancementCount" ? 255 : 1;
  for (const rune of item.runes) {
    writer.u16(names.id("rune")).u32(0).u8(enhanced).u16(names.id(rune));
  }
  writer.u8(item.abilities.length);
  for (const ability of item.abilities) writer.u16(names.id(ability));
  for (const tag of item.tags) writer.u16(names.id(tag));
  if (spec.saveVersion > 64 && !(last && spec.fault._tag === "TagsNoEnd")) writer.u16(0);
}

// An entity store: SXAP, a BLCK of the entity's properties, the name that ends the records, then
// one inventory component.
function entityStore(
  spec: SaveSpec,
  names: Names,
  properties: Uint8Array,
  inventory: SaveFixtureInventory,
  store: "player" | "horse",
): Uint8Array {
  return build((writer) => {
    sxap(spec, writer);
    if (store === "horse" && spec.fault._tag === "HorseHeader") writer.setU32(0, 0);
    if (spec.extraFields) {
      const nested = build((value) =>
        sxap(spec, value)
          .bytes(porp(names, "itemSlots", "array:2,0,SItemUniqueId", u32Value(0)))
          .u16(0),
      );
      writer.ascii("ROTS").u32(nested.length).bytes(nested).ascii("STOR");
      const decoy = porp(names, "itemSlots", "array:2,0,SItemUniqueId", u32Value(0));
      writer.bytes(porp(names, "futureData", "FutureType", decoy));
    }
    const slots = slotsProperty(spec, names, inventory.slots);
    const entity = build((value) => {
      if (spec.splitProperties)
        value.bytes(recordBlock(names, "Equipment", slots)).bytes(properties);
      else if (spec.extraFields) value.bytes(slots).bytes(properties);
      else value.bytes(properties).bytes(slots);
      if (!spec.inlineProperties) value.u16(0);
    });
    writer.bytes(spec.inlineProperties ? entity : recordBlock(names, "Entity", entity));
    const size = spec.fault._tag === "EntityRecordOverrun" ? 0xffffffff : 1;
    writer.ascii("AVAL").u16(names.id("a")).u16(names.id("Bool")).u32(size).u8(0);
    const state = inventory.state === undefined ? 0 : names.id(inventory.state);
    writer.u16(
      spec.fault._tag === "StateOutsideTable" && spec.fault.store === store ? 0xffff : state,
    );
    const component =
      spec.fault._tag === "OtherComponent" ? "CRadialComponent" : "CInventoryComponent";
    const components = spec.fault._tag === "ComponentCount" ? spec.fault.count : 1;
    writer.u8(components).u32(0).u16(names.id(component));
    if (spec.fault._tag === "MissingItemCount") return;
    const count = spec.fault._tag === "ItemCount" ? spec.fault.count : inventory.items.length;
    writer.u16(inventory.items.reduce((most, item) => Math.max(most, item.uid), 0) + 1).u16(count);
    inventory.items.forEach((item, index) =>
      writeItem(spec, names, writer, item, index === inventory.items.length - 1),
    );
    const trailer = new Uint8Array(spec.fault._tag === "ItemTrailer" ? 6 : 5);
    writer.u8(1).bytes(spec.fault._tag === "TagsNoEnd" ? trailer.fill(0xff) : trailer);
  });
}

const recordBlock = (names: Names, name: string, children: Uint8Array): Uint8Array =>
  build((writer) => writer.ascii("BLCK").u16(names.id(name)).u32(children.length).bytes(children));

const porp = (
  names: Names,
  name: string,
  type: string | undefined,
  value: Uint8Array,
): Uint8Array =>
  build((writer) =>
    writer
      .ascii("PORP")
      .u16(names.id(name))
      .u16(type === undefined ? 0 : names.id(type))
      .u32(value.length)
      .bytes(value),
  );

function recipeProperty(
  names: Names,
  name: string,
  items: ReadonlyArray<string>,
  fault: SaveFault,
): Uint8Array {
  const value = build((writer) => {
    writer.u32(fault._tag === "RecipeCount" ? fault.count : items.length);
    for (const item of items) writer.u16(fault._tag === "RecipeNameZero" ? 0 : names.id(item));
  });
  const type = fault._tag === "RecipeType" ? "Bool" : "array:2,0,CName";
  return porp(names, name, fault._tag === "RecipeTypeIndex" ? undefined : type, value);
}

// The decoy's opaque value can contain the bytes of a property without being one.
function worldStores(spec: SaveSpec, names: Names): ReadonlyArray<SaveNode> {
  const decoy = build((writer) => {
    sxap(spec, writer);
    if (spec.extraFields) {
      const fake = porp(names, "levelManager", "handle:W3LevelManager", u32Value(0));
      writer.bytes(porp(names, "futureData", "FutureType", fake));
    }
    writer
      .bytes(porp(names, "isEnabled", "Bool", Uint8Array.of(1)))
      .bytes(recipeProperty(names, "alchemyRecipes", ["Recipe for decoy"], NO_FAULT))
      .u16(0)
      .u8(0);
  });
  const stores: Array<SaveNode> = [{ kind: "SS", payload: decoy }];
  if (spec.extraStore?.before === "player") stores.push({ kind: "SS", ...spec.extraStore });
  if (spec.player.level !== undefined) {
    const handle = build((value) => {
      value.u8(0).u8(1).u32(5).u16(names.id("W3LevelManager")).u8(0);
      value.u16(names.id("owner")).u16(names.id("handle:W3PlayerWitcher")).u32(5).u8(1);
      if (spec.extraFields) extraProperty(value, names);
      const type = spec.fault._tag === "LevelType" ? "Uint32" : "Int32";
      value.u16(names.id("level")).u16(names.id(type));
      if (spec.fault._tag === "LevelSize") value.u32(6).u16(spec.player.level ?? 0);
      else value.u32(8).i32(spec.player.level ?? 0);
      value.u16(names.id("lastCustomLevel")).u16(names.id("Int32")).u32(8).i32(50);
      if (spec.extraFields) extraProperty(value, names);
      value.u16(0);
      if (spec.fault._tag === "LevelTrailer") value.u8(1);
    });
    const properties = build((writer) => {
      const type = spec.fault._tag === "ManagerType" ? "Bool" : "handle:W3LevelManager";
      writer.bytes(
        porp(
          names,
          "levelManager",
          spec.fault._tag === "ManagerTypeIndex" ? undefined : type,
          handle,
        ),
      );
      if (spec.extraFields) writer.bytes(porp(names, "futurePlayer", "Bool", Uint8Array.of(1)));
      for (const name of ["alchemyRecipes", "craftingSchematics"] as const) {
        const items = spec[name];
        if (items === undefined) continue;
        const recipes = recipeProperty(names, name, items, spec.fault);
        writer.bytes(spec.splitProperties ? recordBlock(names, "Recipes", recipes) : recipes);
      }
    });
    stores.push({
      kind: "SS",
      payload:
        spec.inventory === undefined
          ? build((writer) => sxap(spec, writer).bytes(properties).u16(0).u8(0))
          : entityStore(spec, names, properties, spec.inventory, "player"),
    });
  }
  if (spec.extraStore?.before === "horse") stores.push({ kind: "SS", ...spec.extraStore });
  if (spec.horse !== undefined) {
    const type = spec.fault._tag === "HorseType" ? "Bool" : "array:2,0,CName";
    const properties = build((writer) =>
      writer
        .bytes(
          porp(names, "horseAbilities", type, u32Value(spec.fault._tag === "HorseSize" ? 1 : 0)),
        )
        .bytes(recipeProperty(names, "craftingSchematics", ["Horse schematic"], NO_FAULT)),
    );
    stores.push({ kind: "SS", payload: entityStore(spec, names, properties, spec.horse, "horse") });
  }
  return stores;
}

function containerStore(spec: SaveSpec): Uint8Array {
  return build((writer) => {
    sxap(spec, writer).u32(
      spec.fault._tag === "ContainerCount" ? spec.fault.count : spec.opened.length,
    );
    for (const { guid, dynamic } of spec.opened)
      writer
        .u8(dynamic ? 1 : 0)
        .bytes(guidBytes(guid))
        .u16(0xffff);
  });
}

// A fact name's length: bit 7 for one byte per character, bit 6 when 7-bit bytes carry the rest.
function factName(writer: ByteWriter, name: string): void {
  writer.u8(0x80 | (name.length & 0x3f) | (name.length >= 0x40 ? 0x40 : 0));
  for (let rest = name.length >> 6; rest > 0; rest >>= 7)
    writer.u8((rest & 0x7f) | (rest >= 0x80 ? 0x80 : 0));
  writer.ascii(name);
}

function factsStore(spec: SaveSpec, facts: NonNullable<SaveSpec["facts"]>): Uint8Array {
  return build((writer) => {
    sxap(spec, writer).ascii("SBDF").u32(facts.length);
    for (const { name, entries } of facts) {
      factName(writer, name);
      writer.u16(0).u16(entries);
      for (let entry = 0; entry < entries; entry++)
        writer
          .u16(1)
          .f32(100 + entry)
          .f32(-1);
    }
    if (spec.fault._tag === "FactsTrailer") writer.u8(0);
    writer.ascii("EBDF");
  });
}

function tagsNode(names: Names, name: string, tags: ReadonlyArray<string>, size: number): SaveNode {
  return block(name, [
    sizeNode(size),
    ...tags.map((tag) => variable("MapPinTag", "CName", u16Value(names.id(tag)))),
  ]);
}

function cardsNode(
  name: string,
  item: string,
  cards: ReadonlyArray<readonly [number, number]>,
  size: number,
): SaveNode {
  return block(name, [
    sizeNode(size),
    ...cards.map(([card, copies]) =>
      block(item, [
        variable("cardIndex", "Int32", i32Value(card)),
        variable("numCopies", "Int32", i32Value(copies)),
      ]),
    ),
  ]);
}

function roots(spec: SaveSpec, names: Names): ReadonlyArray<SaveNode> {
  const world = stringNode(spec, "world", spec.world);
  const tracked =
    spec.trackedQuest === undefined ? new Uint8Array(16) : guidBytes(spec.trackedQuest);
  return [
    block("saveInfo", [
      stringNode(spec, "description", "fixture"),
      ...(spec.playthrough === undefined
        ? []
        : [stringNode(spec, "playthroughId", spec.playthrough)]),
      variable("count", "Uint32", u32Value(1)),
    ]),
    block("CJournalManager", [
      block("JActiveEntries", [
        sizeNode(listSize(spec, "journal", spec.journal.length)),
        ...spec.journal.map(({ path, status }) =>
          block("SJournalEntryStatus", [
            block(
              "path",
              path.flatMap((guid) => [
                variable("guid", "CGUID", guidBytes(guid)),
                stringNode(spec, "resource", "quests\\fixture.journal"),
                variable("flags", "Uint8", Uint8Array.of(0)),
              ]),
            ),
            variable("status", "EJournalStatus", u16Value(names.id(status))),
            variable("JEntryUnread", "Bool", Uint8Array.of(0)),
          ]),
        ),
      ]),
    ]),
    block("CWitcherJournalManager", [
      block("JTrackedQuest", [
        variable("guid", "CGUID", spec.fault._tag === "TrackedGuid" ? tracked.slice(1) : tracked),
      ]),
    ]),
    block("CCommonMapManager", [
      tagsNode(names, "KnownMapPinTags", spec.known, listSize(spec, "known", spec.known.length)),
      tagsNode(names, "DiscoveredMapPinTags", spec.discovered, spec.discovered.length),
      tagsNode(
        names,
        "DisabledMapPinTags",
        spec.disabled,
        listSize(spec, "disabled", spec.disabled.length),
      ),
    ]),
    block("CR4GwintManager", [
      cardsNode(
        "SBCollectionCardSize",
        "SBCollectionCard",
        spec.cards,
        listSize(spec, "cards", spec.cards.length),
      ),
      cardsNode(
        "SBLeaderCollectionCardSize",
        "SBLeaderCollectionCard",
        spec.leaderCards,
        listSize(spec, "leaders", spec.leaderCards.length),
      ),
    ]),
    block("worldInfo", [
      spec.fault._tag === "NameZero" && world.kind === "VL" ? { ...world, nameId: 0 } : world,
    ]),
    block("ContainerManagerSaveInfo", [{ kind: "SS", payload: containerStore(spec) }]),
    ...(spec.facts === undefined
      ? []
      : [block("facts", [{ kind: "SS", payload: factsStore(spec, spec.facts) }])]),
    block(spec.fault._tag === "NoUniverse" ? "other" : "universe", [
      block("Player", [
        floatsNode(names, "position", "Vector", [
          ["X", spec.player.x],
          ["Y", spec.player.y],
          ["Z", spec.player.z],
          ["W", 1],
        ]),
        floatsNode(
          names,
          "rotation",
          spec.fault._tag === "PlayerRotation" ? "Vector" : "EulerAngles",
          [
            ["Pitch", 0],
            ["Yaw", spec.player.yaw],
            ["Roll", 0],
          ],
        ),
      ]),
      variable("count", "Uint32", u32Value(1)),
      block("world", worldStores(spec, names)),
    ]),
    block("fixturePadding", [variable("padding", "array:2,0,Uint8", new Uint8Array(spec.padding))]),
  ];
}

function writeNode(
  writer: ByteWriter,
  node: SaveNode,
  names: Names,
  index: Array<readonly [number, number]>,
): void {
  const start = writer.length;
  switch (node.kind) {
    case "BS":
      writer.ascii("BS").u16(names.id(node.name));
      for (const child of node.children) writeNode(writer, child, names, index);
      break;
    case "VL":
      writer
        .ascii("VL")
        .u16(node.nameId ?? names.id(node.name))
        .u16(names.id(node.type))
        .bytes(node.value);
      break;
    case "SS":
      writer
        .ascii("SS")
        .u32(node.size ?? node.payload.length)
        .bytes(node.payload);
      break;
  }
  index.push([start, writer.length - start]);
}

export function writeBody(spec: SaveSpec): Uint8Array {
  const names = new Names();
  // Leave an earlier copy unreferenced so every use points at the second spelling.
  if (spec.fault._tag === "DuplicateName") names.list.push(spec.fault.name);
  const index: Array<readonly [number, number]> = [];
  const writer = new ByteWriter();
  writer.ascii("SAV3").u32(spec.saveVersion).u32(spec.gameVersion).u32(spec.resourceVersion);
  const rootNodes = roots(spec, names);
  const rootOffsets = rootNodes.map((node) => {
    const at = writer.length;
    writeNode(writer, node, names, index);
    return [node.kind === "BS" ? names.id(node.name) : 0, at] as const;
  });

  const rootIndex = writer.length;
  writer.ascii("RB").u32(spec.fault._tag === "RootCount" ? spec.fault.count : rootOffsets.length);
  for (const [name, at] of rootOffsets) writer.u16(name).u32(HEADER_SIZE + at);

  const table = writer.length;
  writer
    .ascii("NMMANU")
    .u32(spec.fault._tag === "StringCount" ? spec.fault.count : names.list.length)
    .u32(0);
  for (const name of names.list) writer.u8(name.length).ascii(name);
  if (spec.fault._tag === "StringCount" && spec.fault.fill) {
    writer.bytes(new Uint8Array(Math.max(0, spec.fault.count - names.list.length)));
  }
  writer.u32(0);

  writer
    .ascii("ENOD")
    .u32(HEADER_SIZE + table)
    .u32(HEADER_SIZE + rootIndex);
  writer.ascii("SC");
  const variables = writer.length;
  const entries =
    spec.fault._tag === "DuplicateVariable" ? [...index, ...index.slice(0, 1)] : index;
  writer.u32(spec.fault._tag === "VariableCount" ? spec.fault.count : entries.length);
  for (const [at, size] of entries) writer.u32(HEADER_SIZE + at).u32(size);
  writer.u32(HEADER_SIZE + variables).ascii("SE");
  return writer.done();
}

// The body in chunks of 1 MiB, each one LZ4 block, behind a header of 3,084 bytes.
export function writeContainer(body: Uint8Array): Uint8Array {
  const chunks: Array<{ readonly bytes: Uint8Array; readonly size: number }> = [];
  for (let at = 0; at < body.length || chunks.length === 0; at += CHUNK_SIZE) {
    const part = body.subarray(at, at + CHUNK_SIZE);
    chunks.push({ bytes: compressLz4(part), size: part.length });
  }
  const writer = new ByteWriter();
  writer.ascii("SNFHFZLC").u32(chunks.length).u32(HEADER_SIZE);
  let next = HEADER_SIZE;
  chunks.forEach((chunk, index) => {
    next += chunk.bytes.length;
    writer
      .u32(chunk.bytes.length)
      .u32(chunk.size)
      .u32(index === chunks.length - 1 ? 0 : next);
  });
  writer.bytes(new Uint8Array(HEADER_SIZE - writer.length));
  for (const chunk of chunks) writer.bytes(chunk.bytes);
  return writer.done();
}

export const writeSave = (spec: SaveSpec): Uint8Array => writeContainer(writeBody(spec));

// The save the fixture game root carries, and the variants lanes 3 to 5 test against.
export const FIXTURE_SAVE: SaveSpec = {
  saveVersion: 68,
  gameVersion: 29,
  resourceVersion: 164,
  playthrough: "0123456789abcdef",
  world: "levels\\fixture_land\\fixture_land.w2w",
  player: { x: 120.5, y: -64.25, z: 3.5, yaw: 90, level: 12 },
  journal: [
    { path: ["0000000A-0000000B-0000000C-0000000D"], status: "JS_Active" },
    {
      path: ["0000000A-0000000B-0000000C-0000000D", "00000001-00000002-00000003-00000004"],
      status: "JS_Active",
    },
    {
      path: [
        "0000000A-0000000B-0000000C-0000000D",
        "00000001-00000002-00000003-00000004",
        "00000005-00000006-00000007-00000008",
      ],
      status: "JS_Success",
    },
  ],
  known: ["fixture_camp"],
  // fixture_crossing is the fixture region's signpost, so an import of this save finds a pin.
  discovered: ["fixture_signpost", "fixture_crossing"],
  disabled: ["fixture_camp"],
  opened: [
    { guid: "C0000001-C0000002-C0000003-C0000004", dynamic: false },
    { guid: "D0000001-D0000002-D0000003-D0000004", dynamic: true },
  ],
  cards: [[1, 2]],
  leaderCards: [[1001, 1]],
  trackedQuest: "00000001-00000002-00000003-00000004",
  inventory: {
    items: [
      {
        name: "Fixture sword",
        quantity: 1,
        uid: 1,
        tags: ["steelsword"],
        abilities: ["fixture_edge"],
        runes: ["Fixture rune"],
      },
      { name: "Fixture armour", quantity: 1, uid: 2, tags: ["Armor"], abilities: [], runes: [] },
      { name: "Fixture bolt", quantity: 30, uid: 3, tags: [], abilities: [], runes: [] },
      {
        name: "Fixture herb",
        quantity: 7,
        uid: 5,
        tags: [],
        abilities: ["fixture_alchemy", "fixture_weight"],
        runes: [],
      },
    ],
    // EES_SteelSword, EES_Armor and EES_Bolt.
    slots: [
      [2, 1],
      [3, 2],
      [17, 3],
    ],
  },
  horse: {
    items: [
      { name: "Fixture saddle", quantity: 1, uid: 1, tags: [], abilities: [], runes: [] },
      { name: "Fixture herb", quantity: 2, uid: 2, tags: [], abilities: [], runes: [] },
    ],
    // EES_HorseSaddle.
    slots: [[27, 1]],
  },
  padding: 0,
  fault: NO_FAULT,
};

export function fixtureSaves(): ReadonlyArray<{
  readonly name: string;
  readonly bytes: Uint8Array;
}> {
  const newest = writeSave(FIXTURE_SAVE);
  return [
    { name: "fixture-68.sav", bytes: newest },
    { name: "fixture-66.sav", bytes: writeSave({ ...FIXTURE_SAVE, saveVersion: 66 }) },
    {
      name: "fixture-64.sav",
      bytes: writeSave({ ...FIXTURE_SAVE, saveVersion: 64, gameVersion: 27, resourceVersion: 163 }),
    },
    {
      name: "fixture-64-no-playthrough.sav",
      bytes: writeSave({
        ...FIXTURE_SAVE,
        saveVersion: 64,
        gameVersion: 18,
        resourceVersion: 163,
        playthrough: undefined,
      }),
    },
    {
      name: "fixture-other-playthrough.sav",
      bytes: writeSave({ ...FIXTURE_SAVE, playthrough: "fedcba9876543210" }),
    },
    // A later game whose changed format the decoder cannot read yet.
    {
      name: "fixture-newer-game.sav",
      bytes: writeSave({
        ...FIXTURE_SAVE,
        gameVersion: 30,
        fault: { _tag: "NameZero" },
      }),
    },
    // Cut inside its only chunk, as a save still being written.
    { name: "fixture-truncated.sav", bytes: newest.slice(0, newest.length - 16) },
  ];
}

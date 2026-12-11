import { compressLz4 } from "./lz4.ts";

// Writes a whole SNFH/FZLC/SAV3 save from a spec, following docs/data-sources.md, Save files.
// Every value comes from the spec; no byte is copied from a real save.

export type SaveFixtureStatus = "JS_Inactive" | "JS_Active" | "JS_Success" | "JS_Failed";

// A damage the decoder must report. `StringCount` with `fill` pads the table with empty names up
// to `count`, so the count fits the bytes; `NameZero` names worldInfo/world with index 0.
export type SaveFault =
  | { readonly _tag: "None" }
  | { readonly _tag: "StringCount"; readonly count: number; readonly fill: boolean }
  | { readonly _tag: "NameZero" }
  | {
      readonly _tag: "ListSize";
      readonly list: "journal" | "known" | "cards";
      readonly size: number;
    }
  | { readonly _tag: "ContainerCount"; readonly count: number }
  | { readonly _tag: "RootCount"; readonly count: number }
  | { readonly _tag: "VariableCount"; readonly count: number }
  | { readonly _tag: "DuplicateVariable" };

const NO_FAULT: SaveFault = { _tag: "None" };

const listSize = (spec: SaveSpec, list: "journal" | "known" | "cards", size: number): number =>
  spec.fault._tag === "ListSize" && spec.fault.list === list ? spec.fault.size : size;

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
  readonly cards: ReadonlyArray<readonly [number, number]>;
  readonly leaderCards: ReadonlyArray<readonly [number, number]>;
  // Absent writes an all-zero GUID, as the game does when no quest is tracked.
  readonly trackedQuest: string | undefined;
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
  | { readonly kind: "SS"; readonly payload: Uint8Array };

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

// One entity store of the world: a PORP the scan must pass over, then the level manager's handle.
function worldStore(spec: SaveSpec, names: Names): Uint8Array {
  return build((writer) => {
    sxap(spec, writer);
    writer.ascii("PORP").u16(names.id("isEnabled")).u16(names.id("Bool")).u32(1).u8(1);
    if (spec.player.level === undefined) return;
    const handle = build((value) => {
      value.u8(0).u8(1).u32(5).u16(names.id("W3LevelManager")).u8(0);
      value.u16(names.id("owner")).u16(names.id("handle:W3PlayerWitcher")).u32(5).u8(1);
      value
        .u16(names.id("level"))
        .u16(names.id("Int32"))
        .u32(8)
        .i32(spec.player.level ?? 0);
      value.u16(names.id("lastCustomLevel")).u16(names.id("Int32")).u32(8).i32(50);
      value.u16(0);
    });
    writer.ascii("PORP").u16(names.id("levelManager")).u16(names.id("handle:W3LevelManager"));
    writer.u32(handle.length).bytes(handle);
  });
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
    block("CWitcherJournalManager", [block("JTrackedQuest", [variable("guid", "CGUID", tracked)])]),
    block("CCommonMapManager", [
      tagsNode(names, "KnownMapPinTags", spec.known, listSize(spec, "known", spec.known.length)),
      tagsNode(names, "DiscoveredMapPinTags", spec.discovered, spec.discovered.length),
      tagsNode(names, "DisabledMapPinTags", spec.disabled, spec.disabled.length),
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
        spec.leaderCards.length,
      ),
    ]),
    block("worldInfo", [
      spec.fault._tag === "NameZero" && world.kind === "VL" ? { ...world, nameId: 0 } : world,
    ]),
    block("ContainerManagerSaveInfo", [{ kind: "SS", payload: containerStore(spec) }]),
    block("universe", [
      block("Player", [
        floatsNode(names, "position", "Vector", [
          ["X", spec.player.x],
          ["Y", spec.player.y],
          ["Z", spec.player.z],
          ["W", 1],
        ]),
        floatsNode(names, "rotation", "EulerAngles", [
          ["Pitch", 0],
          ["Yaw", spec.player.yaw],
          ["Roll", 0],
        ]),
      ]),
      variable("count", "Uint32", u32Value(1)),
      block("world", [{ kind: "SS", payload: worldStore(spec, names) }]),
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
      writer.ascii("SS").u32(node.payload.length).bytes(node.payload);
      break;
  }
  index.push([start, writer.length - start]);
}

export function writeBody(spec: SaveSpec): Uint8Array {
  const names = new Names();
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
  discovered: ["fixture_signpost"],
  disabled: ["fixture_camp"],
  opened: [
    { guid: "C0000001-C0000002-C0000003-C0000004", dynamic: false },
    { guid: "D0000001-D0000002-D0000003-D0000004", dynamic: true },
  ],
  cards: [[1, 2]],
  leaderCards: [[1001, 1]],
  trackedQuest: "00000001-00000002-00000003-00000004",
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
    // Cut inside its only chunk, as a save still being written.
    { name: "fixture-truncated.sav", bytes: newest.slice(0, newest.length - 16) },
  ];
}

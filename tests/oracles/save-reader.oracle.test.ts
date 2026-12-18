import { isDeepStrictEqual } from "node:util";
import { oracleProperty } from "@tanstack/oracles";
import fc from "fast-check";
import { CorruptSave } from "../../src/data/schema.ts";
import { decodeSave } from "../../src/saves/decode.ts";
import { readBody } from "../../src/saves/formats/sav3.ts";
import { decodeLz4Block } from "../../src/saves/formats/lz4.ts";
import { singleByteText } from "../../tools/extract/cr2w-values.ts";
import { encodeLz4, expandLz4, literals, match } from "../../tools/fixtures/lz4.ts";
import {
  FIXTURE_SAVE,
  writeBody,
  writeContainer,
  writeSave,
  type SaveFault,
  type SaveSpec,
} from "../../tools/fixtures/save.ts";
import { cases, compare } from "./compare.ts";

const authority = "docs/data-sources.md, Save files, tests/saves/decoder.test.ts";
const decision = "Owner ruling D18, 2026-12-12";
type Sample<A> = A extends fc.Arbitrary<infer T> ? T : never;
const versions = [64, 66, 68] as const;
const status = {
  JS_Inactive: "inactive",
  JS_Active: "active",
  JS_Success: "success",
  JS_Failed: "failed",
};
const coordinate = fc.integer({ min: -100000, max: 100000 });
const valid = fc.record({
  version: fc.constantFrom(64, 66, 68),
  x: coordinate,
  y: coordinate,
  z: coordinate,
  yaw: fc.integer({ min: 0, max: 359 }),
  level: fc.option(fc.integer({ min: 1, max: 100 }), { nil: undefined }),
  id: fc.nat(),
  tracked: fc.boolean(),
  inventory: fc.boolean(),
  known: fc.array(fc.nat(), { maxLength: 10 }),
  cards: fc.array(fc.tuple(fc.nat(1000), fc.integer({ min: 1, max: 9 })), { maxLength: 8 }),
  journal: fc.array(fc.constantFrom("JS_Active", "JS_Inactive", "JS_Success", "JS_Failed"), {
    maxLength: 10,
  }),
  dynamic: fc.array(fc.boolean(), { maxLength: 10 }),
  quantities: fc.array(fc.integer({ min: 1, max: 65535 }), { maxLength: 8 }),
});
type Valid = Sample<typeof valid>;
const guid = (i: number) =>
  `${(i + 1).toString(16).padStart(8, "0").toUpperCase()}-11111111-22222222-33333333`;

function spec(h: Valid): SaveSpec {
  return {
    ...FIXTURE_SAVE,
    saveVersion: h.version,
    playthrough: h.id.toString(16).padStart(16, "0"),
    world: `levels\\zone_${h.id}\\zone.w2w`,
    player: { x: h.x / 4, y: h.y / 4, z: h.z / 4, yaw: h.yaw, level: h.level },
    known: h.known.map((n) => "tag_" + n),
    cards: h.cards,
    journal: h.journal.map((s, i) => ({
      status: s,
      path: Array.from({ length: i + 1 }, (_, j) => guid(j)),
    })),
    opened: h.dynamic.map((dynamic, i) => ({ guid: guid(i), dynamic })),
    trackedQuest: h.tracked ? guid(0) : undefined,
    inventory: h.inventory
      ? {
          items: h.quantities.map((quantity, i) => ({
            name: "Gear " + i,
            quantity,
            uid: i + 1,
            seed: (quantity * 7919 + i) & 0xffff,
            tags: [],
            abilities: [],
            runes: [],
          })),
          slots: h.quantities.length ? [[1, 1]] : [],
        }
      : undefined,
    horse: undefined,
  };
}

// The snapshot projects the last two GUIDs, static containers and worn item names from the spec.
function expected(h: Valid) {
  const s = spec(h);
  const { level, ...position } = s.player;
  return {
    _tag: "Decoded",
    snapshot: {
      saveVersion: s.saveVersion,
      playthrough: s.playthrough,
      world: s.world.replaceAll("\\", "/"),
      player: level === undefined ? position : s.player,
      known: s.known,
      discovered: s.discovered,
      disabled: s.disabled,
      journal: s.journal.map(({ path, status: k }) => ({
        guid: path.at(-1),
        ...(path.length > 1 ? { parent: path.at(-2) } : {}),
        status: status[k],
      })),
      opened: s.opened.filter((c) => !c.dynamic).map((c) => c.guid),
      gwent: [...s.cards, ...s.leaderCards],
      ...(s.trackedQuest ? { trackedQuest: s.trackedQuest } : {}),
      ...(level === undefined || !s.inventory
        ? {}
        : {
            inventory: {
              items: s.inventory.items.map(({ name, quantity }) => ({ item: name, quantity })),
              equipped: h.quantities.length
                ? [
                    {
                      slot: "silverSword",
                      item: "Gear 0",
                      seed: (h.quantities[0]! * 7919) & 0xffff,
                      abilities: [],
                    },
                  ]
                : [],
            },
          }),
    },
  };
}
oracleProperty({
  id: "save-round-trip",
  owns: ["src/saves/decode.ts#decodeSave"],
  law: {
    statement: "Each supported fixture decodes to its public snapshot.",
    authority,
    limits: "Quarter-metre coordinates, one worn slot, no horse. Paths up to ten GUIDs.",
  },
  histories: {
    arbitrary: valid,
    runs: 60,
    fixedSeeds: [711],
    states: versions.map(String),
    constructed: versions.map((version) => ({
      name: String(version),
      enters: [String(version)],
      build: (base: Valid) => ({
        ...base,
        version,
        level: 12,
        inventory: true,
        quantities: [1, 65535],
      }),
    })),
  },
  reached: (h: Valid) => [String(h.version)],
  ...compare(
    "snapshot",
    expected,
    (h: Valid) => decodeSave(writeSave(spec(h))),
    { _tag: "Corrupt" },
    { constructed: "68" },
  ),
});

const damageKinds = [
  "noise",
  "header",
  "body",
  "chunk",
  "clean",
  "legacy",
  "badId",
  "nonfinite",
  "shortCount",
] as const;
const damage = fc.record({
  kind: fc.constantFrom(...damageKinds),
  offset: fc.nat(65535),
  mask: fc.integer({ min: 1, max: 255 }),
  noise: fc.uint8Array({ maxLength: 256 }),
});
type Damage = Sample<typeof damage>;
const mutations = {
  histories: {
    arbitrary: damage,
    runs: 80,
    fixedSeeds: [1049],
    states: damageKinds,
    constructed: damageKinds.map((kind) => ({
      name: kind,
      enters: [kind],
      build: (base: Damage) => ({ ...base, kind }),
    })),
  },
  reached: (h: Damage) => [h.kind],
};
function damaged(h: Damage) {
  if (h.kind === "noise") return h.noise;
  if (h.kind === "clean") return writeSave(FIXTURE_SAVE);
  if (h.kind === "legacy")
    return writeSave({ ...FIXTURE_SAVE, saveVersion: 64, gameVersion: 18, playthrough: undefined });
  if (h.kind === "badId") return writeSave({ ...FIXTURE_SAVE, playthrough: "g123456789abcdef" });
  if (h.kind === "nonfinite")
    return writeSave({ ...FIXTURE_SAVE, player: { ...FIXTURE_SAVE.player, x: Number.NaN } });
  if (h.kind === "shortCount")
    return writeSave({ ...FIXTURE_SAVE, fault: { _tag: "ContainerCount", count: 1 } });
  const bytes = h.kind === "body" ? writeBody(FIXTURE_SAVE) : writeSave(FIXTURE_SAVE);
  const i =
    h.kind === "header"
      ? h.offset % 28
      : h.kind === "chunk"
        ? 3084 + (h.offset % (bytes.length - 3084))
        : h.offset % bytes.length;
  bytes[i] = (bytes[i] ?? 0) ^ h.mask;
  return h.kind === "body" ? writeContainer(bytes) : bytes;
}

oracleProperty({
  id: "save-total",
  owns: ["src/saves/decode.ts#decodeSave"],
  law: {
    statement: "Bytes always produce a decode result, even with a damaged chunk or record.",
    authority,
    limits:
      "Noise, invalid IDs, counts and floats, legacy saves and byte mutations before and after compression.",
  },
  ...mutations,
  ...compare(
    "returns result",
    () => true,
    (h: Damage) => {
      const result = decodeSave(damaged(h));
      if (h.kind === "legacy") return result._tag === "UnsupportedVersion";
      if (h.kind === "badId") return result._tag === "Corrupt";
      if (h.kind === "nonfinite" || h.kind === "shortCount") {
        const part = h.kind === "nonfinite" ? "player" : "containers";
        return result._tag === "Decoded" && result.snapshot.unread?.[0]?.part === part;
      }
      return ["Decoded", "UnsupportedVersion", "NewerGame", "Corrupt"].includes(result._tag);
    },
    false,
    { constructed: "body" },
  ),
});

function outcome(bytes: Uint8Array) {
  const r = decodeSave(bytes);
  if (r._tag === "Corrupt") return [r._tag, r.error.reason, r.error.offset, r.error.truncated];
  if (r._tag === "UnsupportedVersion") return [r._tag, r.error.saveVersion, r.error.gameVersion];
  return r;
}
oracleProperty({
  id: "save-views",
  owns: ["src/saves/decode.ts#decodeSave"],
  law: {
    statement: "Decoding a nonzero-offset view agrees with decoding its isolated copy.",
    authority,
    limits: "Sentinel padding around clean and damaged data.",
  },
  ...mutations,
  ...compare(
    "view equality",
    () => true,
    (h: Damage) => {
      const bytes = damaged(h);
      const start = 1 + (h.offset % 24);
      const padded = new Uint8Array(bytes.length + start + 7).fill(255);
      padded.set(bytes, start);
      const view = padded.subarray(start, start + bytes.length);
      return isDeepStrictEqual(outcome(view), outcome(view.slice()));
    },
    false,
    { constructed: "clean" },
  ),
});

oracleProperty({
  id: "save-error-offsets",
  owns: ["src/saves/decode.ts#decodeSave", "src/saves/formats/lz4.ts#decodeLz4Block"],
  law: {
    statement:
      "Corruption offsets are nonnegative integers. A bad LZ4 back-reference points at its offset relative to the supplied base.",
    authority,
    limits:
      "File offsets can address the inflated body. LZ4 offset incomplete, zero or out of bounds.",
  },
  ...mutations,
  ...compare(
    "offsets",
    ({ offset }: Damage) => [true, offset + 2, offset + 2],
    (h: Damage) => {
      const r = decodeSave(damaged(h));
      const ok =
        r._tag !== "Corrupt" || (Number.isSafeInteger(r.error.offset) && r.error.offset >= 0);
      function failureOffset(block: Uint8Array) {
        try {
          decodeLz4Block(block, 5, h.offset);
          return undefined;
        } catch (error) {
          if (!(error instanceof CorruptSave)) throw error;
          return error.offset;
        }
      }
      const invalid = encodeLz4([literals([1]), match(h.mask === 1 ? 0 : h.mask, 4)]);
      const cut = encodeLz4([literals([1]), match(1, 4)]).slice(0, -1);
      return [ok, failureOffset(invalid), failureOffset(cut)];
    },
    [false, -1],
    { constructed: "noise" },
  ),
});

const cut = fc.nat(65535);
const boundaries = [0, 1, 15, 16, 3083, 3084, 65535];
const complete = writeSave(FIXTURE_SAVE);
function truncation(bytes: Uint8Array) {
  const result = decodeSave(bytes);
  return result._tag === "Corrupt" ? [result._tag, result.error.truncated] : [result._tag];
}
oracleProperty({
  id: "save-prefix",
  owns: ["src/saves/decode.ts#decodeSave"],
  law: {
    statement: "Every proper prefix of a complete fixture is truncated.",
    authority,
    limits: "One-chunk fixture, cuts through the magic, header and chunk.",
  },
  histories: {
    arbitrary: cut,
    runs: 100,
    fixedSeeds: [113],
    states: boundaries.map(String),
    constructed: boundaries.map((n) => ({ name: String(n), enters: [String(n)], build: () => n })),
  },
  reached: (n: number) => (boundaries.includes(n) ? [String(n)] : []),
  ...compare(
    "prefix",
    () => ["Corrupt", true],
    (n: number) => truncation(complete.subarray(0, n === 65535 ? -1 : n % complete.length)),
    ["Corrupt", false],
    { constructed: "65535" },
  ),
});
oracleProperty({
  id: "save-append",
  owns: ["src/saves/decode.ts#decodeSave"],
  law: {
    statement: "Any trailing bytes are corruption and do not request a retry for truncation.",
    authority,
    limits: "One to 256 appended bytes.",
  },
  histories: {
    arbitrary: fc.uint8Array({ minLength: 1, maxLength: 256 }),
    runs: 50,
    fixedSeeds: [114],
    states: ["one"],
    constructed: [{ name: "single zero", enters: ["one"], build: () => Uint8Array.of(0) }],
  },
  reached: (appended: Uint8Array) => (appended.length === 1 ? ["one"] : []),
  ...compare(
    "append",
    () => ["Corrupt", false],
    (appended: Uint8Array) => truncation(Uint8Array.from([...complete, ...appended])),
    ["Corrupt", true],
    { constructed: "single zero" },
  ),
});

const limits = {
  names: 65535,
  roots: 1024,
  variables: 2097152,
  journal: 131072,
  known: 131072,
  cards: 131072,
  containers: 131072,
};
const counts = Object.entries(limits).flatMap(([field, max]) =>
  [max + 1, 0xffffffff].map((count) => ({ field, max, count })),
);
type Count = (typeof counts)[number];
function fault({ field, count }: Count): SaveFault {
  switch (field) {
    case "names":
      return { _tag: "StringCount", count, fill: false };
    case "roots":
      return { _tag: "RootCount", count };
    case "variables":
      return { _tag: "VariableCount", count };
    case "containers":
      return { _tag: "ContainerCount", count };
    case "known":
    case "journal":
    case "cards":
      return { _tag: "ListSize", list: field, size: count };
    default:
      throw new Error(field);
  }
}
oracleProperty({
  id: "save-limits",
  owns: ["src/saves/decode.ts#decodeSave"],
  law: {
    statement: "Over-limit counts fail before the reader walks entries or requests more data.",
    authority,
    limits: "First disallowed count and largest unsigned count per table or list.",
  },
  ...cases(counts, (h) => h.field),
  ...compare(
    "count rejection",
    ({ field, max, count }: Count) => [
      false,
      `${count} ${["journal", "cards", "known"].includes(field) ? "items" : field} exceed the limit of ${max}`,
    ],
    (h: Count) => {
      const spec = { ...FIXTURE_SAVE, fault: fault(h) };
      const r = decodeSave(writeSave(spec));
      const part = new Map([
        ["known", "mapPins"],
        ["cards", "gwent"],
        ["journal", "journal"],
        ["containers", "containers"],
      ]).get(h.field);
      if (part === undefined)
        return r._tag === "Corrupt" ? [r.error.truncated, r.error.reason] : r._tag;
      if (
        r._tag !== "Decoded" ||
        r.snapshot.unread?.length !== 1 ||
        r.snapshot.unread[0]?.part !== part
      )
        return r._tag;
      const error = readBody(writeBody(spec), spec.saveVersion).failures[0]?.error;
      return [error?.truncated, error?.reason];
    },
    [true, "truncated"],
  ),
});

const blocks = fc.record({
  bytes: fc.uint8Array({ minLength: 1, maxLength: 512 }),
  size: fc.integer({ min: 4, max: 1024 }),
  offset: fc.nat(511),
});
type Block = Sample<typeof blocks>;
const runs = [4, 15, 19, 33, 270, 529];
const sequences = {
  histories: {
    arbitrary: blocks,
    runs: 70,
    fixedSeeds: [371],
    states: runs.map(String),
    constructed: runs.map((size) => ({
      name: String(size),
      enters: [String(size)],
      build: (h: Block) => ({
        ...h,
        size,
        bytes: new Uint8Array(40).fill(7),
        offset: size % 2 === 0 ? 0 : 39,
      }),
    })),
  },
  reached: ({ size }: Block) => (runs.includes(size) ? [String(size)] : []),
};
function operations({ bytes, size, offset }: Block) {
  return [literals(bytes), match(1 + (offset % bytes.length), size)];
}
oracleProperty({
  id: "save-lz4",
  owns: ["src/saves/formats/lz4.ts#decodeLz4Block"],
  law: {
    statement:
      "Literal and repeated runs decode byte for byte, including overlapping matches and extended lengths.",
    authority,
    limits: "Fixture encoder, one match and a literal suffix.",
  },
  ...sequences,
  ...compare(
    "block bytes",
    (h: Block) => Array.from(expandLz4([...operations(h), literals(h.bytes)])),
    (h: Block) => {
      const ops = [...operations(h), literals(h.bytes)];
      const size = 2 * h.bytes.length + h.size;
      return Array.from(decodeLz4Block(encodeLz4(ops), size));
    },
    [],
    { constructed: "33" },
  ),
});
oracleProperty({
  id: "save-lz4-end",
  owns: ["src/saves/formats/lz4.ts#decodeLz4Block"],
  law: {
    statement: "A block may end with a match if it fills exactly the output.",
    authority: decision,
    limits: "Final match lengths from four to 1024.",
  },
  ...sequences,
  ...compare(
    "final match",
    (h: Block) => Array.from(expandLz4(operations(h))),
    (h: Block) => Array.from(decodeLz4Block(encodeLz4(operations(h)), h.bytes.length + h.size)),
    [],
    { constructed: "19" },
  ),
});

const duplicateNames = [
  "levelManager",
  "handle:W3LevelManager",
  "itemSlots",
  "array:2,0,SItemUniqueId",
  "horseAbilities",
  "MapPinTag",
  "CName",
  "world",
  "String",
  "status",
];
oracleProperty({
  id: "save-duplicate-names",
  owns: ["src/saves/decode.ts#decodeSave"],
  law: {
    statement: "An earlier duplicate spelling in the name table cannot change the snapshot.",
    authority: decision,
    limits: "Property names and types, map tags, ordinary variables.",
  },
  ...cases(duplicateNames, (n) => n),
  ...compare(
    "duplicate text",
    () => true,
    (name: string) => {
      const r = decodeSave(writeSave({ ...FIXTURE_SAVE, fault: { _tag: "DuplicateName", name } }));
      return r._tag === "Decoded" && isDeepStrictEqual(r, decodeSave(complete));
    },
    false,
  ),
});

const highBytes = Array.from({ length: 128 }, (_, i) => 128 + i);
oracleProperty({
  id: "save-latin1",
  owns: ["src/saves/decode.ts#decodeSave", "src/saves/formats/reader.ts#SaveReader.text"],
  law: {
    statement: "Save and extractor names map each high byte directly to the same code point.",
    authority: decision,
    limits: "All high bytes in name-table tags and world strings across supported versions.",
  },
  ...cases(versions, (v) => String(v)),
  ...compare(
    "byte mapping",
    () => [highBytes, highBytes, highBytes],
    (saveVersion: number) => {
      const chars = highBytes.map((n) => String.fromCharCode(n));
      const points = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
      const worlds = [chars.slice(0, 64), chars.slice(64)].map((part) => {
        const r = decodeSave(
          writeSave({ ...FIXTURE_SAVE, saveVersion, known: chars, world: part.join("") }),
        );
        return r._tag === "Decoded" ? r.snapshot : undefined;
      });
      return [
        points(singleByteText(Uint8Array.from(highBytes))),
        points(worlds[0]?.known?.join("") ?? ""),
        points(worlds.map((w) => w?.world).join("")),
      ];
    },
    [[128], [8364], [8364]],
  ),
});

const large = [65535, 131072];
oracleProperty({
  id: "save-existing-bounds",
  owns: ["src/saves/decode.ts#decodeSave"],
  law: {
    statement: "Valid highly compressed and high-count inputs have no additional cost cutoff.",
    authority: decision,
    limits:
      "A full name table, a maximum tag list and multi-chunk compressible padding. No timing claims.",
  },
  ...cases(large, (n) => String(n)),
  ...compare(
    "accepted limits",
    (n: number) => ["Decoded", n === 65535 ? 1 : n],
    (n: number) => {
      const s: SaveSpec =
        n === 65535
          ? {
              ...FIXTURE_SAVE,
              fault: { _tag: "StringCount", count: n, fill: true },
              padding: 1048576,
            }
          : { ...FIXTURE_SAVE, known: Array<string>(n).fill("camp") };
      const r = decodeSave(writeSave(s));
      return r._tag === "Decoded" ? [r._tag, r.snapshot.known?.length] : [r._tag];
    },
    ["Corrupt"],
  ),
});

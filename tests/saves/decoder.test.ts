import { describe, expect, test } from "vitest";
import type { CorruptSave, SaveDecodeResult } from "../../src/data/schema.ts";
import { decodeSave } from "../../src/saves/decode.ts";
import { SAVE_HEADER_SIZE } from "../../src/saves/formats/sav3.ts";
import { type SaveSpec, fixtureSaves, writeSave } from "../../tools/fixtures/save.ts";

const GROUP = "1A2B3C4D-00000001-00000002-00000003";
const QUEST = "51E57000-00000001-00000002-00000003";
const OBJECTIVE = "0B1EC700-00000001-00000002-00000003";
const FAILED = "FA11ED00-00000001-00000002-00000003";

const SPEC: SaveSpec = {
  saveVersion: 68,
  gameVersion: 29,
  resourceVersion: 164,
  playthrough: "6a7951290000aaaa",
  world: "levels\\novigrad\\novigrad.w2w",
  player: { x: 2510.5, y: 2418.75, z: 3.5, yaw: 35.5, level: 20 },
  journal: [
    { path: [GROUP], status: "JS_Inactive" },
    { path: [GROUP, QUEST], status: "JS_Active" },
    { path: [GROUP, QUEST, OBJECTIVE], status: "JS_Success" },
    { path: [GROUP, QUEST, FAILED], status: "JS_Failed" },
  ],
  known: ["mp_camp_1", "mp_nest_2"],
  discovered: ["mp_signpost_3", "mp_camp_1"],
  disabled: ["mp_camp_1"],
  opened: [
    { guid: "C0FFEE00-00000001-00000002-00000003", dynamic: false },
    { guid: "D1A0BC00-00000001-00000002-00000003", dynamic: true },
    { guid: "C0FFEE01-00000001-00000002-00000003", dynamic: false },
  ],
  cards: [
    [12, 2],
    [140, 1],
  ],
  leaderCards: [[1001, 1]],
  trackedQuest: QUEST,
  padding: 0,
  fault: "none",
};

const SNAPSHOT = {
  saveVersion: 68,
  playthrough: "6a7951290000aaaa",
  world: "levels/novigrad/novigrad.w2w",
  player: { x: 2510.5, y: 2418.75, z: 3.5, yaw: 35.5, level: 20 },
  known: ["mp_camp_1", "mp_nest_2"],
  discovered: ["mp_signpost_3", "mp_camp_1"],
  disabled: ["mp_camp_1"],
  journal: [
    { guid: GROUP, status: "inactive" },
    { guid: QUEST, parent: GROUP, status: "active" },
    { guid: OBJECTIVE, parent: QUEST, status: "success" },
    { guid: FAILED, parent: QUEST, status: "failed" },
  ],
  opened: ["C0FFEE00-00000001-00000002-00000003", "C0FFEE01-00000001-00000002-00000003"],
  gwent: [
    [12, 2],
    [140, 1],
    [1001, 1],
  ],
  trackedQuest: QUEST,
};

const corrupt = (result: SaveDecodeResult): CorruptSave => {
  if (result._tag !== "Corrupt") throw new Error(`expected Corrupt, got ${result._tag}`);
  return result.error;
};

const patched = (spec: SaveSpec, at: number, value: number): Uint8Array => {
  const bytes = writeSave(spec);
  new DataView(bytes.buffer).setUint32(at, value, true);
  return bytes;
};

describe("a supported save decodes to the spec's values", () => {
  test("version 68", () => {
    expect(decodeSave(writeSave(SPEC))).toEqual({ _tag: "Decoded", snapshot: SNAPSHOT });
  });

  test("version 66", () => {
    expect(decodeSave(writeSave({ ...SPEC, saveVersion: 66 }))).toEqual({
      _tag: "Decoded",
      snapshot: { ...SNAPSHOT, saveVersion: 66 },
    });
  });

  test("version 64, whose strings end with a NUL", () => {
    const spec = { ...SPEC, saveVersion: 64, gameVersion: 23, resourceVersion: 163 };
    expect(decodeSave(writeSave(spec))).toEqual({
      _tag: "Decoded",
      snapshot: { ...SNAPSHOT, saveVersion: 64 },
    });
  });

  test("a body of two chunks", () => {
    const bytes = writeSave({ ...SPEC, padding: 1_500_000 });
    expect(new DataView(bytes.buffer).getUint32(8, true)).toBe(2);
    expect(decodeSave(bytes)).toEqual({ _tag: "Decoded", snapshot: SNAPSHOT });
  });

  test("no level manager gives no level, and no tracked quest gives none", () => {
    const result = decodeSave(
      writeSave({ ...SPEC, player: { ...SPEC.player, level: undefined }, trackedQuest: undefined }),
    );
    const { trackedQuest: _, ...rest } = SNAPSHOT;
    expect(result).toEqual({
      _tag: "Decoded",
      snapshot: { ...rest, player: { x: 2510.5, y: 2418.75, z: 3.5, yaw: 35.5 } },
    });
  });

  test("the generated fixture saves", () => {
    const tags = Object.fromEntries(
      fixtureSaves().map(({ name, bytes }) => [name, decodeSave(bytes)._tag]),
    );
    expect(tags).toEqual({
      "fixture-68.sav": "Decoded",
      "fixture-66.sav": "Decoded",
      "fixture-64.sav": "Decoded",
      "fixture-64-no-playthrough.sav": "UnsupportedVersion",
      "fixture-other-playthrough.sav": "Decoded",
      "fixture-truncated.sav": "Corrupt",
    });
  });
});

describe("an unsupported save", () => {
  test("version 64 without a playthrough ID gives game version 18", () => {
    const spec = {
      ...SPEC,
      saveVersion: 64,
      gameVersion: 18,
      resourceVersion: 163,
      playthrough: undefined,
    };
    const result = decodeSave(writeSave(spec));
    expect(result._tag).toBe("UnsupportedVersion");
    if (result._tag === "UnsupportedVersion") {
      expect([result.error.saveVersion, result.error.gameVersion]).toEqual([64, 18]);
    }
  });

  test("version 70", () => {
    const result = decodeSave(writeSave({ ...SPEC, saveVersion: 70 }));
    expect(result._tag).toBe("UnsupportedVersion");
    if (result._tag === "UnsupportedVersion") {
      expect([result.error.saveVersion, result.error.gameVersion]).toEqual([70, 29]);
    }
  });
});

describe("a damaged save is corrupt", () => {
  test("a file cut inside a chunk is truncated", () => {
    const bytes = writeSave(SPEC);
    const error = corrupt(decodeSave(bytes.subarray(0, bytes.length - 20)));
    expect(error.truncated).toBe(true);
    expect(error.offset).toBe(bytes.length - 20);
  });

  test.each([
    ["a header size of 3,000", 12, 3000, "the header size 3000 is not 3084"],
    ["65 chunks", 8, 65, "the chunk count 65 is not 1 to 64"],
    [
      "a declared chunk of 2 MiB",
      20,
      2 * 1_048_576,
      "chunk 0 declares 2097152 bytes, more than 1 MiB",
    ],
  ])("%s", (_, at, value, reason) => {
    const error = corrupt(decodeSave(patched(SPEC, at, value)));
    expect(error).toMatchObject({ offset: at, reason, truncated: false });
  });

  test.each([
    ["string-count", /^the string table lists 2147483647 names in \d+ bytes$/],
    ["pin-size", /^a list of 1000002 items has only 16 bytes$/],
    ["name-zero", /^the name index 0 is outside the string table$/],
  ] as const)("the fault %s", (fault, reason) => {
    const error = corrupt(decodeSave(writeSave({ ...SPEC, fault })));
    expect(error.reason).toMatch(reason);
    expect(error.truncated).toBe(false);
    expect(error.offset).toBeGreaterThan(SAVE_HEADER_SIZE);
  });
});

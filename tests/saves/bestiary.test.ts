import { Schema } from "effect";
import { expect, test } from "vitest";
import { SaveSnapshot } from "../../src/data/schema.ts";
import { knownEntries, saveBestiaryOf } from "../../src/saves/bestiary.ts";
import { bestiary, DROWNER, PARAGRAPH_GUIDS, WOLF } from "../monsters/data.ts";

const [first = "", second = "", third = ""] = PARAGRAPH_GUIDS;
const withJournal = (journal: ReadonlyArray<object>, level?: number) =>
  Schema.decodeUnknownSync(SaveSnapshot)({
    saveVersion: 68,
    playthrough: "0123456789abcdef",
    world: "levels/fixture/fixture.w2w",
    player: { x: 0, y: 0, z: 0, yaw: 0, ...(level === undefined ? {} : { level }) },
    known: [],
    discovered: [],
    disabled: [],
    journal,
    opened: [],
    gwent: [],
  });

test("a save unlocks the journal GUIDs in any state but inactive, and knows the shipped entries among them", () => {
  const save = saveBestiaryOf(
    withJournal(
      [
        { guid: WOLF, parent: "BE570000-00000000-00000000-000000FF", status: "active" },
        { guid: first, parent: WOLF, status: "active" },
        { guid: second, parent: WOLF, status: "inactive" },
        { guid: third, parent: WOLF, status: "success" },
        { guid: "A0000000-00000000-00000000-00000009", status: "active" },
      ],
      24,
    ),
  );
  expect(save?.playerLevel).toBe(24);
  expect([...(save?.unlocked ?? [])].sort()).toStrictEqual(
    [WOLF, first, third, "A0000000-00000000-00000000-00000009"].sort(),
  );
  expect([...knownEntries(save!.unlocked!, bestiary)]).toStrictEqual([WOLF]);
  expect(knownEntries(save!.unlocked!, undefined).size).toBe(0);
  expect(knownEntries(new Set<string>([DROWNER]), bestiary).has(bestiary.entries[1]!.id)).toBe(
    true,
  );
});

test("an unread journal leaves the known filter unavailable but preserves enemy upscaling", () => {
  const { journal: _, ...rest } = withJournal([], 24);
  const save = saveBestiaryOf({ ...rest, unread: [{ part: "journal", reason: "damaged" }] });
  expect(save?.unlocked).toBeUndefined();
  expect(save?.playerLevel).toBe(24);
});

test("no snapshot tells nothing, and a save without a level gives no player level", () => {
  expect(saveBestiaryOf(undefined)).toBeUndefined();
  expect(saveBestiaryOf(withJournal([]))).toStrictEqual({
    unlocked: new Set(),
    playerLevel: undefined,
  });
});

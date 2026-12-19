import { expect, test } from "vitest";
import { migrateJournalKey, removeRetiredKeys } from "../../src/state/preferences.ts";

const storage = (entries: Record<string, string>) => {
  const map = new Map(Object.entries(entries));
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  };
};

test("an open journal from before the tabs opens the left panel on its tab once, and the old key goes", () => {
  const open = storage({ "atlas.questJournal": "true", "atlas.legendOpen": "false" });
  migrateJournalKey(open);
  expect(Object.fromEntries(open.map)).toEqual({
    "atlas.leftTab": '"quests"',
    "atlas.legendOpen": "true",
  });
  // A later visit, with the panel closed again, keeps the visitor's choice.
  open.map.set("atlas.legendOpen", "false");
  migrateJournalKey(open);
  expect(open.map.get("atlas.legendOpen")).toBe("false");

  const closed = storage({ "atlas.questJournal": "false", "atlas.legendOpen": "false" });
  migrateJournalKey(closed);
  expect(Object.fromEntries(closed.map)).toEqual({ "atlas.legendOpen": "false" });
});

test("the keys of settings that moved or went go, and nothing else", () => {
  const old = storage({
    "atlas.interiorsOnMap": "true",
    "atlas.groupPins": "true",
    "atlas.saveInvite.dismissed": "true",
    "atlas.interiorsOnMap.2": "true",
    "atlas.legendOpen": "false",
  });
  removeRetiredKeys(old);
  expect(Object.fromEntries(old.map)).toEqual({
    "atlas.interiorsOnMap.2": "true",
    "atlas.legendOpen": "false",
  });
});

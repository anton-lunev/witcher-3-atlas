import { test, expect } from "vitest";
import { bestiaryEntities, slugOf } from "../../src/monsters/slugs.ts";
import { bestiary, monsterStrings } from "./data.ts";

test("English bestiary names, including unnamed and duplicate entries, make unique stable links", () => {
  expect(slugOf("Griffins")).toBe("griffins");
  expect(slugOf("  Vélite’s Wolves! ")).toBe("velites-wolves");
  const [wolf, other] = bestiary.entries;
  const links = bestiaryEntities(bestiary, monsterStrings);
  expect([...links.byEntity.keys()]).toEqual(["bestiary/fixture-wolf", "bestiary/fixturedrowner"]);
  const duplicate = { ...wolf!, id: other!.id };
  const entries = [wolf!, duplicate];
  const same = bestiaryEntities({ ...bestiary, entries }, monsterStrings);
  expect(same.byEntity.size).toBe(entries.length);
  expect(bestiaryEntities({ ...bestiary, entries: entries.toReversed() }, monsterStrings)).toEqual(
    same,
  );
  for (const entry of entries) expect(same.byEntity.get(same.byId.get(entry.id)!)).toBe(entry.id);
});

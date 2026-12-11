import { test, expect } from "vitest";
import { bestiaryEntities, slugOf } from "../../src/monsters/slugs.ts";
import { parseRegionSearch } from "../../src/state/url.ts";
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
  expect(same.byId.get(wolf!.id)).toBe("bestiary/fixture-wolf");
  expect(same.byId.get(other!.id)).toBe(`bestiary/fixture-wolf-${other!.id.toLowerCase()}`);
  expect(bestiaryEntities({ ...bestiary, entries: entries.toReversed() }, monsterStrings)).toEqual(
    same,
  );
  for (const entry of entries) {
    const entity = same.byId.get(entry.id)!;
    expect(parseRegionSearch({ entity }).entity).toBe(entity);
    expect(same.byEntity.get(entity)).toBe(entry.id);
  }
  const unnamed = bestiaryEntities(
    { ...bestiary, entries: [{ ...other!, tag: "☾" }] },
    monsterStrings,
  );
  expect(unnamed.byId.get(other!.id)).toBe(`bestiary/${other!.id.toLowerCase()}`);
});

import { test, expect } from "vitest";
import { computedBestiaryKeys } from "../../src/seo/entity-keys.ts";
import { parseRegionSearch } from "../../src/state/url.ts";
import { bestiary, monsterStrings } from "./data.ts";

test("English bestiary names, including unnamed and duplicate entries, make unique stable links", () => {
  const [wolf, other] = bestiary.entries;
  if (wolf === undefined || other === undefined) throw new Error("Two fixture entries");
  const links = computedBestiaryKeys(bestiary, monsterStrings);
  expect([...links.byKey.keys()].toSorted()).toEqual([
    "bestiary/fixture-wolf",
    "bestiary/fixturedrowner",
  ]);
  const duplicate = { ...wolf, id: other.id };
  const entries = [wolf, duplicate];
  const same = computedBestiaryKeys({ ...bestiary, entries }, monsterStrings);
  expect(same.byKey.size).toBe(entries.length);
  expect(same.byId.get(wolf.id)).toBe("bestiary/fixture-wolf");
  expect(same.byId.get(other.id)).toBe(`bestiary/fixture-wolf-${other.id.toLowerCase()}`);
  expect(
    computedBestiaryKeys({ ...bestiary, entries: entries.toReversed() }, monsterStrings),
  ).toEqual(same);
  for (const entry of entries) {
    const entity = same.byId.get(entry.id);
    expect(parseRegionSearch({ entity }).entity).toBe(entity);
    expect(entity === undefined ? undefined : same.byKey.get(entity)).toBe(entry.id);
  }
  const unnamed = computedBestiaryKeys(
    { ...bestiary, entries: [{ ...other, tag: "☾" }] },
    monsterStrings,
  );
  expect(unnamed.byId.get(other.id)).toBe(`bestiary/${other.id.toLowerCase()}`);
});

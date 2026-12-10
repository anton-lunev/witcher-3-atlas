import { expect, test } from "vitest";
import { SEARCH_FIELDS, parseRegionSearch } from "../../src/state/url.ts";

test("quest is one of the search fields and keeps a GUID as it is", () => {
  expect(Object.keys(SEARCH_FIELDS)).toContain("quest");
  expect(parseRegionSearch({ quest: "5C8108FD-45D9966D-21960981-F9AFBBD2" }).quest).toBe(
    "5C8108FD-45D9966D-21960981-F9AFBBD2",
  );
});

test("a quest that is not a string is dropped on its own, and the key stays present", () => {
  const parsed = parseRegionSearch({ quest: 42, sel: "fixture-land/RoadSign/fixture_crossing" });
  expect("quest" in parsed).toBe(true);
  expect(parsed.quest).toBeUndefined();
  expect(parsed.sel).toBe("fixture-land/RoadSign/fixture_crossing");
});

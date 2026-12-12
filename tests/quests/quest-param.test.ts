import { expect, test } from "vitest";
import { parseRegionSearch } from "../../src/state/url.ts";

test("a quest link preserves the complete GUID", () => {
  expect(parseRegionSearch({ quest: "5C8108FD-45D9966D-21960981-F9AFBBD2" }).quest).toBe(
    "5C8108FD-45D9966D-21960981-F9AFBBD2",
  );
});

test("an invalid quest parameter leaves the selected pin intact", () => {
  const parsed = parseRegionSearch({ quest: 42, sel: "fixture-land/RoadSign/fixture_crossing" });
  expect(parsed.quest).toBeUndefined();
  expect(parsed.sel).toBe("fixture-land/RoadSign/fixture_crossing");
});

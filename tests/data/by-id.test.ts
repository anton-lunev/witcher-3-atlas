import { Schema } from "effect";
import { expect, test } from "vitest";
import { firstBy, pinsById } from "../../src/data/by-id.ts";
import { catalogFeature, featureId } from "../../src/data/catalog.ts";
import { WorldPosition } from "../../src/data/schema.ts";

const at = Schema.decodeSync(WorldPosition)({ x: 0, y: 0, z: 0 });
const pin = (id: string, label: string) => catalogFeature(featureId(id), "Herb", label, at);

test("an index answers as find would: the first item of a key", () => {
  const index = firstBy(
    [
      { id: "a", n: 1 },
      { id: "b", n: 2 },
      { id: "a", n: 3 },
    ],
    ({ id }) => id,
  );
  expect(index.get("a")?.n).toBe(1);
  expect(index.get("b")?.n).toBe(2);
  expect(index.get("c")).toBeUndefined();
});

test("a pin list is indexed once, and again only when the list changes", () => {
  const pins = [pin("x/1", "first"), pin("x/2", "second"), pin("x/1", "again")];
  const index = pinsById(pins);
  expect(index.get("x/1")?.sourceTag).toBe("first");
  expect(pinsById(pins)).toBe(index);
  const next = [...pins];
  expect(pinsById(next)).not.toBe(index);
});

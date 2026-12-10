import { Schema } from "effect";
import { expect, test } from "vitest";
import { containerPin, containerSymbol } from "../../src/data/catalog.ts";
import { ContainersFile, StringsFile } from "../../src/data/schema.ts";
import { i18nReady } from "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };

test("a container's pin takes its template's game name and its expansion; without a name, the atlas's word", async () => {
  await i18nReady;
  const file = Schema.decodeSync(ContainersFile)({
    region: "fixture-land",
    layers: [{ bundle: "fixture", depotPath: "fixture.w2l", contentHash: "0000000000000000" }],
    templates: [
      { path: "chest.w2ent", params: [], nameStringId: "9000709" },
      { path: "tree.w2ent", params: [] },
    ],
    floors: [],
    containers: [
      {
        id: "fixture-land/W3AnimatedContainer/bob_chest",
        className: "W3AnimatedContainer",
        kind: "chest",
        position: { x: 1, y: 2, z: 3 },
        template: 0,
        expansion: "blood-and-wine",
        source: { layer: 0, chunk: 0 },
      },
      {
        id: "fixture-land/W3AnimatedContainer/tree",
        className: "W3AnimatedContainer",
        kind: "hollow-tree",
        position: { x: 1, y: 2, z: 3 },
        template: 1,
        source: { layer: 0, chunk: 0 },
      },
    ],
  });
  const strings = Schema.decodeSync(StringsFile)({
    locale: "en",
    strings: { "9000709": "Fixture Treasure Chest" },
  });
  const [chest, tree] = file.containers.map((container) =>
    containerPin({ container, file }, strings),
  );
  expect([chest?.sourceTag, chest?.expansion]).toEqual([
    "Fixture Treasure Chest",
    "blood-and-wine",
  ]);
  expect([tree?.sourceTag, tree?.expansion]).toEqual([en.pin.hollowTree, "base"]);
  const unnamed = containerPin({ container: file.containers[0]!, file }, undefined);
  expect(unnamed.sourceTag).toBe(en.catalog.kind.chest);
});

test("a corpse is drawn with the atlas's corpse symbol, a hollow tree and a beehive with theirs, other containers with the game's Container pin", () => {
  expect(
    (["corpse", "hollow-tree", "beehive", "chest", "barrel"] as const).map(containerSymbol),
  ).toEqual(["Corpse", "HollowTree", "Beehive", "Container", "Container"]);
});

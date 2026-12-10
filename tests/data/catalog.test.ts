import { Schema } from "effect";
import { expect, test } from "vitest";
import { containerPin, featureId, merchantsOnFloors } from "../../src/data/catalog.ts";
import {
  ContainersFile,
  FloorId,
  StringsFile,
  WorldPosition,
  type Merchant,
  type MerchantPhase,
} from "../../src/data/schema.ts";
import { i18nReady } from "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { merchants } from "../merchants/data.ts";

const floor = Schema.decodeSync(FloorId);

test("a merchant with story positions on several floors of one plan is listed once, at its first", () => {
  const herbalist = merchants.merchants.find(({ id }) => id.endsWith("fixture_herbalist"));
  if (herbalist === undefined) throw new Error("no fixture herbalist");
  const upstairs: MerchantPhase = {
    ...herbalist,
    location: {
      _tag: "Cached",
      position: Schema.decodeSync(WorldPosition)({ x: -98, y: -148, z: 24 }),
      phase: "upstairs",
    },
    interior: { instanceId: herbalist.interior!.instanceId, floorId: floor("house.2") },
  };
  const phases = new Map<
    ReturnType<typeof featureId>,
    { merchant: Merchant; phase: MerchantPhase }
  >([
    [featureId(herbalist.id), { merchant: herbalist, phase: herbalist }],
    [featureId(`${herbalist.id}/phase/1`), { merchant: herbalist, phase: upstairs }],
  ]);
  const both = new Set([floor("house.1"), floor("house.2")]);
  expect(merchantsOnFloors(phases, both).map(({ id, floor }) => [id, floor])).toEqual([
    [herbalist.id, "house.1"],
  ]);
  expect(merchantsOnFloors(phases, new Set([floor("house.2")])).map(({ id }) => id)).toEqual([
    `${herbalist.id}/phase/1`,
  ]);
});

test("a container's pin takes its template's game name and its expansion; without a name, the atlas's word", async () => {
  await i18nReady;
  const file = Schema.decodeSync(ContainersFile)({
    region: "fixture-land",
    layers: [{ bundle: "fixture", depotPath: "fixture.w2l", contentHash: "0000000000000000" }],
    templates: [
      { path: "chest.w2ent", params: [], nameStringId: "9000709" },
      { path: "tree.w2ent", params: [], nameStringId: "9000709" },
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
    strings: { "9000709": "Fixture Strongbox" },
  });
  const [chest, tree] = file.containers.map((container) =>
    containerPin({ container, file }, strings),
  );
  expect([chest?.sourceTag, chest?.expansion]).toEqual(["Fixture Strongbox", "blood-and-wine"]);
  expect([tree?.sourceTag, tree?.expansion]).toEqual([en.pin.hollowTree, "base"]);
  const unnamed = containerPin({ container: file.containers[0]!, file }, undefined);
  expect(unnamed.sourceTag).toBe(en.catalog.kind.chest);
});

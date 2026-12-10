import { Schema } from "effect";
import { expect, test } from "vitest";
import { featureId, merchantsOnFloors } from "../../src/data/catalog.ts";
import {
  FloorId,
  WorldPosition,
  type Merchant,
  type MerchantPhase,
} from "../../src/data/schema.ts";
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

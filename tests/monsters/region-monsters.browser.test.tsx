/// <reference types="@vitest/browser-playwright" />
import OlMap from "ol/Map";
import type BaseLayer from "ol/layer/Base";
import type VectorLayer from "ol/layer/Vector";
import type Cluster from "ol/source/Cluster";
import { afterEach, beforeEach, expect, type MockInstance, test, vi } from "vitest";
import { page } from "vitest/browser";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { fill, quiet } from "../browser.ts";
import { openRegion, prepare } from "../agent/fixture.ts";
import { card, counted, HIDDEN, restoreUrl, SHOWN } from "../open-app.ts";
import { DROWNERS, WOLVES } from "./data.ts";

let added: MockInstance<OlMap["addLayer"]>;
beforeEach(async () => {
  await prepare();
  added = vi.spyOn(OlMap.prototype, "addLayer");
});
afterEach(() => {
  vi.restoreAllMocks();
  restoreUrl();
});

const layerRow = () => page.getByRole("button", { name: en.monster.layer, exact: true });
const familyRow = (name: string, id: string) =>
  page.getByRole("button", { name: fill(en.monster.familyFilter, { name, id }), exact: true });
// The monster pins drawn on the page's map, the one that added a layer last.
const drawn = (): Array<string> =>
  ((added.mock.contexts.at(-1) as OlMap | undefined)?.getLayers().getArray() ?? [])
    .filter((layer: BaseLayer) => layer.get("overlay") === "pins")
    .flatMap(
      (layer) => (layer as VectorLayer<Cluster>).getSource()?.getSource()?.getFeatures() ?? [],
    )
    .map((pin) => String(pin.getId()))
    .filter((id) => id.includes("/Encounter/"))
    .sort((a, b) => a.localeCompare(b));
const summary = (): [number, number] => {
  const [, visible = "", total = ""] = /^(\d+) of (\d+) shown$/u.exec(
    counted().element().textContent ?? "",
  )!;
  return [Number(visible), Number(total)];
};

test("monster pins stay off until the Monsters row is on, and a family row hides its spawns", async () => {
  await openRegion("/fixture-land?x=40&y=40&res=0.5");
  await expect.element(layerRow()).toHaveAttribute(...HIDDEN);
  expect(layerRow().element().textContent?.replaceAll(/\s/gu, "")).toBe("Monsters2");
  const [visible, total] = summary();
  // Off: no family rows and the summary counts no monster.
  expect(familyRow("Beasts", "fixturebeasts").query()).toBeNull();
  expect(drawn()).toStrictEqual([]);
  await layerRow().click();
  await expect.element(layerRow()).toHaveAttribute(...SHOWN);
  await expect.poll(summary).toStrictEqual([visible + 2, total + 2]);
  await expect.poll(drawn).toStrictEqual([DROWNERS, WOLVES]);
  await expect.element(familyRow("Beasts", "fixturebeasts")).toHaveAttribute(...SHOWN);
  await expect.element(familyRow("Necrophages", "fixturenecrophages")).toBeVisible();
  await familyRow("Beasts", "fixturebeasts").click();
  await expect.element(familyRow("Beasts", "fixturebeasts")).toHaveAttribute(...HIDDEN);
  await expect.poll(summary).toStrictEqual([visible + 1, total + 1]);
  await expect.poll(drawn).toStrictEqual([DROWNERS]);
  // The choice is stored with the other filters.
  const stored = JSON.parse(localStorage.getItem("atlas.filters") ?? "{}") as object;
  expect(stored).toMatchObject({ monsters: true, hiddenFamilies: ["fixturebeasts"] });
  await layerRow().click();
  await expect.poll(summary).toStrictEqual([visible, total]);
  await expect.poll(drawn).toStrictEqual([]);
});

test("a spawn in the URL opens its card while the layer is off", async () => {
  await openRegion(`/fixture-land?x=120&y=-40&res=0.5&sel=${WOLVES}`);
  await expect.element(card().getByRole("heading", { name: "Fixture Wolf" }).first()).toBeVisible();
  await expect.element(card().getByText(/^Out at night, /u)).toBeVisible();
  await expect.element(layerRow()).toHaveAttribute(...HIDDEN);
  // The selected spawn is drawn alone, as a selected container is.
  await expect.poll(drawn).toStrictEqual([WOLVES]);
  await quiet();
  // Closing the card leaves no monster pin behind.
  await card().getByRole("button", { name: en.feature.close }).click();
  await expect.element(card()).not.toBeInTheDocument();
  await expect.poll(drawn).toStrictEqual([]);
});

/// <reference types="@vitest/browser-playwright" />
import OlMap from "ol/Map";
import type BaseLayer from "ol/layer/Base";
import type VectorLayer from "ol/layer/Vector";
import type Cluster from "ol/source/Cluster";
import { afterEach, beforeEach, expect, type MockInstance, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { MONSTER_PIN_SIZE } from "../../src/map/monsters.ts";
import { fill, settled, recordImages } from "../browser.ts";
import { openRegion, prepare } from "../agent/fixture.ts";
import { card, counted, HIDDEN, restoreUrl, SHOWN } from "../open-app.ts";
import { DROWNER_ICON, DROWNERS, WOLF_ICON, WOLVES } from "./data.ts";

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
const pinLayers = () =>
  ((added.mock.contexts.at(-1) as OlMap | undefined)?.getLayers().getArray() ?? [])
    .filter((layer: BaseLayer) => layer.get("overlay") === "pins")
    .map((layer) => layer as VectorLayer<Cluster>);

const drawn = (): Array<string> =>
  pinLayers()
    .flatMap((layer) => layer.getSource()?.getSource()?.getFeatures() ?? [])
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
  const row = layerRow().element();
  await expect
    .element(page.getByRole("heading", { level: 3, name: en.monster.legend }))
    .toBeVisible();
  expect(row.closest('[role="toolbar"]')).toHaveAccessibleName(en.monster.legend);
  expect(getComputedStyle(row.firstElementChild!).opacity).toBe("1");
  const count = row.querySelector('[data-part="count"]')!;
  expect(count.textContent).toBe("2");
  const badge = getComputedStyle(count).color;
  const label = getComputedStyle(row.querySelector('[data-part="label"]')!).color;
  const [visible, total] = summary();
  // Off: no family rows and the summary counts no monster.
  expect(familyRow("Beasts", "fixturebeasts").query()).toBeNull();
  expect(drawn()).toStrictEqual([]);
  row.focus();
  await userEvent.keyboard(" ");
  await expect.element(layerRow()).toHaveAttribute(...SHOWN);
  await expect.element(layerRow()).toHaveFocus();
  expect(getComputedStyle(count).color).toBe(badge);
  expect(getComputedStyle(row.querySelector('[data-part="label"]')!).color).not.toBe(label);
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
  await settled();
  // Closing the card leaves no monster pin behind.
  await card().getByRole("button", { name: en.feature.close }).click();
  await expect.element(card()).not.toBeInTheDocument();
  await expect.poll(drawn).toStrictEqual([]);
});

test("the selected pin loads only its own icon and keeps its plate if the icon fails", async () => {
  const requested = recordImages();
  const src = vi.spyOn(HTMLImageElement.prototype, "src", "set");
  const setImage = src.getMockImplementation();
  src.mockImplementation(function (this: HTMLImageElement, url) {
    setImage?.call(this, url);
    if (url.endsWith(WOLF_ICON)) vi.spyOn(this, "decode").mockRejectedValue(new Error("bad icon"));
  });
  const iconRequests = () => [
    ...new Set(requested.filter((url) => url.includes("/data/bestiary/"))),
  ];
  await openRegion(`/fixture-land?x=120&y=-40&res=0.5&sel=${WOLVES}`);
  await expect.poll(iconRequests).toStrictEqual([`/${WOLF_ICON}`]);
  const centre = () => {
    const layer = pinLayers().find((pins) => pins.getSource()?.getSource()?.getFeatureById(WOLVES));
    const cluster = layer?.getSource()?.getFeatures()[0];
    const styles = cluster === undefined ? undefined : layer?.getStyleFunction()?.(cluster, 0.5);
    for (const style of Array.isArray(styles) ? styles : [styles]) {
      const image = style?.getImage()?.getImage(1);
      if (image instanceof HTMLCanvasElement && image.width === MONSTER_PIN_SIZE) {
        return Array.from(image.getContext("2d")!.getImageData(16, 16, 1, 1).data);
      }
    }
    return [];
  };
  await expect.poll(centre).toStrictEqual([14, 13, 12, 255]);
  await layerRow().click();
  await expect.poll(iconRequests).toStrictEqual([`/${WOLF_ICON}`, `/${DROWNER_ICON}`]);
});

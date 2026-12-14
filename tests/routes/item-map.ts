import type VectorLayer from "ol/layer/Vector";
import type Cluster from "ol/source/Cluster";
import { expect } from "vitest";
import { page } from "vitest/browser";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { HIGHLIGHT_PIN_LAYER_Z } from "../../src/map/layer-order.ts";
import { watchRegionMap } from "./atlas.ts";

export function watchItemMap() {
  const regionMap = watchRegionMap();
  const pinLayers = () =>
    regionMap()
      .getLayers()
      .getArray()
      .filter((layer) => layer.get("overlay") === "pins");
  const highlight = () =>
    pinLayers().find((layer) => layer.getZIndex() === HIGHLIGHT_PIN_LAYER_Z) as
      | VectorLayer<Cluster>
      | undefined;
  const highlighted = () =>
    highlight()
      ?.getSource()
      ?.getSource()
      ?.getFeatures()
      .map((pin) => pin.getId()) ?? [];
  const dimmed = () =>
    pinLayers()
      .filter((layer) => layer !== highlight())
      .map((layer) => layer.getOpacity());

  return { regionMap, highlight, highlighted, dimmed };
}

export const panel = () => page.getByRole("region", { name: en.items.browse.heading });
export const choose = async (label: string, option: string) => {
  await panel().getByRole("combobox", { name: label, exact: true }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
};
export const openTab = async () => {
  await page.getByRole("tab", { name: en.items.browse.heading }).click();
  await expect.element(panel()).toBeVisible();
};

export async function openItemDetails(name: string, catalog = false) {
  const label = catalog ? en.items.browse.catalogDetails : en.items.dialog;
  await panel()
    .getByRole("button", { name: label.replace("{{name}}", name), exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: en.items.openLabel.replace("{{name}}", name), exact: true })
    .click();
}

import { expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { CATALOG_FILES, prepare } from "../agent/fixture.ts";
import { serve } from "../browser.ts";
import { keepItemPanelsCold, openApp, restoreUrl } from "../open-app.ts";

const chunk = vi.hoisted(() => {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
});
vi.mock("../../src/items/lazy-panels.ts", async (load) => {
  await chunk.promise;
  return load();
});
keepItemPanelsCold();

test("the loading message shares the landscape panel's frame and inset", async ({
  onTestFinished,
}) => {
  await prepare();
  serve(CATALOG_FILES);
  await page.viewport(844, 390);
  onTestFinished(() => {
    chunk.release();
    restoreUrl();
  });
  await openApp("/fixture-land?item=9000702");
  const loading = page.getByText(en.items.loading);
  await expect.element(loading).toBeVisible();
  const aside = loading.element().closest("aside.w3-glass.w3-frame");
  expect(aside).not.toBeNull();
  expect(loading.element().closest(".w3-frame, .w3-glass")).toBe(aside);
  expect(getComputedStyle(loading.element()).padding).toBe("8px");
});

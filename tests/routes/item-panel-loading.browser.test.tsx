import { expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { CATALOG_FILES, prepare } from "../agent/fixture.ts";
import { serve } from "../browser.ts";
import { openApp, restoreUrl } from "../open-app.ts";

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

test("the loading message shows inside the landscape panel", async ({ onTestFinished }) => {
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
  expect(loading.element().closest("aside")).not.toBeNull();
});

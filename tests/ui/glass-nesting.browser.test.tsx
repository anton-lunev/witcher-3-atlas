import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { CATALOG_FILES, CHEST, prepare, SMITH } from "../agent/fixture.ts";
import { serve } from "../browser.ts";
import { counted, field, map, openApp, restoreUrl } from "../open-app.ts";
import { quiet } from "../browser.ts";

beforeEach(prepare);
afterEach(restoreUrl);

// A backdrop blur inside another element with one blurs only that element's own painting, so the
// map shows through it unblurred: inside a glass panel a child takes a plain fill (docs/ui.md §4.2).
const nested = () =>
  [...document.querySelectorAll<HTMLElement>("body *")]
    .filter((element) => getComputedStyle(element).backdropFilter !== "none")
    .filter((element) => {
      for (let up = element.parentElement; up !== null; up = up.parentElement)
        if (getComputedStyle(up).backdropFilter !== "none") return true;
      return false;
    })
    .map((element) => `${element.tagName.toLowerCase()}.${element.className}`.slice(0, 120));

const open = async (url: string) => {
  await openApp(url);
  await expect.element(counted()).toBeVisible();
  await quiet();
};

test("on a desktop no glass sits inside glass: a merchant's card, its stock and the search status", async () => {
  await open(`/fixture-land?sel=${SMITH}`);
  await field().fill("zzzz");
  await expect.poll(nested).toEqual([]);
  // The Shortcuts button's own fill gives way to the glass one under its blur.
  const shortcuts = getComputedStyle(
    page.getByRole("button", { name: en.shortcuts.open }).element(),
  );
  expect(shortcuts.backgroundColor).toBe("rgba(14, 13, 12, 0.85)");
  expect(shortcuts.backdropFilter).toMatch(/blur/u);
});

test("a container's contents keep their sticky headings off a second blur", async () => {
  serve(CATALOG_FILES);
  await open(`/fixture-land?sel=${CHEST}`);
  await expect.poll(nested).toEqual([]);
});

test("below 64 rem the sheet's tab row and panels take no blur of their own", async () => {
  await page.viewport(390, 844);
  await openApp(`/fixture-land?sel=${SMITH}`);
  await expect.element(map()).toBeVisible();
  await quiet();
  await expect.poll(nested).toEqual([]);
  await page.getByRole("tab").first().click();
  await expect.poll(nested).toEqual([]);
});

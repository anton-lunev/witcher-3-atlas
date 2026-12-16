/// <reference types="@vitest/browser-playwright" />
// The quest tracker and the place card both reach for the map's top right on a short window
// (docs/ui.md section 6.13); where they share columns the card gives way and they never overlap.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { CATALOG_FILES, prepare, SMITH } from "../agent/fixture.ts";
import { Q1 } from "../quests/data.ts";
import { settled, serve } from "../browser.ts";
import { openApp, restoreUrl } from "../open-app.ts";

beforeEach(async () => {
  await prepare();
  serve(CATALOG_FILES);
  localStorage.setItem("atlas.leftTab", '"filters"');
});
afterEach(async () => {
  vi.restoreAllMocks();
  restoreUrl();
  await page.viewport(1920, 1080);
});

const boxOf = (selector: string) => {
  const element = document.querySelector(selector);
  if (element === null) throw new Error(`Expected ${selector}`);
  return element;
};
// The tracker's own title and rows, not the wider box that holds them.
const trackerBoxes = () =>
  [...boxOf("[data-map-cover=right]").children].map((child) => child.getBoundingClientRect());
const overlaps = () => {
  const card = boxOf("[data-map-cover=bottom]").getBoundingClientRect();
  return trackerBoxes().some(
    (box) =>
      card.left < box.right &&
      box.left < card.right &&
      card.top < box.bottom &&
      box.top < card.bottom,
  );
};

test("the quest tracker and the merchant card never overlap at 1024 x 600, compact or expanded", async () => {
  await page.viewport(1024, 600);
  await openApp(`/fixture-land?x=0&y=0&res=1&quest=${Q1}&sel=${SMITH}`);
  await expect.element(page.getByRole("region", { name: en.quests.tracker })).toBeVisible();
  await expect.element(page.getByRole("button", { name: en.feature.expand })).toBeVisible();
  await settled();
  expect(overlaps()).toBe(false);
  await page.getByRole("button", { name: en.feature.expand }).click();
  await expect.element(page.getByRole("button", { name: en.feature.collapse })).toBeVisible();
  await expect.poll(overlaps).toBe(false);
});

test("a window wide enough for both leaves the card its full height beside the tracker", async () => {
  await page.viewport(2560, 1080);
  await openApp(`/fixture-land?x=0&y=0&res=1&quest=${Q1}&sel=${SMITH}`);
  await expect.element(page.getByRole("region", { name: en.quests.tracker })).toBeVisible();
  await settled();
  expect(boxOf("[data-map-cover=bottom]").getAttribute("style") ?? "").not.toContain(
    "--tracker-bottom",
  );
  // The window less the card's bottom offset (66 px) and the 10 px gutter.
  expect(getComputedStyle(boxOf("[data-map-cover=bottom]")).maxHeight).toBe("1004px");
});

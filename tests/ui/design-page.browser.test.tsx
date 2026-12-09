import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { serve } from "../browser.ts";
import { openApp, restoreUrl, saveUrl } from "../open-app.ts";

// The names the fidelity check compares the boxes under (Plan 04, Task 1).
const NAMES = [
  "shell/tab/selected",
  "shell/notice/rest",
  "shell/region-name/rest",
  "button/text/rest",
  "button/text/hover",
  "button/text/pressed",
  "button/text/disabled",
  "button/text/focus",
  "layer/switch/regional",
  "layer/switch/outdoor",
  "layer/switch/one-available",
  "layer/switch/focus",
  ...[
    "frameMap",
    "frameInput",
    "frameInputArea",
    "frameDialog",
    "frameKey",
    "frameCheckRow",
    "frameSelectMap",
  ].map((frame) => `frames/${frame}/rest`),
];
const box = (name: string) => document.querySelectorAll(`[data-fidelity="${name}"]`);
const heading = () => page.getByRole("heading", { level: 2, name: en.design.title });
const mapTab = () => page.getByRole("banner").getByRole("link", { name: en.nav.map });

beforeEach(() => {
  saveUrl();
  // Every file answers 404: the pages under test need no data.
  serve({});
});
afterEach(() => {
  vi.restoreAllMocks();
  restoreUrl();
});

test("the components page shows its heading", async () => {
  await openApp("/design");
  await expect.element(heading()).toBeVisible();
});

test("every element and state is on the page once, under its fidelity name", async () => {
  await openApp("/design");
  await expect.element(heading()).toBeVisible();
  expect(NAMES.filter((name) => box(name).length !== 1)).toEqual([]);
});

test("the disabled states are disabled", async () => {
  await openApp("/design");
  await expect.element(heading()).toBeVisible();
  const disabled = box("button/text/disabled")[0]!.querySelector("button")!;
  expect(disabled.disabled).toBe(true);
  const arrows = [...box("layer/switch/one-available")[0]!.querySelectorAll("button")];
  expect(arrows.map((arrow) => arrow.disabled)).toEqual([true, true]);
});

test("the title is in the page, and the Map tab is the current page only at home and on a region", async () => {
  const { router } = await openApp("/design");
  await expect.element(heading()).toBeVisible();
  await expect
    .element(page.getByRole("heading", { level: 1, name: en.app.title }))
    .toBeInTheDocument();
  await expect.element(mapTab()).not.toHaveAttribute("aria-current");
  await page.getByRole("link", { name: en.nav.about }).click();
  await expect
    .element(page.getByRole("heading", { level: 2, name: en.about.heading }))
    .toBeVisible();
  await expect.element(mapTab()).not.toHaveAttribute("aria-current");
  await mapTab().click();
  await expect.element(page.getByText(en.home.intro)).toBeVisible();
  await expect.element(mapTab()).toHaveAttribute("aria-current", "page");
  // The entry answers 404 here, so the region page shows its failed load: still a region page.
  await router.navigate({ to: "/$region", params: { region: "atlantis" } });
  await expect.element(page.getByText(en.region.loadFailed)).toBeVisible();
  await expect.element(mapTab()).toHaveAttribute("aria-current", "page");
});

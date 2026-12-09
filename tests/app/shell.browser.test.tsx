import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { About } from "../../src/routes/About.tsx";
import { serve } from "../browser.ts";
import { openApp, restoreUrl, saveUrl } from "../open-app.ts";

beforeEach(() => {
  saveUrl();
  // Every file answers 404, so the home page's request for the entry stays off the network.
  serve({});
});
afterEach(() => {
  vi.restoreAllMocks();
  restoreUrl();
});

test("the home route shows the translated title and the fan-work notice", async () => {
  await openApp("/");
  await expect.element(page.getByRole("heading", { level: 1, name: en.app.title })).toBeVisible();
  await expect.element(page.getByText(en.home.intro)).toBeVisible();
  await expect.element(page.getByRole("contentinfo").getByText(en.about.notice)).toBeVisible();
});

test("the about link navigates and shows the credits", async () => {
  await openApp("/");
  await page.getByRole("link", { name: en.nav.about }).click();
  await expect.element(page.getByText(en.about.credits)).toBeVisible();
  await expect.element(page.getByRole("contentinfo").getByText(en.about.notice)).toBeVisible();
  expect(location.pathname).toBe("/about");
});

test("opening /about directly renders the about page", async () => {
  await openApp("/about");
  await expect
    .element(page.getByRole("heading", { level: 2, name: en.about.heading }))
    .toBeVisible();
});

test("an unknown path shows the not-found text and a way home", async () => {
  await openApp("/no/such/page");
  await expect.element(page.getByText(en.notFound.message)).toBeVisible();
  await expect
    .element(page.getByRole("main").getByRole("link", { name: en.nav.home }))
    .toBeVisible();
});

test("the component under test was compiled by React Compiler", () => {
  expect(About.toString()).toContain("$[");
});

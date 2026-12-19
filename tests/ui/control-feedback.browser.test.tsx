/// <reference types="@vitest/browser-playwright" />
import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { SeoArticle } from "../../src/seo/SeoArticle.tsx";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { prepare } from "../agent/fixture.ts";
import { serve } from "../browser.ts";
import { FULL_ENTRY_FILES } from "../monsters/browser-fixture.ts";
import { openApp, openView, restoreUrl } from "../open-app.ts";

beforeEach(async () => {
  await prepare();
  serve(FULL_ENTRY_FILES);
});
afterEach(restoreUrl);

const touch = (target: Element, type: string) =>
  target.dispatchEvent(
    new PointerEvent(type, { bubbles: true, isPrimary: true, pointerType: "touch" }),
  );

test.each([false, true])("the article exposes its navigation links (guide %s)", async (plain) => {
  const home = { href: "/", text: "Home" };
  const items = { href: "/items", text: "Items" };
  await render(
    <SeoArticle
      plain={plain}
      body={{
        kind: plain ? "region" : "index",
        heading: "Fixture",
        intro: [],
        facts: [],
        breadcrumbs: [home, items],
        sections: [{ heading: "Loot", links: [{ href: "/items/oil", text: "Oil" }] }],
      }}
    />,
  );
  const links = page.getByRole("link").elements();
  expect(links).toHaveLength(plain ? 1 : 2);
});

test("tapping the words presses the checkbox and cancelling releases it", async () => {
  await openApp("/fixture-land");
  await openView();
  const label = page.getByText(en.filters.groupPinsLabel, { exact: true });
  await expect.element(label).toBeVisible();
  const checkbox = page.getByRole("checkbox", { name: en.filters.groupPins }).element();
  touch(label.element(), "pointerdown");
  expect(checkbox.hasAttribute("data-touch-press")).toBe(true);
  touch(label.element(), "pointercancel");
  expect(checkbox.hasAttribute("data-touch-press")).toBe(false);
});

test("a View command leaves the popover open, as its check rows do", async () => {
  await openApp("/fixture-land");
  await openView();
  const view = page.getByRole("dialog", { name: en.filters.viewOptions });
  const reset = view.getByRole("button", { name: en.filters.reset });
  await reset.click();
  await expect.element(reset).toBeVisible();
  expect(view.getByRole("button").elements()).toHaveLength(3);
});

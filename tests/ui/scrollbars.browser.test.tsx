/// <reference types="@vitest/browser-playwright" />
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { i18nReady } from "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import "../../src/index.css";
import { card, hoverEdge, scroller } from "./card-fixture.tsx";

// This file runs in the "scrollbars" project, whose browser draws scrollbars as a user's does:
// headless Chromium hides them, and then a track that takes room in the layout cannot be seen.
const track = (box: Element): number =>
  box instanceof HTMLElement ? box.offsetWidth - box.clientWidth : Number.NaN;

test("this browser draws a scrollbar on a box that overflows", async () => {
  await i18nReady;
  await page.viewport(1280, 800);
  const view = await render(card(500));
  expect(track(scroller())).toBeGreaterThan(0);
  await view.unmount();
});

test("an item's hover card shows no scrollbar and no track, whichever row opens it", async () => {
  await i18nReady;
  await page.viewport(1280, 800);
  const view = await render(card(500));
  for (const name of ["Fixture Item 3", "Fixture Item 12"]) {
    await hoverEdge(name);
    const tip = page.getByRole("dialog", { name });
    await expect.element(tip.getByText("Alchemy Ingredient")).toBeVisible();
    const details = tip.getByRole("region", { name: en.catalog.itemDetails }).element();
    expect(track(details), name).toBe(0);
    expect(details.scrollHeight, name).toBeLessThanOrEqual(details.clientHeight);
    expect(getComputedStyle(details).overflowY).not.toBe("scroll");
  }
  await view.unmount();
});

test("a card whose contents fit shows no track, and a compact card's body shows one", async () => {
  await i18nReady;
  await page.viewport(1280, 800);
  const short = await render(card(500, { floating: true, short: true, maxHeight: 740 }));
  expect(track(scroller())).toBe(0);
  expect(scroller().scrollHeight).toBeLessThanOrEqual(scroller().clientHeight);
  await short.unmount();
  const compact = await render(card(500, { floating: true, maxHeight: 740 }));
  expect(track(scroller())).toBeGreaterThan(0);
  await compact.unmount();
});

/// <reference types="@vitest/browser-playwright" />
import { beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { i18nReady } from "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import "../../src/index.css";
import { card, registry } from "./card-fixture.tsx";

beforeEach(async () => {
  await i18nReady;
  await page.viewport(1280, 800);
});

const pool = () => page.getByRole("heading", { name: en.catalog.rolls.replace("{{number}}", "1") });

test("a container shows every group without a disclosure", async () => {
  await render(card(500));
  await expect.element(page.getByRole("heading", { name: en.catalog.always })).toBeVisible();
  await expect.element(pool()).toBeVisible();
  await expect.element(page.getByRole("heading", { name: en.catalog.may })).toBeVisible();
  expect(page.getByText("Possible contents").query()).toBeNull();
  expect(
    document.querySelector("[data-details] button[aria-expanded]:not([aria-label])"),
  ).toBeNull();
});

test("hovering the far end of a loot row opens its item and leaving closes it", async () => {
  await render(card(500));
  const name = "Fixture Item 3";
  const row = page.getByRole("button", {
    name: en.catalog.itemIn
      .replace("{{name}}", name)
      .replace("{{section}}", en.catalog.rolls.replace("{{number}}", "1")),
  });
  const { width, height } = row.element().getBoundingClientRect();
  await userEvent.hover(row, { position: { x: width - 6, y: height / 2 } });
  const tip = page.getByRole("dialog", { name });
  await expect.element(tip.getByText("Alchemy Ingredient")).toBeVisible();
  await userEvent.hover(page.getByRole("heading", { name: "Barrel, Fixture Tree" }));
  await expect.element(tip).not.toBeInTheDocument();
});

// A card of the desktop layout: half the window high until expanded (docs/ui.md section 6.8).
const section = () => document.querySelector<HTMLElement>("section[aria-label]")!;
const control = (name: string) => page.getByRole("button", { name, exact: true });
const compactCard = (registryValue = registry()) =>
  card(500, { floating: true, maxHeight: 740, registry: registryValue });

const footer = () => section().lastElementChild!;

test("a place card keeps its header controls out of the footer and switches between Expand and Collapse", async () => {
  await render(compactCard());
  await expect.element(control(en.feature.expand)).toBeVisible();
  await expect.element(control(en.feature.expand)).not.toHaveAttribute("aria-expanded");
  for (const name of [en.share.place, en.feature.expand, en.feature.close])
    expect(footer().contains(control(name).element())).toBe(false);
  await control(en.feature.expand).click();
  await expect.element(control(en.feature.collapse)).toBeVisible();
  await control(en.feature.collapse).click();
  await expect.element(control(en.feature.expand)).toBeVisible();
});

test("the choice holds from one card to the next until the page is left", async () => {
  const shared = registry();
  const first = await render(compactCard(shared));
  await control(en.feature.expand).click();
  await expect.element(control(en.feature.collapse)).toBeVisible();
  await first.unmount();
  const second = await render(compactCard(shared));
  await expect.element(control(en.feature.collapse)).toBeVisible();
  await second.unmount();
  // A new visit, a new registry, starts compact again.
  await render(compactCard());
  await expect.element(control(en.feature.expand)).toBeVisible();
});

test("a card that fits in half the window, or sits in a panel, offers no Expand", async () => {
  const short = await render(card(500, { floating: true, maxHeight: 740, short: true }));
  await expect.element(control(en.feature.close)).toBeVisible();
  expect(control(en.feature.expand).query()).toBeNull();
  await short.unmount();
  // A card in a panel (not floating) is not capped and has no control, however tall.
  const panel = await render(card(500, { maxHeight: 740 }));
  await expect.element(control(en.feature.close)).toBeVisible();
  expect(control(en.feature.expand).query()).toBeNull();
  await panel.unmount();
});

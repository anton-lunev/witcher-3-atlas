/// <reference types="@vitest/browser-playwright" />
import { afterEach, beforeEach, expect, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import i18n from "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { prepare, SMITH } from "../agent/fixture.ts";
import { fill, serve } from "../browser.ts";
import { FULL_ENTRY_FILES } from "../monsters/browser-fixture.ts";
import { WOLF } from "../monsters/data.ts";
import { card, openApp, restoreUrl } from "../open-app.ts";

beforeEach(async () => {
  await prepare();
  serve(FULL_ENTRY_FILES);
});
afterEach(async () => {
  restoreUrl();
  if (i18n.language !== "en") await i18n.changeLanguage("en");
  await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: false });
});

const openTab = async (name: string) => {
  const tab = page.getByRole("tab", { name });
  await expect.element(tab).toBeVisible();
  if (tab.element().getAttribute("aria-selected") !== "true") await tab.click();
  await expect.element(tab).toHaveAttribute("aria-selected", "true");
  await expect.element(page.getByRole("tabpanel", { name })).toBeVisible();
};

test("Enter folds and unfolds a Gwent deck", async () => {
  await page.viewport(1440, 900);
  await openApp("/fixture-land");
  await openTab(en.gwent.checklist.heading);
  const deck = page.getByRole("tabpanel").element().querySelector<HTMLElement>("h3 button")!;
  expect(deck.lastElementChild).toHaveAttribute("aria-hidden", "true");
  expect(deck).toHaveAttribute("aria-expanded", "true");
  deck.focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(deck).toHaveAttribute("aria-expanded", "false");
  await userEvent.keyboard("{Enter}");
  await expect.element(deck).toHaveAttribute("aria-expanded", "true");
});

test.each(["desktop", "touch"] as const)(
  "every list opens with Enter and Escape returns focus to its trigger on %s",
  async (mode) => {
    if (mode === "touch") {
      await page.viewport(390, 844);
      await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
    } else await page.viewport(1440, 900);
    await openApp("/fixture-land");
    const check = async (trigger: ReturnType<typeof page.getByRole>, role: string) => {
      await expect.element(trigger).toBeVisible();
      (trigger.element() as HTMLElement).focus();
      await userEvent.keyboard("{Enter}");
      const popup = page.getByRole(role === "option" ? "listbox" : "menu");
      await expect.element(popup).toBeVisible();
      expect(popup.element().querySelectorAll(`[role="${role}"]`).length).toBeGreaterThan(0);
      await userEvent.keyboard("{Escape}");
      await expect.element(trigger).toHaveAttribute("aria-expanded", "false");
      await expect.element(trigger).toHaveFocus();
    };
    const region = page.getByRole("button", {
      name: fill(en.region.switch, { name: "Fixture Land" }),
    });
    await check(region, "menuitem");
    await openTab(en.filters.heading);
    const language = page.getByRole("button", {
      name: fill(en.language.choose, { name: "English" }),
    });
    await check(language, "menuitemradio");
    await openTab(en.items.browse.tab);
    const category = page.getByRole("combobox", { name: en.items.browse.category });
    await check(category, "option");
  },
);

test("Escape closes View and returns focus to it", async () => {
  await page.viewport(1440, 900);
  await openApp("/fixture-land");
  await openTab(en.filters.heading);
  const view = page.getByRole("button", { name: en.filters.viewOptions, exact: true });
  await view.click();
  for (const name of [en.filters.showAll, en.filters.hideAll])
    await expect.element(page.getByRole("button", { name, exact: true })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(view).toHaveAttribute("aria-expanded", "false");
  await expect.element(view).toHaveFocus();
});

test("a monster's view nests its headings under the name", async () => {
  await page.viewport(1440, 900);
  await openApp(`/fixture-land?monster=${WOLF}`);
  const view = page.getByRole("region", {
    name: fill(en.monster.view.heading, { name: "Fixture Wolf" }),
  });
  await expect.element(view.getByRole("heading", { name: en.monster.drops })).toBeVisible();
  expect(view.getByRole("heading", { name: "Fixture Wolf", exact: true }).element().tagName).toBe(
    "H3",
  );
  expect(view.getByRole("heading", { name: en.monster.drops }).element().tagName).toBe("H4");
  expect(view.element().querySelector("h6")).toBeNull();
});

test("a merchant's stock heading sits beside the usual place heading, and a stock group opens", async () => {
  await page.viewport(1440, 900);
  await openApp(`/fixture-land?sel=${SMITH}`);
  const stock = card().getByRole("heading", { name: en.catalog.stock });
  await expect.element(stock).toBeVisible();
  const usual = card().getByRole("heading", { name: en.catalog.defaultPosition }).element();
  expect([usual.tagName, stock.element().tagName]).toEqual(["H4", "H4"]);
  const group = card().getByRole("button", { name: en.catalog.stockGroup.other, exact: true });
  await group.click();
  await expect.element(group).toHaveAttribute("aria-expanded", "true");
});

test("long journal and card names carry their whole text as a title", async () => {
  const quest = "The Last Expedition to the Northern Isles of Skellige III";
  const cardName = "The Sorceress of the Northern Isles of Skellige II";
  const path = "/data/strings/en.cccccccccccccccc.json";
  const file = (FULL_ENTRY_FILES as Record<string, unknown>)[path] as { strings: object };
  serve({
    ...FULL_ENTRY_FILES,
    [path]: { ...file, strings: { ...file.strings, "9000400": quest, "9000901": cardName } },
  });
  await page.viewport(1440, 900);
  await openApp("/fixture-land");
  for (const [tab, title] of [
    [en.quests.heading, quest],
    [en.gwent.checklist.heading, cardName],
  ] as const) {
    await openTab(tab);
    const visible = page.getByText(title, { exact: true });
    await expect.element(visible).toBeVisible();
    expect(visible.element().closest("[title]")).toHaveAttribute("title", title);
  }
});

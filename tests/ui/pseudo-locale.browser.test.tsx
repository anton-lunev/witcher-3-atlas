import { afterEach, beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import i18n from "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { CATALOG_FILES, CROSSING, prepare } from "../agent/fixture.ts";
import { atRest, fill, settled, serve } from "../browser.ts";
import { PSEUDO_LOCALE, pseudo, pseudoCatalogue } from "../i18n/pseudo.ts";
import { map, openApp, restoreUrl } from "../open-app.ts";
import { overflowingText } from "./text-fit.ts";

beforeEach(async () => {
  await prepare();
  serve(CATALOG_FILES);
  localStorage.setItem("atlas.legendOpen", "true");
});
afterEach(async () => {
  restoreUrl();
  await i18n.changeLanguage("en");
  i18n.removeResourceBundle(PSEUDO_LOCALE, "ui");
  document.documentElement.lang = "en";
  await page.viewport(1920, 1080);
});

// The pseudo-locale is laid over the shared i18next instance, never through the language switch:
// it is not a shipped locale.
const toPseudo = async () => {
  i18n.addResourceBundle(PSEUDO_LOCALE, "ui", pseudoCatalogue(), true, true);
  await i18n.changeLanguage(PSEUDO_LOCALE);
  document.documentElement.lang = PSEUDO_LOCALE;
  // The accented letters are in the face's latin-ext file, which `document.fonts.ready` does not
  // wait for until something asks for it (src/fonts.ts).
  const family = getComputedStyle(document.documentElement).getPropertyValue("--font-w3").trim();
  await document.fonts.load(`1em ${family}`, "ĝƀš");
  await document.fonts.ready;
};

const fits = async (surface: string) => {
  await settled();
  expect(overflowingText(), surface).toEqual([]);
};

test.each([
  [1440, 900],
  [390, 844],
  [844, 390],
])(
  "at %i × %i px no text of the main surfaces leaves its box in a longer language",
  { timeout: 30_000 },
  async (width, height) => {
    await page.viewport(width, height);
    await openApp(`/fixture-land?x=100&y=50&res=0.5&sel=${CROSSING}`);
    await expect.element(map()).toBeVisible();
    await toPseudo();
    await expect.element(page.getByRole("tab", { name: pseudo(en.filters.heading) })).toBeVisible();
    const phone = width < 1024;
    await fits("the region page with a card");

    const tabs = page.getByRole("tab").elements();
    expect(tabs.length).toBeGreaterThanOrEqual(4);
    for (const at of tabs.keys()) {
      const tab = page.getByRole("tab").nth(at);
      // A press of the open tab collapses the desktop panel.
      if (tab.element().getAttribute("aria-selected") !== "true") await tab.click();
      await expect.element(tab).toHaveAttribute("aria-selected", "true");
      if (phone && height > width) {
        // The full sheet shows the whole tab.
        page
          .getByRole("button", { name: pseudo(en.layout.handle) })
          .element()
          .focus();
        await userEvent.keyboard("{End}");
        await atRest(page.getByRole("dialog", { name: pseudo(en.layout.panels) }).element());
      }
      const name = tab.element().textContent;
      if (name === pseudo(en.items.browse.tab) || name === pseudo(en.monster.browse.tab))
        await expect
          .element(page.getByRole("tabpanel", { name }).getByRole("searchbox"))
          .toBeVisible();
      await fits(`the ${name ?? ""} tab`);
    }

    if (phone) await page.getByRole("button", { name: pseudo(en.layout.openSearch) }).click();
    await page.getByRole("combobox", { name: pseudo(en.search.label) }).fill("Fix");
    await expect.element(page.getByRole("option").first()).toBeVisible();
    await fits("search with its results");
    await userEvent.keyboard("{Escape}");
    if (phone) await page.getByRole("button", { name: pseudo(en.layout.closeSearch) }).click();

    const bestiary = page.getByRole("tab", { name: pseudo(en.monster.browse.tab) });
    if (bestiary.element().getAttribute("aria-selected") !== "true") await bestiary.click();
    const family = page.getByRole("combobox", { name: pseudo(en.monster.browse.family) });
    await family.click();
    await expect.element(page.getByRole("option", { name: "Beasts" })).toBeVisible();
    await fits("the Bestiary family choices");
    await page.getByRole("option", { name: "Beasts" }).click();
    const choose = pseudo(en.monster.browse.choose).replace("{{name}}", "Fixture Wolf");
    await page.getByRole("button", { name: choose, exact: true }).click();
    await expect
      .element(page.getByRole("button", { name: pseudo(en.monster.view.copy) }))
      .toBeVisible();
    await fits("the monster view");
    const heading = fill(pseudo(en.monster.view.heading), { name: "Fixture Wolf" });
    await page
      .getByRole("button", { name: fill(pseudo(en.monster.view.close), { heading }) })
      .click();

    await page.getByRole("tab", { name: pseudo(en.filters.heading) }).click();
    await page.getByRole("button", { name: pseudo(en.progress.settings), exact: true }).click();
    await expect
      .element(page.getByRole("dialog", { name: pseudo(en.progress.title) }))
      .toBeVisible();
    await fits("the progress dialog");
    await userEvent.keyboard("{Escape}");

    if (!phone) {
      await page.getByRole("button", { name: pseudo(en.shortcuts.open), exact: true }).click();
      await expect
        .element(page.getByRole("dialog", { name: pseudo(en.shortcuts.heading) }))
        .toBeVisible();
      await fits("the shortcuts dialog");
      await userEvent.keyboard("{Escape}");
    }
  },
);

import { expect, test } from "@playwright/test";
import { en } from "./catalog.ts";

const pin = "/fixture-land?sel=fixture-land/Entrance/fixture_cave_mouth";

test("closing a Guide entry returns to its link and keeps the original map", async ({ page }) => {
  await page.goto(pin);
  await page.getByRole("tab", { name: en.seo.guide.tab }).click();
  const wolf = page.getByRole("tabpanel").getByRole("link", { name: /Fixture Wolf/ });
  await expect(wolf).toHaveAttribute("href", "/bestiary/fixture-wolf");
  await wolf.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/\/bestiary\/fixture-wolf$/u);
  await page.goBack();
  await expect(dialog).toBeHidden();
  await expect(wolf).toBeFocused();
  await page.goForward();
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/\/bestiary\/fixture-wolf$/u);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(wolf).toBeFocused();
  await expect(page.getByRole("region", { name: en.feature.card })).toBeVisible();
});

test("leaving an empty search result uncovers the tabs and keeps the query", async ({ page }) => {
  await page.goto(pin);
  const search = page.getByRole("combobox", { name: en.search.label });
  await search.fill("zzzzzz");
  const message = page.getByText(en.search.noResults, { exact: true });
  await expect(message).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(message).toBeHidden();
  await expect(search).toHaveValue("zzzzzz");
  await search.focus();
  await expect(message).toBeVisible();
});

test("Escape clears a fruitless search before dismissing a place", async ({ page }) => {
  await page.goto(pin);
  const place = page.getByRole("region", { name: en.feature.card });
  await expect(place).toBeVisible();
  const search = page.getByRole("combobox", { name: en.search.label });
  await search.fill("zzzzzz");
  await expect(page.getByText(en.search.noResults, { exact: true })).toBeVisible();
  await search.press("Escape");
  await expect(search).toHaveValue("");
  await expect(place).toBeVisible();
  await search.press("Escape");
  await expect(place).toBeHidden();
});

test("a list filter owns Escape while it has text", async ({ page }) => {
  await page.goto(pin);
  const place = page.getByRole("region", { name: en.feature.card });
  await expect(place).toBeVisible();
  for (const name of [
    en.items.browse.heading,
    en.gwent.checklist.heading,
    en.quests.heading,
    en.monster.browse.tab,
  ]) {
    await page.getByRole("tab", { name }).click();
    const filter = page.getByRole("tabpanel", { name }).getByRole("searchbox");
    await filter.fill("q?f/n");
    await filter.press("Escape");
    await expect(filter).toHaveValue("");
    await expect(filter).toBeFocused();
    await expect(place).toBeVisible();
  }
});

test("Escape clears merchant stock before the selected merchant", async ({ page }) => {
  await page.goto("/fixture-land?sel=fixture-land/Archmaster/fixture_stall_armorer");
  const stock = page.getByRole("searchbox", { name: en.catalog.stockFilter });
  await stock.fill("blade");
  await stock.press("Escape");
  await expect(stock).toHaveValue("");
  await expect(stock).toBeFocused();
  await stock.press("Escape");
  await expect(stock).toBeHidden();
});

test("a late item panel leaves a new search focused", async ({ page }) => {
  const search = page.getByRole("combobox", { name: en.search.label });
  await page.route("**/ItemSourcesPanel-*.js", async (route) => {
    await search.fill("zzzz");
    await route.continue();
  });
  await page.goto("/fixture-land");
  await page.getByRole("tab", { name: en.gwent.checklist.heading }).click();
  await page
    .getByRole("button", { name: "Show where to get Fixture Lute Card", exact: true })
    .press("Enter");
  await expect(page).toHaveURL(/item=/u);
  await expect(search).toHaveValue("zzzz");
  await expect(page.getByRole("region", { name: "Where to get Fixture Lute Card" })).toBeVisible();
  await expect(search).toBeFocused();
});

test.describe("phone panels", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("the tabs work at the bottom of the map even if the drawer driver fails to load", async ({
    page,
  }) => {
    const driver = /\/assets\/sheet-(?!layers-)[^/]+\.js$/u;
    await page.route(driver, (route) => route.abort());
    const failed = page.waitForEvent("requestfailed", (request) => driver.test(request.url()));
    await page.goto("/fixture-land");
    await failed;
    const sheet = page.getByRole("dialog", { name: en.layout.panels });
    await expect(sheet).toBeVisible();
    const cover = page.locator('main [data-map-cover="bottom"]');
    expect((await sheet.boundingBox())?.y).toBe((await cover.boundingBox())?.y);
    const handle = sheet.locator('[data-slot="drawer-handle"]');
    await expect(handle).toBeHidden();
    await handle.evaluate((button) => button.focus());
    await expect(handle).not.toBeFocused();
    const filters = page.getByRole("tab", { name: en.filters.heading });
    await filters.tap();
    await expect(page.getByRole("button", { name: en.completion.details })).toBeInViewport();
    await filters.press("Escape");
    await expect(sheet).toHaveAttribute("data-snap-point", "6.5rem");
  });

  test("one tap opens Progress settings above the Filters sheet", async ({ page }) => {
    await page.goto("/fixture-land");
    // The selected panel is mounted below the viewport until a tap raises the sheet.
    await page.getByRole("tab", { name: en.filters.heading }).tap();
    const settings = page.getByRole("button", { name: en.progress.settings, exact: true });
    await expect(settings).toBeInViewport({ ratio: 1 });
    await settings.tap();
    const dialog = page.getByRole("dialog", { name: en.progress.title });
    await expect(dialog).toBeFocused();
    expect(await dialog.evaluate((element) => element.parentElement === document.body)).toBe(true);
    await expect(page.locator("html")).toHaveCSS("overflow", "hidden");
    const first = dialog.getByRole("button", { name: en.progress.export });
    await expect(first).toBeEnabled();
    await page.keyboard.press("Shift+Tab");
    await expect(dialog.getByRole("button", { name: en.progress.closeLabel })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(first).toBeFocused();
    await page.locator('[data-slot="dialog-backdrop"]').tap({ position: { x: 4, y: 4 } });
    await expect(dialog).toBeHidden();
    await expect(settings).toBeFocused();
    await expect(page.locator("html")).not.toHaveCSS("overflow", "hidden");
  });

  test("an input method keeps Escape in both filled and empty filters", async ({ page }) => {
    await page.goto("/fixture-land");
    await page.getByRole("tab", { name: en.items.browse.tab }).tap();
    const filter = page.getByRole("searchbox");
    await expect(filter).toBeInViewport();
    for (const value of ["blade", ""]) {
      await filter.fill(value);
      for (const options of [{ isComposing: true }, { keyCode: 229 }]) {
        await filter.dispatchEvent("keydown", { key: "Escape", code: "Escape", ...options });
        await expect(filter).toHaveValue(value);
        await expect(filter).toBeFocused();
      }
    }
  });

  test("Escape dismisses the item before lowering the sheet", async ({ page }) => {
    await page.goto("/fixture-land?item=9000702");
    const detail = page.getByRole("region", { name: "Where to get Fixture Sword" });
    await expect(detail).toBeVisible();
    const items = page.getByRole("tab", { name: en.items.browse.tab });
    await items.tap();
    const filter = page.getByRole("searchbox");
    await expect(filter).toBeInViewport();
    await filter.press("Escape");
    await expect(detail).toBeHidden();
    await expect(filter).toBeFocused();
    await expect(filter).toBeInViewport();
    await filter.press("Escape");
    await expect(items).toBeFocused();
  });

  test("choosing an item from the full sheet focuses a visible detail", async ({ page }) => {
    await page.goto("/fixture-land");
    const items = page.getByRole("tab", { name: en.items.browse.tab });
    await items.tap();
    await page.getByRole("button", { name: en.layout.handle }).press("End");
    await page
      .getByRole("button", { name: "Show where to get Diagram: Fixture Crossbow", exact: true })
      .press("Enter");
    const detail = page.getByRole("region", { name: "Where to get Diagram: Fixture Crossbow" });
    await expect(detail).toBeFocused();
    await detail.tap({ trial: true });
    await page.keyboard.press("Escape");
    await expect(items).toBeFocused();
  });

  for (const [width, height] of [
    [360, 800],
    [390, 844],
    [844, 390],
  ] as const) {
    for (const [query, heading] of [
      ["monster=BE570000-00000000-00000000-00000010", "Where to find Fixture Wolf"],
      ["item=9000702", "Where to get Fixture Sword"],
    ] as const) {
      test(`${heading} leaves map controls tappable at ${width} × ${height}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await page.goto(`/fixture-land?${query}`);
        await expect(page.getByRole("heading", { name: heading })).toBeVisible();
        await page.getByRole("tab", { name: en.filters.heading }).tap();
        if (width < height)
          await expect(page.getByRole("button", { name: en.completion.details })).toBeInViewport();
        await page.getByRole("button", { name: en.share.view }).tap({ trial: true });
        await page.getByRole("button", { name: en.filters.layers }).tap();
        await expect(page.getByRole("dialog", { name: en.filters.layers })).toBeVisible();
      });
    }
  }
  test("Escape clears a filter, then collapses the sheet with focus on its tab", async ({
    page,
  }) => {
    await page.goto("/fixture-land");
    const items = page.getByRole("tab", { name: en.items.browse.tab });
    await items.tap();
    const filter = page.getByRole("searchbox");
    await expect(filter).toBeInViewport();
    await filter.fill("blade");
    await filter.press("Escape");
    await expect(filter).toHaveValue("");
    await expect(filter).toBeInViewport();
    await filter.press("Escape");
    await expect(items).toBeFocused();
    await expect(filter).not.toBeInViewport();
  });
});

for (const [tab, button, title] of [
  [
    en.items.browse.heading,
    "Show where to get Diagram: Fixture Crossbow",
    "Where to get Diagram: Fixture Crossbow",
  ],
  [
    en.gwent.checklist.heading,
    "Show where to get Fixture Lute Card",
    "Where to get Fixture Lute Card",
  ],
  [en.quests.heading, "The Fixture Errand", "The Fixture Errand"],
] as const) {
  test(`choosing from ${tab} moves focus into the detail and Escape returns it`, async ({
    page,
  }) => {
    await page.goto("/fixture-land");
    const trigger = page.getByRole("tab", { name: tab });
    await trigger.click();
    await page.getByRole("button", { name: button, exact: true }).press("Enter");
    const detail = page.getByRole(tab === en.quests.heading ? "heading" : "region", {
      name: title,
      exact: true,
    });
    await expect(detail).toBeVisible();
    await expect(detail).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
  });
}

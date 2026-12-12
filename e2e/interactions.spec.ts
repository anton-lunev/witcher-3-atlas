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
    const filter = page.getByRole("searchbox");
    await filter.fill("q?f/n");
    await filter.press("Escape");
    await expect(filter).toHaveValue("");
    await expect(filter).toBeFocused();
    await expect(place).toBeVisible();
  }
});

test.describe("phone panels", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("a monster view leaves map controls tappable above a raised sheet", async ({ page }) => {
    await page.goto("/fixture-land?monster=BE570000-00000000-00000000-00000010");
    await expect(page.getByRole("heading", { name: "Where to find Fixture Wolf" })).toBeVisible();
    await page.getByRole("tab", { name: en.filters.heading }).tap();
    await expect(page.getByRole("button", { name: en.completion.details })).toBeInViewport();
    await page.getByRole("button", { name: en.share.view }).tap({ trial: true });
    await page.getByRole("button", { name: en.filters.layers }).tap();
    await expect(page.getByRole("dialog", { name: en.filters.layers })).toBeVisible();
  });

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

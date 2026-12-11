import { afterEach, beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { agent } from "../../src/agent.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { fill, serve } from "../browser.ts";
import { CATALOG_FILES, openRegion, prepare } from "../agent/fixture.ts";
import { restoreUrl } from "../open-app.ts";

// A hidden tab sits under a hidden <Activity>: kept, but inert (docs/ui.md 9.2, Hidden tabs).
beforeEach(async () => {
  await prepare();
  serve(CATALOG_FILES);
});
afterEach(async () => {
  restoreUrl();
  await page.viewport(1920, 1080);
});

const act = async (...steps: Array<{ ref: string; action: string; args?: Array<unknown> }>) => {
  const result = await agent.act({ steps });
  expect(result.ok, result.error?.message).toBe(true);
};
const tab = (name: string) => page.getByRole("tab", { name, exact: true });
const panels = () => [...document.querySelectorAll<HTMLElement>('[role="tabpanel"]')];
const journal = () => page.getByRole("region", { name: en.quests.heading });
const gwent = () => page.getByRole("region", { name: en.gwent.checklist.heading });
const lute = fill(en.gwent.checklist.owned, { name: "Fixture Lute Card" });

test("on a desktop the hidden tabs stay in the page under a hidden Activity, out of reach of keys and the accessibility tree", async () => {
  localStorage.setItem("atlas.legendOpen", "true");
  await openRegion("/fixture-land");
  await expect.element(tab(en.filters.heading)).toHaveAttribute("aria-selected", "true");
  // React hides an Activity's top nodes with display: none; the Gwent list is built at idle priority.
  await expect.poll(() => document.querySelector('[aria-label="Gwent cards"]')).not.toBeNull();
  const hidden = document.querySelector<HTMLElement>('[aria-label="Gwent cards"]');
  expect(hidden?.checkVisibility()).toBe(false);
  await expect.element(gwent()).not.toBeInTheDocument();
  const check = () => hidden?.querySelector<HTMLElement>(`[aria-label="${lute}"]`);
  await expect.poll(check).not.toBeNull();
  const filtersTab = tab(en.filters.heading);
  filtersTab.element().focus();
  check()?.focus();
  await expect.element(filtersTab).toHaveFocus();
  await userEvent.tab();
  expect(hidden?.contains(document.activeElement)).toBe(false);
  await tab(en.gwent.checklist.heading).click();
  await expect.element(gwent()).toBeVisible();
  const filters = panels().find((panel) => !panel.hasAttribute("data-selected"));
  expect(filters?.checkVisibility()).toBe(false);
  // A closed panel shows no tab's content at all.
  await tab(en.gwent.checklist.heading).click();
  await expect.element(gwent()).not.toBeInTheDocument();
});

test("a tab opens as it was left: the journal's groups, the Gwent decks and its scroll position", async () => {
  localStorage.setItem("atlas.legendOpen", "true");
  // With the first deck collapsed the fixture needs a short panel to scroll (docs/ui.md §9.2).
  await page.viewport(1280, 340);
  await openRegion("/fixture-land");
  await tab(en.quests.heading).click();
  const group = journal().getByRole("button", { expanded: true }).first();
  const groupName = group.element().textContent ?? "";
  await group.click();
  await tab(en.gwent.checklist.heading).click();
  const firstDeck = () => gwent().getByRole("heading", { level: 3 }).first().getByRole("button");
  await expect.element(firstDeck()).toHaveAttribute("aria-expanded", "true");
  await firstDeck().click();
  await expect.element(firstDeck()).toHaveAttribute("aria-expanded", "false");
  const scroller = gwent().element().closest<HTMLElement>(".w3-scroll");
  if (scroller === null) throw new Error("The Gwent tab has no scroller");
  await expect.element(gwent().getByRole("checkbox", { name: lute })).not.toBeInTheDocument();
  expect(scroller.clientHeight).toBe(88);
  expect(scroller.scrollHeight - scroller.clientHeight).toBeGreaterThanOrEqual(40);
  const scrolled = new Promise((resolve) =>
    scroller.addEventListener("scroll", resolve, { once: true }),
  );
  scroller.scrollTop = 40;
  await scrolled;

  await tab(en.filters.heading).click();
  await expect.element(gwent()).not.toBeInTheDocument();
  await tab(en.quests.heading).click();
  await expect
    .element(journal().getByRole("button", { name: groupName, exact: true }))
    .toHaveAttribute("aria-expanded", "false");
  await tab(en.gwent.checklist.heading).click();
  await expect.element(firstDeck()).toHaveAttribute("aria-expanded", "false");
  await expect.poll(() => gwent().element().closest<HTMLElement>(".w3-scroll")?.scrollTop).toBe(40);
  expect(panels()).toHaveLength(5);
});

test("an agent reaches a control in a tab that is not open, and in a closed panel", async () => {
  localStorage.setItem("atlas.legendOpen", "true");
  await openRegion("/fixture-land");
  await expect.element(gwent()).not.toBeInTheDocument();
  expect(agent.snapshot().some(({ label, offPage }) => label === lute && !offPage)).toBe(false);
  await act({ ref: lute, action: "setChecked", args: [true] });
  await expect.element(page.getByRole("checkbox", { name: lute })).toBeChecked();

  await act({ ref: en.layout.choose, action: "setValue", args: ["filters"] });
  await tab(en.filters.heading).click();
  await expect.element(tab(en.filters.heading)).toHaveAttribute("aria-expanded", "false");
  await act({ ref: lute, action: "setChecked", args: [false] });
  await expect.element(page.getByRole("checkbox", { name: lute })).not.toBeChecked();
});

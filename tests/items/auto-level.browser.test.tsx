// The auto-level badge and the All items filter (docs/ui.md section 6.25.2): every row of an item
// whose level follows the player's says so, its card says how, and a saved copy never does.
import { agent } from "../../src/agent.ts";
import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { Schema } from "effect";
import { LootFile, SearchFile } from "../../src/data/schema.ts";
import i18n from "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import ru from "../../src/i18n/locales/ru/ui.json" with { type: "json" };
import { LOOT_REQUEST, openRegion, prepare, SMITH } from "../agent/fixture.ts";
import { fill, serve } from "../browser.ts";
import { counted, openApp, restoreUrl } from "../open-app.ts";
import { choose, openTab, panel } from "../routes/item-map.ts";
import { CATALOG, clearSaves } from "../saves/save-fixture.ts";
import { compareSave, gearFiles, generated } from "./gear-fixture.ts";

beforeEach(prepare);
afterEach(async () => {
  restoreUrl();
  await clearSaves();
  if (i18n.language !== "en") await i18n.changeLanguage("en");
});

const STRINGS = "/data/strings/en.cccccccccccccccc.json";
const SEARCH = "/data/search.2222222222222222.json";
const WORD = en.items.autoLevel.word;
const base = gearFiles(generated, 0, "both");
const search = Schema.decodeUnknownSync(SearchFile)(base[SEARCH]);
const loot = Schema.decodeUnknownSync(LootFile)(base[LOOT_REQUEST]);
const strings = base[STRINGS] as { readonly strings: object };
const catalog = (base as Readonly<Record<string, unknown>>)[`/${CATALOG}`] as {
  readonly items: ReadonlyArray<{ readonly id: string }>;
};

// Fixture Sword scales everywhere, North Wind within levels 20 to 24, Sentinel keeps level 10;
// Fixture Greaves scale where found but no place on the map gives them. The trader sells the sword.
const LONG = "Fixture Greaves of the Northern Kingdoms and the Isles";
const FILES: Readonly<Record<string, unknown>> = {
  ...base,
  [SEARCH]: {
    ...Schema.encodeSync(SearchFile)(search),
    items: Schema.encodeSync(SearchFile)(search).items.map((item) =>
      item.nameStringId === "9100000"
        ? { ...item, level: 10 }
        : item.nameStringId === "9100001"
          ? {
              ...item,
              level: 20,
              levelMax: 24,
              gear: { ...item.gear!, autogen: { ...generated.autogen, where: "range" } },
            }
          : item,
    ),
  },
  [LOOT_REQUEST]: {
    ...Schema.encodeSync(LootFile)(loot),
    items: Schema.encodeSync(LootFile)(loot).items.map((item) =>
      item.id === "fixture_sword" ? { ...item, scales: "everywhere" } : item,
    ),
    tables: Schema.encodeSync(LootFile)(loot).tables.map((table) =>
      table.id === "_store__fixture_trader"
        ? {
            ...table,
            entries: [
              ...table.entries,
              { item: "fixture_sword", quantity: { min: 1, max: 1 }, odds: { _tag: "Guaranteed" } },
            ],
          }
        : table,
    ),
  },
  [`/${CATALOG}`]: {
    ...catalog,
    items: [
      ...catalog.items.map((item) =>
        item.id === "fixture_sword" ? { ...item, scales: "everywhere" } : item,
      ),
      {
        id: "fixture_greaves",
        nameStringId: "9000799",
        category: "pants",
        quality: 3,
        level: 20,
        levelMax: 24,
        scales: "range",
      },
      { id: "fixture_long", nameStringId: "9000797", category: "pants", scales: "everywhere" },
      { id: "fixture_boots", nameStringId: "9000798", category: "boots", quality: 3, level: 9 },
    ],
  },
  [STRINGS]: {
    ...strings,
    strings: {
      ...strings.strings,
      "9000797": LONG,
      "9000799": "Fixture Greaves",
      "9000798": "Fixture Boots",
    },
  },
};

const button = (name: string) => panel().getByRole("button", { name, exact: true });
const row = (name: string) => button(fill(en.items.browse.choose, { name }));
const catalogRow = (name: string) => button(fill(en.items.browse.chooseCatalog, { name }));
const card = (name: string) => page.getByRole("dialog", { name, exact: true });
const marked = expect.stringContaining(WORD);
const names = () =>
  panel()
    .getByRole("button", { name: /^(Show locations for|Select catalog item) / })
    .elements()
    .map((el) =>
      el.getAttribute("aria-label")?.replace(/^(Show locations for|Select catalog item) /, ""),
    );
const open = async () => {
  serve(FILES);
  await openApp("/fixture-land");
  await expect.element(counted()).toBeVisible();
  await openTab();
};
// The badge's text is part of the row's description, so a screen reader and an agent hear it.
const badgeOf = (target: ReturnType<typeof row>) => target.getByText(WORD, { exact: true }).query();

test("All items marks the map and catalogue rows that scale, and none that keep their level", async () => {
  await open();
  await expect.element(row("Fixture Sword")).toHaveAccessibleDescription(marked);
  await expect.element(row("North Wind")).toHaveAccessibleDescription(marked);
  await expect.element(row("Sentinel")).not.toHaveAccessibleDescription(marked);
  expect(badgeOf(row("Sentinel"))).toBeNull();
  // An agent reads the badge in the row's text, beside the details button's name.
  const rowText = (name: string) =>
    agent.snapshot().find((entry) => entry.label === fill(en.items.dialog, { name }))?.row;
  expect(rowText("Fixture Sword")).toContain(WORD);
  expect(rowText("Sentinel")).toBeDefined();
  expect(rowText("Sentinel")).not.toContain(WORD);
  await panel().getByRole("searchbox").fill("Fixture");
  await expect.element(catalogRow("Fixture Greaves")).toHaveAccessibleDescription(marked);
  await expect.element(catalogRow("Fixture Boots")).not.toHaveAccessibleDescription(marked);
});

test("the filter lists only the auto-levelling items, or only those with a fixed level", async () => {
  await open();
  await choose(en.items.browse.autoLevel, en.items.browse.autoLevelOnly);
  await expect.poll(names).toEqual(expect.arrayContaining(["Fixture Sword", "North Wind"]));
  // The unfiltered list holds those too; on a loaded run the filter can land after them.
  await expect.poll(() => names().includes("Sentinel")).toBe(false);
  const only = names();
  expect(only).toContain("Fixture Greaves");
  expect(only).not.toContain("Sentinel");
  expect(only).not.toContain("Fixture Boots");
  await button(en.items.gear.view).click();
  await button(en.items.gear.all).click();
  await expect
    .element(panel().getByRole("combobox", { name: en.items.browse.autoLevel }))
    .toHaveTextContent(en.items.browse.autoLevelOnly);
  expect(names()).toEqual(only);
  await choose(en.items.browse.autoLevel, en.items.browse.autoLevelFixed);
  await expect.poll(names).toContain("Sentinel");
  const fixed = names();
  expect(fixed).toContain("Fixture Boots");
  for (const name of ["Fixture Sword", "North Wind", "Fixture Greaves"])
    expect(fixed).not.toContain(name);
  // A coin has no level to keep, so it is in neither list.
  expect(fixed).not.toContain("Fixture Coin");
  await choose(en.items.browse.autoLevel, en.items.browse.autoLevelAll);
  await expect.poll(names).toContain("Fixture Coin");
});

test("Gear for my level and the set view mark the scaling sword", async () => {
  await open();
  await button("Gear for my level").click();
  await panel().getByRole("textbox", { name: "Your level" }).fill("24");
  await expect.element(row("Fixture Sword")).toHaveAccessibleDescription(marked);
  await button("All items").click();
  await panel().getByRole("searchbox").fill("Fixture Sword");
  await button(en.items.browse.showOnMap).click();
  const mapped = page.getByRole("button", {
    name: fill(en.items.set.choose, { name: "Fixture Sword" }),
  });
  await expect.element(mapped).toHaveAccessibleDescription(marked);
});

test("the card says the level is set wherever the item is had", async () => {
  await open();
  await row("Fixture Sword").hover();
  await expect
    .element(card("Fixture Sword").getByText(en.items.autoLevel.explainEverywhere))
    .toBeVisible();
});

test("a merchant's stock line is marked and its card says a merchant sells it at your level", async () => {
  serve(FILES);
  await openRegion(`/fixture-land?sel=${SMITH}`);
  await page.getByRole("button", { name: en.catalog.stockGroup.weapons }).click();
  const line = page.getByRole("button", {
    name: fill(en.catalog.itemIn, {
      name: "Fixture Sword",
      section: en.catalog.stockGroup.weapons,
    }),
    exact: true,
  });
  await expect.element(line).toHaveAccessibleDescription(marked);
  const word = badgeOf(line)!;
  expect(word.clientWidth).toBe(word.scrollWidth);
  await line.click();
  await expect
    .element(
      page
        .getByRole("dialog", { name: "Fixture Sword" })
        .getByText(en.items.autoLevel.explainBought),
    )
    .toBeVisible();
});

test("a saved, equipped copy keeps its level: its half of the card has no badge", async () => {
  await compareSave();
  await open();
  await row("Fixture Sword").hover();
  const tip = card("Fixture Sword");
  await expect.element(tip.getByText("Equipped", { exact: true }).first()).toBeVisible();
  await expect.poll(() => tip.getByText(WORD, { exact: true }).elements().length).toBe(1);
  expect(tip.getByText(en.items.autoLevel.explainEverywhere).elements()).toHaveLength(1);
  const [candidate, saved] = tip.getByRole("region").elements();
  const top = (el: Element) => el.querySelector("dt")!.getBoundingClientRect().top;
  await expect.poll(() => Math.abs(top(candidate!) - top(saved!))).toBeLessThanOrEqual(0.5);
});

test("the Character panel and its popover omit the mark on a saved copy", async () => {
  await compareSave();
  serve(FILES);
  await openRegion("/fixture-land");
  await page.getByRole("button", { name: en.progress.settings }).click();
  const settings = page.getByRole("dialog", { name: en.progress.title });
  await settings.getByRole("button", { name: en.save.character, exact: true }).click();
  const line = settings.getByRole("button", {
    name: fill(en.catalog.itemIn, { name: "Fixture Sword", section: en.save.slotSteelSword }),
    exact: true,
  });
  await line.click();
  await expect.element(card("Fixture Sword").getByText("Critical hit chance")).toBeVisible();
  expect(badgeOf(line)).toBeNull();
  expect(badgeOf(card("Fixture Sword"))).toBeNull();
  expect(card("Fixture Sword").getByText(en.items.autoLevel.explainEverywhere).query()).toBeNull();
});

test("Russian names the badge and the filter in its own words", async () => {
  await open();
  await i18n.changeLanguage("ru");
  const sword = page.getByText(ru.items.autoLevel.word, { exact: true }).first();
  await expect.element(sword).toBeVisible();
  await expect
    .element(page.getByRole("combobox", { name: ru.items.browse.autoLevel, exact: true }))
    .toBeVisible();
  const choices = agent.snapshot().filter((entry) => entry.label === ru.items.browse.autoLevel);
  expect(choices).toHaveLength(1);
});

// docs/ui.md 6.25.2, Measured: the chip fits the name's line, so no row grows.
test.each([
  ["en", 1440, 900],
  ["ru", 1440, 900],
  ["en", 390, 844],
  ["ru", 390, 844],
] as const)(
  "a badged row is as tall as a plain one in %s at %i px",
  async (locale, width, tall) => {
    await page.viewport(width, tall);
    await open();
    await i18n.changeLanguage(locale);
    await document.fonts.ready;
    const labels = locale === "ru" ? ru : en;
    const list = page.getByRole("region", { name: labels.items.browse.heading });
    const item = (name: string) => list.getByRole("listitem").filter({ hasText: name });
    const box = (el: Element) => el.getBoundingClientRect();
    await expect
      .element(item("Fixture Sword").getByText(labels.items.autoLevel.word))
      .toBeVisible();
    const chip = box(item("Fixture Sword").getByText(labels.items.autoLevel.word).element());
    const name = box(item("Fixture Sword").getByText("Fixture Sword", { exact: true }).element());
    expect(
      Math.abs(
        box(item("Fixture Sword").element()).height - box(item("Sentinel").element()).height,
      ),
    ).toBeLessThanOrEqual(0.5);
    // The chip sits on the name's line, centred on it.
    expect(Math.abs(chip.top + chip.height / 2 - (name.top + name.height / 2))).toBeLessThanOrEqual(
      0.5,
    );
    const longRow = item(LONG);
    const word = longRow.getByText(labels.items.autoLevel.word, { exact: true }).element();
    const frame = word.parentElement!;
    const icon = frame.querySelector("svg")!;
    const longName = longRow.getByText(LONG, { exact: true }).element();
    const height = box(longRow.element()).height;
    expect(box(word).width).toBe(0);
    expect(box(icon).width).toBeGreaterThan(0);
    expect(box(frame).right).toBeLessThanOrEqual(box(longRow.element()).right);
    frame.parentElement!.style.display = "none";
    longName.style.maxWidth = "none";
    expect(box(longRow.element()).height).toBe(height);
    await page.viewport(1920, 1080);
  },
);

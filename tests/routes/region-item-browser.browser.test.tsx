/// <reference types="@vitest/browser-playwright" />
// The Items tab (docs/ui.md section 6.25): filters and sort over the search file's items, a row
// selects its pins, and Show on map draws every listed item's places, up to its bound.
import { Schema } from "effect";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { agent } from "../../src/agent.ts";
import { AtlasEntry, SearchFile, StringsFile } from "../../src/data/schema.ts";
import i18n from "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import ru from "../../src/i18n/locales/ru/ui.json" with { type: "json" };
import { MAP_ITEMS_MAX, ROWS_PER_PAGE } from "../../src/items/browse.ts";
import { CATALOG_FILES, CHEST, openRegion, param, prepare } from "../agent/fixture.ts";
import { atRest, fill, serve } from "../browser.ts";
import { DIMMED_OPACITY } from "../../src/map/highlight.ts";
import { card, historyIndex, inOpenMap, openApp, restoreUrl } from "../open-app.ts";
import { choose, openTab, panel, watchItemMap } from "./item-map.ts";

const SWORD = "9000702";
const MOSS = "9000701";
const ROOT = "9000700";
const STRINGS = "/data/strings/en.cccccccccccccccc.json";
const atlas = Schema.decodeUnknownSync(AtlasEntry)(CATALOG_FILES["/atlas.json"]);
const SEARCH = `/${atlas.search ?? ""}`;
const encoded = Schema.encodeSync(SearchFile)(
  Schema.decodeUnknownSync(SearchFile)(CATALOG_FILES[SEARCH]),
);
// What the tooltips would add: the sword is a level 12 steel sword, the two herbs are alchemy
// ingredients without a level.
const facts: Readonly<Record<string, object>> = {
  [SWORD]: { category: "steelsword", level: 12, quality: 4 },
  [MOSS]: { category: "alchemy_ingredient" },
  [ROOT]: { category: "alchemy_ingredient" },
};
const withFacts = (items: typeof encoded.items) =>
  items.map((item) => ({ ...item, ...facts[item.nameStringId] }));
const strings = Schema.decodeUnknownSync(StringsFile)(CATALOG_FILES[STRINGS]).strings;
const labels = {
  categories: [
    { category: "steelsword", nameStringId: "9000980" },
    { category: "alchemy_ingredient", nameStringId: "9000981" },
    { category: "misc", nameStringId: "9000982" },
  ],
  rarity: [{ quality: 4, nameStringId: "9000983" }],
};
const BROWSE_FILES: Readonly<Record<string, unknown>> = {
  ...CATALOG_FILES,
  [STRINGS]: {
    ...(CATALOG_FILES[STRINGS] as object),
    strings: {
      ...strings,
      "9000980": "Steel Sword",
      "9000981": "Alchemy Ingredient",
      "9000982": "Other",
      "9000983": "Relic",
    },
  },
  [SEARCH]: { ...encoded, items: withFacts(encoded.items), itemLabels: labels },
};
// One more coin than Show on map draws at once, each sold where the fixture's coin is.
const coin = encoded.items.find((item) => item.nameStringId === "9000704");
const extra = Array.from({ length: MAP_ITEMS_MAX }, (_, at) => String(9100000 + at));
const MANY_FILES: Readonly<Record<string, unknown>> = {
  ...BROWSE_FILES,
  [STRINGS]: {
    ...(BROWSE_FILES[STRINGS] as object),
    strings: {
      ...(BROWSE_FILES[STRINGS] as { strings: object }).strings,
      ...Object.fromEntries(extra.map((name, at) => [name, `Fixture Coin ${at + 1}`])),
    },
  },
  [SEARCH]: {
    ...encoded,
    items: [
      ...withFacts(encoded.items),
      ...extra.map((nameStringId) => ({ ...coin, nameStringId })),
    ],
    itemLabels: labels,
  },
};
// Above the bound, and with a second region, Other Land, where a smith sells the moss too.
const many = MANY_FILES[SEARCH] as typeof encoded;
const mossAt = many.items.findIndex((item) => item.nameStringId === MOSS);
// An empty catalogue: Source shows, and every item keeps its place on the map.
const AGENT_CATALOG = "data/items/catalog.eeeeeeeeeeeeeeee.json";
const AGENT_ITEM_STRINGS = "data/strings/items-en.ffffffffffffffff.json";
const AGENT_FILES: Readonly<Record<string, unknown>> = {
  ...MANY_FILES,
  [`/${AGENT_CATALOG}`]: { items: [], quests: [] },
  [`/${AGENT_ITEM_STRINGS}`]: { locale: "en", strings: {} },
  "/atlas.json": {
    ...Schema.encodeSync(AtlasEntry)(atlas),
    itemCatalog: AGENT_CATALOG,
    locales: Schema.encodeSync(AtlasEntry)(atlas).locales.map((locale) => ({
      ...locale,
      itemStrings: AGENT_ITEM_STRINGS,
    })),
    regions: [
      ...Schema.encodeSync(AtlasEntry)(atlas).regions,
      {
        id: "other-land",
        manifest: "data/regions/other-land/manifest.aaaaaaaaaaaaaaaa.json",
        nameStringIds: ["9000990"],
      },
    ],
  },
  [STRINGS]: {
    ...(MANY_FILES[STRINGS] as object),
    strings: { ...(MANY_FILES[STRINGS] as { strings: object }).strings, "9000990": "Other Land" },
  },
  [SEARCH]: {
    ...many,
    regions: [...many.regions, "other-land"],
    spots: [
      ...many.spots,
      {
        _tag: "Merchant",
        region: many.regions.length,
        sel: "other-land/Herbalist/herbalist",
        pinType: "Herbalist",
        kinds: ["Herbalist"],
        x: 5,
        y: 5,
      },
    ],
    items: many.items.map((item, at) =>
      at === mossAt ? { ...item, sold: [...item.sold, many.spots.length] } : item,
    ),
  },
};

let itemMap: ReturnType<typeof watchItemMap>;
beforeEach(async () => {
  await prepare();
  serve(BROWSE_FILES);
  itemMap = watchItemMap();
});
afterEach(async () => {
  vi.restoreAllMocks();
  restoreUrl();
  if (i18n.language !== "en") await i18n.changeLanguage("en");
  await page.viewport(1920, 1080);
});

const rowNames = () =>
  panel()
    .getByRole("button", { name: /^Show locations for / })
    .elements()
    .map((row) => row.getAttribute("aria-label")?.replace("Show locations for ", ""));
const count = (n: number) => fill(en.items.browse.count_other, { formatted: n });

test("a 4,000 item catalogue mounts one page and can find a name beyond it", async () => {
  const ids = Array.from({ length: 4000 - encoded.items.length }, (_, n) => String(9100000 + n));
  serve({
    ...BROWSE_FILES,
    [STRINGS]: {
      locale: "en",
      strings: { ...strings, ...Object.fromEntries(ids.map((id) => [id, `Coin ${id}`])) },
    },
    [SEARCH]: {
      ...encoded,
      items: [...encoded.items, ...ids.map((nameStringId) => ({ ...coin, nameStringId }))],
    },
  });
  await openRegion("/fixture-land");
  await openTab();
  await expect.poll(() => panel().element().querySelectorAll("li").length).toBe(ROWS_PER_PAGE);
  const first = panel()
    .getByRole("button", { name: /^Show locations for / })
    .first()
    .element();
  expect(getComputedStyle(first).contentVisibility).toBe("auto");
  expect(getComputedStyle(first).containIntrinsicSize).toBe("auto 48px");
  await panel().getByRole("searchbox").fill("9103990");
  await expect.poll(rowNames).toEqual(["Coin 9103990"]);
});

test("Escape clears the name first and the level field steps within the item bounds", async () => {
  await openRegion("/fixture-land");
  await openTab();
  const filter = panel().getByRole("searchbox", { name: en.items.browse.filter });
  await filter.fill("roo");
  await expect.poll(rowNames).toEqual(["Fixture Root"]);
  await userEvent.keyboard("{Escape}");
  await expect.element(filter).toHaveFocus();
  await expect.element(filter).toHaveValue("");
  await expect.poll(rowNames).toHaveLength(5);

  const level = panel().getByRole("textbox", { name: en.items.browse.levelFrom });
  await level.fill("12");
  await userEvent.keyboard("{Home}");
  await expect.element(level).toHaveValue("1");
  await userEvent.keyboard("{End}");
  await expect.element(level).toHaveValue("100");
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(level).toHaveValue("99");
  await level.fill("");
  await expect.poll(rowNames).toHaveLength(5);
});

test("the tab filters by category, level, quality and name, and sorts by level, then name", async () => {
  await openRegion("/fixture-land");
  await openTab();
  // Every item with a place: the sword, the herbs, the coin and the map.
  await expect.element(panel().getByText(count(5))).toBeVisible();
  // The sword alone has a level, so it comes first; the rest by name.
  expect(rowNames()).toEqual([
    "Fixture Sword",
    "Fixture Coin",
    "Fixture Map",
    "Fixture Moss",
    "Fixture Root",
  ]);
  await choose(en.items.browse.category, "Alchemy Ingredient");
  await expect.poll(rowNames).toEqual(["Fixture Moss", "Fixture Root"]);
  await panel().getByRole("searchbox", { name: en.items.browse.filter }).fill("roo");
  await expect.poll(rowNames).toEqual(["Fixture Root"]);
  await panel().getByRole("searchbox", { name: en.items.browse.filter }).fill("");
  await choose(en.items.browse.category, en.items.browse.allCategories);
  // A level range keeps only items with a level in it.
  await panel().getByRole("textbox", { name: en.items.browse.levelFrom }).fill("10");
  await expect.poll(rowNames).toEqual(["Fixture Sword"]);
  await panel().getByRole("textbox", { name: en.items.browse.levelTo }).fill("11");
  await expect.element(panel().getByText(en.items.browse.none)).toBeVisible();
  await panel().getByRole("textbox", { name: en.items.browse.levelFrom }).fill("");
  await panel().getByRole("textbox", { name: en.items.browse.levelTo }).fill("");
  await choose(en.items.browse.quality, "Relic");
  await expect.poll(rowNames).toEqual(["Fixture Sword"]);
  await choose(en.items.browse.quality, en.items.browse.anyQuality);
  await choose(en.items.browse.sort, en.items.browse.sortName);
  await expect.poll(() => rowNames()[0]).toBe("Fixture Coin");
  // A row says its level and its sources by kind.
  await expect.element(panel().getByText(/^Level 12 · 1 place$/u)).toBeVisible();
});

test("two items of one name say what tells them apart, and From above To lists nothing", async () => {
  // A Blood and Wine root of the same name, sold where the root grows (owner ruling, 2026-12-12).
  const root = encoded.items.find((item) => item.nameStringId === ROOT);
  serve({
    ...BROWSE_FILES,
    [STRINGS]: {
      ...(BROWSE_FILES[STRINGS] as object),
      strings: {
        ...(BROWSE_FILES[STRINGS] as { strings: object }).strings,
        "9000799": "Fixture Root",
      },
    },
    [SEARCH]: {
      ...(BROWSE_FILES[SEARCH] as object),
      items: [
        ...withFacts(encoded.items),
        { ...root, ...facts[ROOT], nameStringId: "9000799", expansion: "blood-and-wine" },
      ],
    },
  });
  await openRegion("/fixture-land");
  await openTab();
  await panel().getByRole("searchbox", { name: en.items.browse.filter }).fill("roo");
  await expect
    .poll(rowNames)
    .toEqual(["Fixture Root (Base game)", "Fixture Root (Blood and Wine)"]);
  await expect.element(panel().getByText(/^Blood and Wine · /u)).toBeVisible();
  await panel().getByRole("searchbox", { name: en.items.browse.filter }).fill("");
  await panel().getByRole("textbox", { name: en.items.browse.levelFrom }).fill("20");
  await panel().getByRole("textbox", { name: en.items.browse.levelTo }).fill("10");
  await expect.element(panel().getByText(en.items.browse.none)).toBeVisible();
});

test("Show on map keeps the distinctions and opens the chosen ID on a phone", async () => {
  const root = encoded.items.find((item) => item.nameStringId === ROOT);
  serve({
    ...BROWSE_FILES,
    [STRINGS]: { locale: "en", strings: { ...strings, "9000799": "Fixture Root" } },
    [SEARCH]: {
      ...encoded,
      items: [
        { ...root, ...facts[ROOT], nameStringId: "9000799", expansion: "blood-and-wine" },
        ...withFacts(encoded.items),
      ],
    },
  });
  await page.viewport(375, 812);
  await openRegion("/fixture-land");
  await page.getByRole("tab", { name: en.items.browse.tab }).click();
  await panel().getByRole("searchbox").fill("roo");
  await expect.poll(rowNames).toHaveLength(2);
  await i18n.changeLanguage("ru");
  const label = fill(ru.items.browse.chooseDistinct, {
    name: "Fixture Root",
    distinction: ru.filters.expansion.bloodAndWine,
  });
  const button = () => page.getByRole("button", { name: label, exact: true });
  await expect.element(button()).toBeVisible();
  expect(button().element().scrollWidth).toBeLessThanOrEqual(button().element().clientWidth);
  await page.getByRole("button", { name: ru.items.browse.showOnMap }).click();
  await expect.poll(() => param("items")).toBe(JSON.stringify([9000799, Number(ROOT)]));
  await expect.element(page.getByRole("heading", { name: ru.items.set.shown })).toBeVisible();
  const mapped = fill(ru.items.set.chooseDistinct, {
    name: "Fixture Root",
    distinction: ru.filters.expansion.bloodAndWine,
  });
  const visible = agent
    .snapshot()
    .filter((entry) => !entry.offPage)
    .map((entry) => entry.label);
  expect(visible.filter((name) => name === label)).toHaveLength(1);
  expect(visible.filter((name) => name === mapped)).toHaveLength(1);
  await page.getByRole("button", { name: mapped }).click();
  await expect.poll(() => param("item")).toBe("9000799");
  await expect
    .element(page.getByRole("button", { name: mapped }))
    .toHaveAttribute("aria-current", "true");
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => param("items")).toBe(JSON.stringify([9000799, Number(ROOT)]));
});

test("a link to either twin selects the merged row and Copy link preserves the ID", async () => {
  const root = encoded.items.find((item) => item.nameStringId === ROOT);
  serve({
    ...BROWSE_FILES,
    [STRINGS]: { locale: "en", strings: { ...strings, "9000799": "Fixture Root" } },
    [SEARCH]: {
      ...encoded,
      items: [{ ...root, ...facts[ROOT], nameStringId: "9000799" }, ...withFacts(encoded.items)],
    },
  });
  const copy = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  await page.viewport(844, 390);
  await openApp("/fixture-land?item=9000799");
  await openTab();
  const button = panel().getByRole("button", {
    name: fill(en.items.browse.choose, { name: "Fixture Root" }),
    exact: true,
  });
  await expect.element(button).toHaveAttribute("aria-current", "true");
  await page.getByRole("button", { name: en.share.item }).click();
  await expect.poll(() => copy.mock.lastCall?.[0]).toBeTruthy();
  expect(new URL(copy.mock.lastCall![0]).searchParams.get("item")).toBe("9000799");
  await button.click();
  await expect.poll(() => param("item")).toBe(ROOT);
  await panel().getByRole("searchbox").fill("roo");
  await expect.poll(rowNames).toEqual(["Fixture Root"]);
  await panel().getByRole("button", { name: en.items.browse.showOnMap }).click();
  await expect.poll(() => param("items")).toBe(JSON.stringify([Number(ROOT)]));
  await page.getByRole("button", { name: en.share.items }).click();
  await expect
    .poll(() => new URL(copy.mock.lastCall![0]).searchParams.get("items"))
    .toBe(JSON.stringify([Number(ROOT)]));
});

test("the Category menu includes a map item's other definition", async () => {
  serve({
    ...AGENT_FILES,
    [SEARCH]: BROWSE_FILES[SEARCH],
    [`/${AGENT_CATALOG}`]: {
      items: [{ id: "other_root", nameStringId: ROOT, category: "book" }],
      quests: [],
    },
  });
  await openRegion("/fixture-land");
  await openTab();
  await choose(en.items.browse.category, en.items.browse.categoryName.book);
  await expect.poll(rowNames).toEqual(["Fixture Root"]);
});

test("a row toggles its pins in place and Where to get it opens the view", async () => {
  await openRegion("/fixture-land");
  await openTab();
  await choose(en.items.browse.category, "Steel Sword");
  const tabContent = panel().element().closest('[role="tabpanel"]')?.firstElementChild;
  if (!(tabContent instanceof HTMLElement)) throw new Error("The Items tab has no content");
  const sword = panel().getByRole("button", {
    name: fill(en.items.browse.choose, { name: "Fixture Sword" }),
  });
  const button = sword.element();
  await sword.hover();
  await expect.element(page.getByRole("dialog", { name: "Fixture Sword" })).toBeVisible();
  await sword.click();
  await expect.poll(() => param("item")).toBe(SWORD);
  const heading = fill(en.items.heading, { name: "Fixture Sword" });
  await expect.element(page.getByRole("heading", { name: heading })).not.toBeInTheDocument();
  expect(tabContent.isConnected).toBe(true);
  expect(tabContent.style.display).toBe("");
  await expect.element(sword).toHaveAttribute("aria-current", "true");
  await expect.poll(itemMap.highlighted).toEqual([CHEST]);
  await expect.poll(() => inOpenMap(30, 30)).toBe(true);
  expect(itemMap.dimmed()).toContain(DIMMED_OPACITY);
  await sword.click();
  await expect.poll(() => param("item")).toBeNull();
  await expect.poll(itemMap.highlighted).toEqual([]);
  expect(button.hasAttribute("aria-current")).toBe(false);
  await sword.click();
  await expect.poll(itemMap.highlighted).toEqual([CHEST]);
  await page.getByRole("tab", { name: en.filters.heading }).click();
  await expect.poll(itemMap.highlighted).toEqual([CHEST]);
  await openTab();
  await expect.element(sword).toHaveAttribute("aria-current", "true");
  await sword.hover();
  await page
    .getByRole("dialog", { name: "Fixture Sword" })
    .getByRole("button", { name: heading })
    .click();
  await expect.element(page.getByRole("heading", { name: heading })).toBeVisible();
  history.back();
  await expect.element(sword).toHaveAttribute("aria-current", "true");
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => param("item")).toBeNull();
  await expect.poll(rowNames).toEqual(["Fixture Sword"]);
});

test("filters keep matching selections and clear pins when the item leaves the results", async () => {
  await openRegion("/fixture-land");
  await openTab();
  const sword = panel().getByRole("button", { name: "Show locations for Fixture Sword" });
  await sword.click();
  const filter = panel().getByRole("searchbox");
  await filter.fill("swo");
  await expect.poll(rowNames).toEqual(["Fixture Sword"]);
  await expect.element(sword).toHaveAttribute("aria-current", "true");
  await filter.fill("roo");
  await expect.poll(rowNames).toEqual(["Fixture Root"]);
  await expect.poll(() => param("item")).toBeNull();
  await expect.poll(itemMap.highlighted).toEqual([]);
  await expect.element(filter).toHaveFocus();
});

test("Show on map draws every listed item's places, and Back leaves", async () => {
  await openRegion("/fixture-land");
  await openTab();
  await choose(en.items.browse.category, "Alchemy Ingredient");
  await expect.poll(rowNames).toEqual(["Fixture Moss", "Fixture Root"]);
  const before = historyIndex();
  await panel().getByRole("button", { name: en.items.browse.showOnMap }).click();
  await expect.poll(() => param("items")).toBe(JSON.stringify([Number(MOSS), Number(ROOT)]));
  expect(historyIndex()).toBe(before + 1);
  const heading = fill(en.items.set.heading_other, { formatted: 2 });
  await expect.element(page.getByRole("heading", { name: heading })).toBeVisible();
  // Both plants and the herbalist who sells them, each place once.
  await expect.poll(() => itemMap.highlighted().length).toBe(3);
  const root = page.getByRole("button", {
    name: fill(en.items.set.choose, { name: "Fixture Root" }),
  });
  await root.hover();
  await expect.element(page.getByRole("dialog", { name: "Fixture Root" })).toBeVisible();
  await root.click();
  await expect.element(root).toHaveAttribute("aria-current", "true");
  await expect.poll(itemMap.highlighted).toHaveLength(2);
  await expect.poll(() => param("item")).toBe(ROOT);
  expect(param("items")).toBeNull();
  await page
    .getByRole("button", { name: fill(en.items.set.details, { name: "Fixture Root" }) })
    .click();
  const view = fill(en.items.heading, { name: "Fixture Root" });
  await page.getByRole("button", { name: view, exact: true }).click();
  await expect.element(page.getByRole("region", { name: view })).toBeVisible();
  history.back();
  await expect.element(root).toHaveAttribute("aria-current", "true");
  history.back();
  await expect.poll(() => param("items")).not.toBeNull();
  await expect.element(root).not.toHaveAttribute("aria-current");
  await expect.poll(itemMap.highlighted).toHaveLength(3);
  history.back();
  await expect.poll(() => param("items")).toBeNull();
  await expect.element(panel()).toBeVisible();
});

test("a selected place's card says which of the shown items it gives", async () => {
  const items = encodeURIComponent(JSON.stringify([Number(SWORD), 9000703]));
  // The view hides the legend and its count, so the page is opened without waiting for it.
  await openApp(`/fixture-land?x=30&y=30&res=0.25&items=${items}&sel=${CHEST}`);
  await expect
    .element(card().getByText(fill(en.items.set.note.found, { item: "Fixture Sword" })))
    .toBeVisible();
  await expect
    .element(card().getByText(fill(en.items.set.note.sold, { item: "Fixture Map" })))
    .not.toBeInTheDocument();
});

test("above the bound Show on map is disabled and says why", async () => {
  serve(MANY_FILES);
  await openRegion("/fixture-land");
  await openTab();
  const total = 5 + MAP_ITEMS_MAX;
  await expect.element(panel().getByText(count(total))).toBeVisible();
  const button = panel().getByRole("button", { name: en.items.browse.showOnMap });
  const why = `Show on map can display up to ${MAP_ITEMS_MAX} items. Of the items listed, ${total} have a place on the map.`;
  await expect.element(button).toHaveAttribute("aria-disabled", "true");
  await expect.element(button).toHaveAccessibleDescription(why);
  await button.click({ force: true });
  expect(param("items")).toBeNull();
  // A page of rows at a time.
  expect(rowNames()).toHaveLength(100);
  await panel()
    .getByRole("button", { name: fill(en.items.browse.more_other, { formatted: 5, left: 5 }) })
    .click();
  await expect.poll(() => rowNames().length).toBe(total);
  // Narrowed to the bound, it draws.
  await panel().getByRole("searchbox", { name: en.items.browse.filter }).fill("coin 1");
  await expect.element(button).not.toHaveAttribute("aria-disabled");
});

test("the map limit describes 101 filtered items in Russian and stays keyboard accessible", async () => {
  serve(MANY_FILES);
  await openRegion("/fixture-land");
  await openTab();
  await panel().getByRole("searchbox", { name: en.items.browse.filter }).fill("coin");
  await i18n.changeLanguage("ru");
  const show = page.getByRole("button", { name: ru.items.browse.showOnMap });
  await expect
    .element(show)
    .toHaveAccessibleDescription(
      "«Показать на карте» отображает до 100 предметов. В списке 101 предмет с местом на карте.",
    );
  show.element().focus();
  await expect.element(show).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  expect(param("items")).toBeNull();
});

test("an agent reaches every control of the tab and of the set view, each named once", async () => {
  serve(AGENT_FILES);
  await openRegion("/fixture-land");
  const act = async (ref: string, action: string, args?: Array<unknown>) => {
    const result = await agent.act({
      steps: [{ ref, action, ...(args === undefined ? {} : { args }) }],
    });
    expect(result.ok, result.error?.message).toBe(true);
  };
  const labels = () =>
    agent
      .snapshot()
      .filter((entry) => entry.offPage !== true)
      .map((entry) => entry.label ?? "");
  const unique = () => {
    const named = labels().filter((label) => label !== "");
    expect(named.filter((label, at) => named.indexOf(label) !== at)).toEqual([]);
  };
  await act(en.layout.choose, "setValue", ["items"]);
  await expect.element(panel()).toBeVisible();
  const total = 5 + MAP_ITEMS_MAX;
  await expect.element(panel().getByText(count(total))).toBeVisible();
  const more = fill(en.items.browse.more_other, { formatted: 5, left: 5 });
  for (const label of [
    en.items.browse.filter,
    en.items.browse.category,
    en.items.browse.quality,
    en.items.browse.expansion,
    en.items.browse.sort,
    en.items.browse.source,
    en.items.browse.autoLevel,
    en.items.browse.levelFrom,
    en.items.browse.levelTo,
    en.items.browse.showOnMap,
  ]) {
    expect(labels(), `${label} is missing from the snapshot`).toContain(label);
  }
  // After a hundred rows the snapshot stops; the agent finds the button by query.
  const found = await agent.query({ text: "Show 5 more" });
  expect(Array.isArray(found) ? found.map((entry) => entry.label) : found).toEqual([more]);
  unique();
  // Source: no item here lacks a place, so "No place on the map" lists none.
  await act(en.items.browse.source, "setValue", ["none"]);
  await expect.poll(() => rowNames().length).toBe(0);
  await act(en.items.browse.source, "setValue", ["all"]);
  await expect.poll(() => rowNames().length).toBe(ROWS_PER_PAGE);
  // Auto-levelling: no fixture item scales, so "only" lists none and "all" lists them again.
  await act(en.items.browse.autoLevel, "setValue", ["only"]);
  await expect.poll(() => rowNames().length).toBe(0);
  await act(en.items.browse.autoLevel, "setValue", ["all"]);
  await expect.poll(() => rowNames().length).toBe(ROWS_PER_PAGE);
  await act(more, "press");
  await expect.poll(() => rowNames().length).toBe(total);
  await act(en.layout.choose, "setValue", ["filters"]);
  await act(en.layout.choose, "setValue", ["items"]);
  await expect.poll(() => rowNames().length).toBe(total);
  await act(en.items.browse.category, "setValue", ["alchemy_ingredient"]);
  await act(en.items.browse.filter, "setValue", ["moss"]);
  await expect.poll(rowNames).toEqual(["Fixture Moss"]);
  const moss = fill(en.items.browse.choose, { name: "Fixture Moss" });
  expect(labels()).toContain(moss);
  unique();
  await act(en.items.browse.showOnMap, "press");
  await expect.poll(() => param("items")).toBe(JSON.stringify([Number(MOSS)]));
  // The set view: Clear, fit, the other region and each shown item, once each.
  const heading = fill(en.items.set.heading_one, { formatted: 1 });
  const other = fill(en.items.regionLabel, {
    region: "Other Land",
    summary: fill(en.search.soldByCount_one, { formatted: 1 }),
  });
  const mapped = fill(en.items.set.choose, { name: "Fixture Moss" });
  const own = [fill(en.items.closeLabel, { heading }), en.items.fit, other, mapped];
  await expect.poll(labels).toContain(other);
  for (const label of own)
    expect(labels(), `${label} is missing from the snapshot`).toContain(label);
  unique();
  await act(en.items.fit, "press");
  await act(mapped, "press");
  await expect.poll(() => param("item")).toBe(MOSS);
  expect(param("items")).toBeNull();
  history.back();
  await expect.poll(() => param("items")).toBe(JSON.stringify([Number(MOSS)]));
  await expect.poll(labels).toContain(other);
  await act(other, "press");
  await expect.poll(() => location.pathname).toBe("/other-land");
  expect(param("items")).toBe(JSON.stringify([Number(MOSS)]));
});

test("Escape leaves the set view for the tab as it was", async () => {
  await openRegion("/fixture-land");
  await openTab();
  await choose(en.items.browse.category, "Alchemy Ingredient");
  await panel().getByRole("button", { name: en.items.browse.showOnMap }).click();
  const heading = fill(en.items.set.heading_other, { formatted: 2 });
  await expect.element(page.getByRole("heading", { name: heading })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => param("items")).toBeNull();
  await expect.element(panel()).toBeVisible();
  await expect.poll(rowNames).toEqual(["Fixture Moss", "Fixture Root"]);
  expect(itemMap.highlighted()).toEqual([]);
});

test("on a phone the Items tab keeps the sheet raised while selecting a row", async () => {
  await page.viewport(414, 896);
  await openRegion("/fixture-land");
  await page.getByRole("tab", { name: en.items.browse.tab }).click();
  await expect.element(panel()).toBeVisible();
  await panel()
    .getByRole("button", { name: fill(en.items.browse.choose, { name: "Fixture Sword" }) })
    .click();
  await expect.poll(() => param("item")).toBe(SWORD);
  await expect
    .element(page.getByRole("heading", { name: fill(en.items.heading, { name: "Fixture Sword" }) }))
    .not.toBeInTheDocument();
  await expect.element(panel()).toBeVisible();
  await expect.poll(itemMap.highlighted).toEqual([CHEST]);
});

test("changing the selected item keeps a scrolled list in place", async () => {
  serve(MANY_FILES);
  await openRegion("/fixture-land");
  await openTab();
  const rows = panel().getByRole("button", { name: /^Show locations for Fixture Coin/ });
  const first = rows.nth(48);
  const second = rows.nth(49);
  await expect.element(first).toBeVisible();
  // Playwright scrolls a partially visible second row to the centre before sending its click.
  const tab = panel().element().closest(".w3-scroll")!;
  // Chromium replaces offscreen rows' intrinsic heights when the scroll brings them into view, on a
  // loaded run also after the next scroll, and a hover over a row that moved scrolls it to the
  // edge; centre and hover again until the list holds still.
  for (let attempt = 0; attempt < 5; attempt++) {
    first.element().scrollIntoView({ block: "center" });
    await atRest(first.element());
    await first.hover();
    await atRest(first.element());
    if (second.element().getBoundingClientRect().bottom < tab.getBoundingClientRect().bottom) break;
  }
  expect(second.element().getBoundingClientRect().bottom).toBeLessThan(
    tab.getBoundingClientRect().bottom,
  );
  const before = tab.scrollTop;
  expect(before).toBeGreaterThan(0);
  await first.click();
  await expect.element(first).toHaveAttribute("aria-current", "true");
  expect(tab.scrollTop).toBe(before);
  await second.click();
  await expect.element(second).toHaveAttribute("aria-current", "true");
  await expect.element(first).not.toHaveAttribute("aria-current");
  expect(tab.scrollTop).toBe(before);
});

test.each([
  [1440, 900],
  [390, 844],
  [320, 640],
])("at %i × %i px a filled level range keeps a caption over each end", async (width, height) => {
  await page.viewport(width, height);
  await openRegion("/fixture-land");
  await openTab();
  const ends = [
    [en.items.browse.levelFrom, "5"],
    [en.items.browse.levelTo, "12"],
  ] as const;
  for (const [name, value] of ends) await panel().getByRole("textbox", { name }).fill(value);
  await document.fonts.ready;
  const boxes = ends.map(([name]) => {
    const caption = panel().getByText(name, { exact: true });
    const field = panel().getByRole("textbox", { name }).element().parentElement!;
    return {
      caption,
      captionBox: caption.element().getBoundingClientRect(),
      field: field.getBoundingClientRect(),
    };
  });
  for (const { caption, captionBox, field } of boxes) {
    await expect.element(caption).toBeVisible();
    expect(Math.abs(captionBox.left - field.left)).toBeLessThanOrEqual(0.5);
    expect(captionBox.bottom).toBeLessThanOrEqual(field.top + 0.5);
    expect(field.top - captionBox.top).toBeLessThanOrEqual(28);
  }
  const [from, to] = boxes;
  expect(Math.abs(from!.captionBox.top - to!.captionBox.top)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(from!.field.top - to!.field.top)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(from!.field.height - to!.field.height)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(from!.field.width - to!.field.width)).toBeLessThanOrEqual(0.5);
});

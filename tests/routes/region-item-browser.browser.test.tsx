/// <reference types="@vitest/browser-playwright" />
// The Items tab (docs/ui.md section 6.25): filters and sort over the search file's items, a row
// opens the item view, and Show on map draws every listed item's places, up to its bound.
import { Schema } from "effect";
import OlMap from "ol/Map";
import type BaseLayer from "ol/layer/Base";
import type VectorLayer from "ol/layer/Vector";
import type Cluster from "ol/source/Cluster";
import { afterEach, beforeEach, expect, type MockInstance, test, vi } from "vitest";
import { page } from "vitest/browser";
import { agent } from "../../src/agent.ts";
import { AtlasEntry, SearchFile, StringsFile } from "../../src/data/schema.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { MAP_ITEMS_MAX } from "../../src/items/browse.ts";
import { HIGHLIGHT_PIN_LAYER_Z } from "../../src/map/layer-order.ts";
import { CATALOG_FILES, CHEST, openRegion, param, prepare } from "../agent/fixture.ts";
import { fill, serve } from "../browser.ts";
import { card, openApp, restoreUrl } from "../open-app.ts";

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

let added: MockInstance<OlMap["addLayer"]>;
beforeEach(async () => {
  await prepare();
  serve(BROWSE_FILES);
  added = vi.spyOn(OlMap.prototype, "addLayer");
});
afterEach(async () => {
  vi.restoreAllMocks();
  restoreUrl();
  await page.viewport(1920, 1080);
});

const layers = (): ReadonlyArray<BaseLayer> =>
  (added.mock.contexts.at(-1) as OlMap | undefined)?.getLayers().getArray() ?? [];
const highlighted = () =>
  (
    layers().find(
      (layer) => layer.get("overlay") === "pins" && layer.getZIndex() === HIGHLIGHT_PIN_LAYER_Z,
    ) as VectorLayer<Cluster> | undefined
  )
    ?.getSource()
    ?.getSource()
    ?.getFeatures()
    .map((pin) => String(pin.getId())) ?? [];

const panel = () => page.getByRole("region", { name: en.items.browse.heading });
const rowNames = () =>
  panel()
    .getByRole("button", { name: /^Show where to get / })
    .elements()
    .map((row) => row.getAttribute("aria-label")?.replace("Show where to get ", ""));
const choose = async (label: string, option: string) => {
  await panel().getByRole("combobox", { name: label }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
};
const openTab = async () => {
  await page.getByRole("tab", { name: en.items.browse.heading }).click();
  await expect.element(panel()).toBeVisible();
};
const count = (n: number) => fill(en.items.browse.count_other, { formatted: n });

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
  await expect.element(panel().getByText(/^Level 12 · Found in 1$/u)).toBeVisible();
});

test("choosing a row opens the item view with its pins, and Clear brings the tab back as it was", async () => {
  await openRegion("/fixture-land");
  await openTab();
  await choose(en.items.browse.category, "Steel Sword");
  await panel()
    .getByRole("button", { name: fill(en.items.browse.choose, { name: "Fixture Sword" }) })
    .click();
  await expect.poll(() => param("item")).toBe(SWORD);
  const heading = fill(en.items.heading, { name: "Fixture Sword" });
  await expect.element(page.getByRole("heading", { name: heading })).toBeVisible();
  await expect.poll(highlighted).toEqual([CHEST]);
  await page.getByRole("button", { name: fill(en.items.closeLabel, { heading }) }).click();
  await expect.poll(() => param("item")).toBeNull();
  await expect.element(panel()).toBeVisible();
  await expect.poll(rowNames).toEqual(["Fixture Sword"]);
});

test("Show on map draws every listed item's places, and Back leaves", async () => {
  await openRegion("/fixture-land");
  await openTab();
  await choose(en.items.browse.category, "Alchemy Ingredient");
  await expect.poll(rowNames).toEqual(["Fixture Moss", "Fixture Root"]);
  const before = history.length;
  await panel().getByRole("button", { name: en.items.browse.showOnMap }).click();
  await expect.poll(() => param("items")).toBe(JSON.stringify([Number(MOSS), Number(ROOT)]));
  expect(history.length).toBe(before + 1);
  const heading = fill(en.items.set.heading_other, { formatted: 2 });
  await expect.element(page.getByRole("heading", { name: heading })).toBeVisible();
  // Both plants and the herbalist who sells them, each place once.
  await expect.poll(() => highlighted().length).toBe(3);
  // The panel lists the items, each opening its own view.
  await page
    .getByRole("button", { name: fill(en.items.browse.choose, { name: "Fixture Root" }) })
    .click();
  await expect.poll(() => param("item")).toBe(ROOT);
  expect(param("items")).toBeNull();
  history.back();
  await expect.poll(() => param("items")).not.toBeNull();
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
  const why = fill(en.items.browse.tooMany, { formatted: total, max: MAP_ITEMS_MAX });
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

test("an agent reaches every control of the tab, each named once", async () => {
  await openRegion("/fixture-land");
  await agent.act({ steps: [{ ref: en.layout.choose, action: "setValue", args: ["items"] }] });
  await expect.element(panel()).toBeVisible();
  await expect.element(panel().getByText(count(5))).toBeVisible();
  const result = await agent.act({
    steps: [
      { ref: en.items.browse.category, action: "setValue", args: ["alchemy_ingredient"] },
      { ref: en.items.browse.filter, action: "setValue", args: ["moss"] },
    ],
  });
  expect(result.ok, result.error?.message).toBe(true);
  await expect.poll(rowNames).toEqual(["Fixture Moss"]);
  const labels = agent
    .snapshot()
    .filter((entry) => entry.offPage !== true)
    .map((entry) => entry.label);
  for (const label of [
    en.items.browse.filter,
    en.items.browse.category,
    en.items.browse.quality,
    en.items.browse.expansion,
    en.items.browse.sort,
    en.items.browse.levelFrom,
    en.items.browse.levelTo,
    en.items.browse.showOnMap,
    fill(en.items.browse.choose, { name: "Fixture Moss" }),
  ]) {
    expect(labels, `${label} is missing from the snapshot`).toContain(label);
  }
  const named = labels.filter((label) => label !== undefined && label !== "");
  expect(named.filter((label, at) => named.indexOf(label) !== at)).toEqual([]);
  const shown = await agent.act({
    steps: [{ ref: en.items.browse.showOnMap, action: "press" }],
  });
  expect(shown.ok, shown.error?.message).toBe(true);
  await expect.poll(() => param("items")).toBe(JSON.stringify([Number(MOSS)]));
  const heading = fill(en.items.set.heading_one, { formatted: 1 });
  const closed = await agent.act({
    steps: [{ ref: fill(en.items.closeLabel, { heading }), action: "press" }],
  });
  expect(closed.ok, closed.error?.message).toBe(true);
  await expect.poll(() => param("items")).toBeNull();
});

test("on a phone the Items tab opens a row's view over the lowered sheet", async () => {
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
    .toBeVisible();
  await expect.poll(highlighted).toEqual([CHEST]);
});

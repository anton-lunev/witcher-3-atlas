/// <reference types="@vitest/browser-playwright" />
// The item view (docs/ui.md section 6.22): an item's sources as pins over the dimmed map, a panel
// that sums them up per region, opened from search or an item line, left by Close, Escape or Back.
import { Schema } from "effect";
import { containsCoordinate } from "ol/extent";
import OlMap from "ol/Map";
import type BaseLayer from "ol/layer/Base";
import type VectorLayer from "ol/layer/Vector";
import type Cluster from "ol/source/Cluster";
import { afterEach, beforeEach, expect, type MockInstance, onTestFinished, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { agent } from "../../src/agent.ts";
import { AtlasEntry, SearchFile, StringsFile } from "../../src/data/schema.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { DIMMED_OPACITY } from "../../src/map/highlight.ts";
import { HIGHLIGHT_PIN_LAYER_Z } from "../../src/map/layer-order.ts";
import { CATALOG_FILES, CHEST, openRegion, param, prepare } from "../agent/fixture.ts";
import { fill, quiet, serve } from "../browser.ts";
import { card, field, historyIndex, inOpenMap, openApp, restoreUrl } from "../open-app.ts";
import { resultOption } from "../search-box.tsx";

const itemChunk = vi.hoisted(() => ({ ready: undefined as Promise<void> | undefined }));
vi.mock("../../src/items/lazy-panels.ts", async (load) => {
  await itemChunk.ready;
  return load();
});

const SWORD = "9000702";
const MOSS = "9000701";
const STRINGS = "/data/strings/en.cccccccccccccccc.json";
const atlas = Schema.decodeUnknownSync(AtlasEntry)(CATALOG_FILES["/atlas.json"]);
const SEARCH = `/${atlas.search ?? ""}`;
const catalogSearch = Schema.decodeUnknownSync(SearchFile)(CATALOG_FILES[SEARCH]);
const encodedSearch = Schema.encodeSync(SearchFile)(catalogSearch);
const swordAt = catalogSearch.items.findIndex(({ nameStringId }) => nameStringId === SWORD);
// The catalogue fixture with a second region, Other Land, where a smith sells the sword too.
const ITEM_FILES: Readonly<Record<string, unknown>> = {
  ...CATALOG_FILES,
  "/atlas.json": {
    ...Schema.encodeSync(AtlasEntry)(atlas),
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
    ...(CATALOG_FILES[STRINGS] as object),
    strings: {
      ...Schema.decodeUnknownSync(StringsFile)(CATALOG_FILES[STRINGS]).strings,
      "9000990": "Other Land",
    },
  },
  [SEARCH]: {
    ...encodedSearch,
    regions: [...encodedSearch.regions, "other-land"],
    spots: [
      ...encodedSearch.spots,
      {
        _tag: "Merchant",
        region: encodedSearch.regions.length,
        sel: "other-land/Blacksmith/smith",
        pinType: "Blacksmith",
        kinds: ["Blacksmith"],
        x: 5,
        y: 5,
      },
    ],
    items: encodedSearch.items.map((item, at) =>
      at === swordAt ? { ...item, sold: [...item.sold, encodedSearch.spots.length] } : item,
    ),
  },
};

const heading = (name = "Fixture Sword") =>
  page.getByRole("heading", { name: fill(en.items.heading, { name }) });
const closeButton = (name = "Fixture Sword") =>
  page.getByRole("button", {
    name: fill(en.items.closeLabel, { heading: fill(en.items.heading, { name }) }),
  });
const otherLand = () =>
  page.getByRole("button", {
    name: fill(en.items.regionLabel, {
      region: "Other Land",
      summary: fill(en.search.soldByCount_one, { formatted: 1 }),
    }),
  });

let added: MockInstance<OlMap["addLayer"]>;
beforeEach(async () => {
  await prepare();
  serve(ITEM_FILES);
  added = vi.spyOn(OlMap.prototype, "addLayer");
});
afterEach(async () => {
  vi.restoreAllMocks();
  restoreUrl();
  await page.viewport(1920, 1080);
});

// The page's map: the one that added a layer last.
const layers = (): ReadonlyArray<BaseLayer> =>
  (added.mock.contexts.at(-1) as OlMap | undefined)?.getLayers().getArray() ?? [];
const pinLayers = () => layers().filter((layer) => layer.get("overlay") === "pins");
const highlight = () =>
  pinLayers().find((layer) => layer.getZIndex() === HIGHLIGHT_PIN_LAYER_Z) as
    | VectorLayer<Cluster>
    | undefined;
const highlighted = () =>
  highlight()
    ?.getSource()
    ?.getSource()
    ?.getFeatures()
    .map((pin) => pin.getId()) ?? [];
const dimmed = () =>
  pinLayers()
    .filter((layer) => layer !== highlight())
    .map((layer) => layer.getOpacity());

test("choosing an item in search shows its sources over the dimmed pins, and Close leaves", async () => {
  let release!: () => void;
  itemChunk.ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  onTestFinished(() => release());
  await openRegion("/fixture-land?x=0&y=0&res=1");
  const before = historyIndex();
  await field().fill("Fixture Sword");
  await resultOption("Fixture Sword").click();
  await expect.poll(() => param("item")).toBe(SWORD);
  expect(historyIndex()).toBe(before + 1);
  const loading = page.getByText(en.items.loading);
  await expect.element(loading).toBeVisible();
  expect(getComputedStyle(loading.element()).padding).toBe("8px");
  expect(loading.element().matches(".w3-frame.w3-glass")).toBe(true);
  await expect.poll(highlighted).toEqual([CHEST]);
  expect([param("x"), param("y"), param("res")]).toEqual(["0", "0", "1"]);
  release();
  await expect.element(heading()).toBeVisible();
  await expect
    .element(page.getByText(fill(en.items.here, { summary: "Found in 1 place" })))
    .toBeVisible();
  await expect.element(otherLand()).toBeVisible();
  // The chest holds the sword; it draws over the other pins, which dim, whatever the legend hides.
  await expect.poll(highlighted).toEqual([CHEST]);
  expect(dimmed().length).toBeGreaterThan(0);
  expect(dimmed().every((opacity) => opacity === DIMMED_OPACITY)).toBe(true);
  // The panel takes the left panel's place, its tabs included.
  await expect.element(page.getByRole("tab", { name: en.filters.heading })).not.toBeInTheDocument();
  // Opening fitted the source into the open map.
  await expect.poll(() => inOpenMap(30, 30)).toBe(true);
  await closeButton().click();
  await expect.poll(() => param("item")).toBeNull();
  // Closing replaces the entry, as clearing a selection does.
  expect(historyIndex()).toBe(before + 1);
  await expect.element(heading()).not.toBeInTheDocument();
  await expect.poll(highlight).toBeUndefined();
  expect(dimmed().every((opacity) => opacity === 1)).toBe(true);
  await expect.element(page.getByRole("tab", { name: en.filters.heading })).toBeVisible();
});

test("Back undoes opening an item, Forward brings it back, and Escape closes it", async () => {
  await openRegion("/fixture-land?x=0&y=0&res=1");
  await field().fill("Fixture Sword");
  await resultOption("Fixture Sword").click();
  await expect.element(heading()).toBeVisible();
  history.back();
  await expect.poll(() => param("item")).toBeNull();
  await expect.element(heading()).not.toBeInTheDocument();
  history.forward();
  await expect.element(heading()).toBeVisible();
  await expect.poll(highlighted).toEqual([CHEST]);
  await page.getByRole("application").click({ position: { x: 5, y: 5 } });
  await quiet();
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => param("item")).toBeNull();
});

test("choosing another item after Back drops the old choice and adds one Back step", async () => {
  await openRegion("/fixture-land?x=0&y=0&res=1");
  await field().fill("Fixture Sword");
  await resultOption("Fixture Sword").click();
  await expect.element(heading()).toBeVisible();
  history.back();
  await expect.element(heading()).not.toBeInTheDocument();
  expect(window.navigation.canGoForward).toBe(true);

  const before = historyIndex();
  await field().fill("Fixture Moss");
  await resultOption("Fixture Moss").click();
  await expect.element(heading("Fixture Moss")).toBeVisible();
  expect(historyIndex()).toBe(before + 1);
  expect(window.navigation.canGoForward).toBe(false);
  history.back();
  await expect.poll(() => param("item")).toBeNull();
  history.forward();
  await expect.poll(() => param("item")).toBe(MOSS);
  await expect.element(heading("Fixture Moss")).toBeVisible();
});

// A smith far from the chest that sells the sword and the moss too, so a fit has to move the map.
const FAR = "fixture-land/Blacksmith/far";
const mossAt = catalogSearch.items.findIndex(({ nameStringId }) => nameStringId === MOSS);
const farSearch = ITEM_FILES[SEARCH] as typeof encodedSearch;
const FAR_FILES: Readonly<Record<string, unknown>> = {
  ...ITEM_FILES,
  [SEARCH]: {
    ...farSearch,
    spots: [
      ...farSearch.spots,
      {
        _tag: "Merchant",
        region: 0,
        sel: FAR,
        pinType: "Blacksmith",
        kinds: ["Blacksmith"],
        x: -230,
        y: -230,
      },
    ],
    items: farSearch.items.map((item, at) =>
      at === swordAt || at === mossAt
        ? { ...item, sold: [...item.sold, farSearch.spots.length] }
        : item,
    ),
  },
};
const HERBS_URL = Object.keys(CATALOG_FILES).find((url) => url.includes("/herbs."))!;

test("an item line's popover opens the item's sources, keeps the card, and fits them all", async () => {
  serve(FAR_FILES);
  await openRegion(`/fixture-land?x=30&y=30&res=0.25&sel=${CHEST}`);
  const line = card().getByRole("button", {
    name: fill(en.catalog.itemIn, { name: "Fixture Sword", section: en.catalog.always }),
  });
  const map = added.mock.contexts.at(-1) as OlMap;
  // In view, whether or not the open card lies over it: the card stays, so the fit counts the view.
  const shows = (x: number, y: number) =>
    containsCoordinate(map.getView().calculateExtent(), [x, y]);
  expect(shows(-230, -230)).toBe(false);
  await line.click();
  const where = page.getByRole("button", {
    name: fill(en.items.openLabel, { name: "Fixture Sword" }),
  });
  await where.click();
  await expect.poll(() => param("item")).toBe(SWORD);
  expect(param("sel")).toBe(CHEST);
  await expect.element(heading()).toBeVisible();
  await expect.element(where).not.toBeInTheDocument();
  await expect.element(card()).toBeVisible();
  // The fit runs after layout and shows every source, the far smith and the chest.
  await expect.poll(highlighted).toEqual(expect.arrayContaining([CHEST, FAR]));
  await expect.poll(() => shows(-230, -230)).toBe(true);
  expect(shows(30, 30)).toBe(true);
  // Choosing the same item again, after the map moved away, fits again.
  map.getView().setCenter([200, 200]);
  await expect.poll(() => shows(-230, -230)).toBe(false);
  await line.click();
  await where.click();
  await expect.poll(() => shows(-230, -230)).toBe(true);
});

test("when the herbs file fails, the other sources are still drawn and fitted", async () => {
  serve(FAR_FILES, { [HERBS_URL]: 500 });
  await openApp(`/fixture-land?item=${MOSS}`);
  await expect.element(heading("Fixture Moss")).toBeVisible();
  // The herbalist and the far smith; no plant, as the plants' file failed.
  await expect.poll(highlighted).toEqual(["fixture-land/Herbalist/fixture_herbalist", FAR]);
  await expect.poll(() => inOpenMap(-230, -230)).toBe(true);
});

test("another region's button opens that region with the item", async () => {
  await openApp(`/fixture-land?item=${SWORD}`);
  await otherLand().click();
  await expect.poll(() => location.pathname).toBe("/other-land");
  expect(param("item")).toBe(SWORD);
});

test("a link without a camera fits the sources", async () => {
  await openApp(`/fixture-land?item=${SWORD}`);
  await expect.poll(highlighted).toEqual([CHEST]);
  await expect.poll(() => param("x")).not.toBeNull();
  await expect.poll(() => inOpenMap(30, 30)).toBe(true);
});

test("an item no file knows says so and dims nothing", async () => {
  await openApp("/fixture-land?x=0&y=0&res=1&item=1");
  await expect.element(page.getByText(en.items.unknown)).toBeVisible();
  await expect.element(heading(en.items.unnamed)).toBeVisible();
  expect(highlight()).toBeUndefined();
});

test("on a phone the panel sits under the top row and leaves the map open", async () => {
  await page.viewport(414, 896);
  await openApp(`/fixture-land?item=${SWORD}`);
  await expect.element(heading()).toBeVisible();
  const panel = heading().element().closest("section");
  const box = panel?.getBoundingClientRect();
  expect(box?.top).toBeLessThan(896 / 2);
  expect(panel?.closest("[data-map-cover]")?.getAttribute("data-map-cover")).toBe("top");
  await expect.poll(highlighted).toEqual([CHEST]);
  await expect.poll(() => inOpenMap(30, 30)).toBe(true);
  await closeButton().click();
  await expect.poll(() => param("item")).toBeNull();
});

test("an agent opens an item from a card, fits its sources, and every control has a name of its own", async () => {
  // The sword crafted from the map, as if the map were its diagram.
  serve({
    ...ITEM_FILES,
    [SEARCH]: {
      ...farSearch,
      items: farSearch.items.map((item, at) => (at === swordAt ? { ...item, crafted: [1] } : item)),
    },
  });
  await openRegion(`/fixture-land?x=0&y=0&res=1&sel=${CHEST}`);
  const act = async (ref: string, action: string, args?: Array<unknown>) => {
    const result = await agent.act({
      steps: [{ ref, action, ...(args === undefined ? {} : { args }) }],
    });
    expect(result.ok, result.error?.message).toBe(true);
  };
  await act(
    fill(en.catalog.itemIn, { name: "Fixture Sword", section: en.catalog.always }),
    "press",
  );
  await act(fill(en.items.openLabel, { name: "Fixture Sword" }), "press");
  await expect.poll(() => param("item")).toBe(SWORD);
  const labels = agent
    .snapshot()
    .filter((entry) => entry.offPage !== true)
    .map((entry) => entry.label ?? "");
  const own = [
    en.items.fit,
    fill(en.items.closeLabel, { heading: fill(en.items.heading, { name: "Fixture Sword" }) }),
    fill(en.items.regionLabel, {
      region: "Other Land",
      summary: fill(en.search.soldByCount_one, { formatted: 1 }),
    }),
    fill(en.items.craftedFromItem, { name: "Fixture Map" }),
  ];
  // The legend is hidden while the view takes its place, and out of the agent's reach too.
  expect(labels).not.toContain(en.filters.heading);
  for (const label of own) expect(labels).toContain(label);
  expect(labels.filter((label) => own.includes(label))).toHaveLength(own.length);
  await act(en.feature.close, "press");
  await expect.poll(() => param("sel")).toBeNull();
  await act(en.items.fit, "press");
  await expect.poll(() => inOpenMap(30, 30)).toBe(true);
  await act(own[3]!, "press");
  await expect.poll(() => param("item")).toBe("9000703");
  await expect.element(heading("Fixture Map")).toBeVisible();
  await act(
    fill(en.items.closeLabel, { heading: fill(en.items.heading, { name: "Fixture Map" }) }),
    "press",
  );
  await expect.poll(() => param("item")).toBeNull();
  expect(agent.snapshot().map((entry) => entry.label)).toContain(en.layout.choose);
});

test("Q while an item view hides the tabs clears the view and opens the Quest journal tab", async () => {
  await openApp(`/fixture-land?x=0&y=0&res=1&item=${SWORD}`);
  await expect.element(closeButton()).toBeVisible();
  await userEvent.keyboard("q");
  await expect.poll(() => param("item")).toBeNull();
  const tab = page.getByRole("tab", { name: en.quests.heading });
  await expect.element(tab).toHaveAttribute("aria-selected", "true");
  await expect.element(tab).toHaveAttribute("aria-expanded", "true");
  await expect.element(page.getByRole("region", { name: en.quests.heading })).toBeVisible();
});

test("Clear moves focus to the selected tab in the panel's place", async () => {
  await openApp(`/fixture-land?x=0&y=0&res=1&item=${SWORD}`);
  await closeButton().click();
  await expect.poll(() => param("item")).toBeNull();
  await expect.element(page.getByRole("tab", { name: en.filters.heading })).toHaveFocus();
});

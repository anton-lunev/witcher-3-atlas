/// <reference types="@vitest/browser-playwright" />
// The item view (docs/ui.md section 6.21): an item's sources as pins over the dimmed map, a panel
// that sums them up per region, opened from search or an item line, left by Close, Escape or Back.
import { Schema } from "effect";
import OlMap from "ol/Map";
import type BaseLayer from "ol/layer/Base";
import type VectorLayer from "ol/layer/Vector";
import type Cluster from "ol/source/Cluster";
import { afterEach, beforeEach, expect, type MockInstance, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { agent } from "../../src/agent.ts";
import { AtlasEntry, SearchFile, StringsFile } from "../../src/data/schema.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { DIMMED_OPACITY } from "../../src/map/highlight.ts";
import { HIGHLIGHT_PIN_LAYER_Z } from "../../src/map/layer-order.ts";
import { CATALOG_FILES, CHEST, openRegion, param, prepare } from "../agent/fixture.ts";
import { fill, quiet, serve } from "../browser.ts";
import { card, field, inOpenMap, openApp, restoreUrl } from "../open-app.ts";
import { resultOption } from "../search-box.tsx";

const SWORD = "9000702";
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
  await openRegion("/fixture-land?x=0&y=0&res=1");
  const before = history.length;
  await field().fill("Fixture Sword");
  await resultOption("Fixture Sword").click();
  await expect.poll(() => param("item")).toBe(SWORD);
  expect(history.length).toBe(before + 1);
  await expect.element(heading()).toBeVisible();
  await expect
    .element(page.getByText(fill(en.items.here, { summary: "Found in 1 place" })))
    .toBeVisible();
  await expect.element(otherLand()).toBeVisible();
  // The chest holds the sword; it draws over the other pins, which dim, whatever the legend hides.
  await expect.poll(highlighted).toEqual([CHEST]);
  expect(dimmed().length).toBeGreaterThan(0);
  expect(dimmed().every((opacity) => opacity === DIMMED_OPACITY)).toBe(true);
  // The panel takes the legend's place.
  await expect
    .element(page.getByRole("button", { name: en.filters.heading }))
    .not.toBeInTheDocument();
  // Opening fitted the source into the open map.
  await expect.poll(() => inOpenMap(30, 30)).toBe(true);
  await closeButton().click();
  await expect.poll(() => param("item")).toBeNull();
  // Closing replaces the entry, as clearing a selection does.
  expect(history.length).toBe(before + 1);
  await expect.element(heading()).not.toBeInTheDocument();
  await expect.poll(highlight).toBeUndefined();
  expect(dimmed().every((opacity) => opacity === 1)).toBe(true);
  await expect.element(page.getByRole("button", { name: en.filters.heading })).toBeVisible();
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

test("an item line's popover opens the item's sources and keeps the card", async () => {
  await openRegion(`/fixture-land?x=30&y=30&res=0.5&sel=${CHEST}`);
  const line = card().getByRole("button", {
    name: fill(en.catalog.itemIn, { name: "Fixture Sword", section: en.catalog.always }),
  });
  await line.click();
  const camera = param("x");
  const where = page.getByRole("button", {
    name: fill(en.items.openLabel, { name: "Fixture Sword" }),
  });
  await where.click();
  await expect.poll(() => param("item")).toBe(SWORD);
  expect(param("sel")).toBe(CHEST);
  await expect.element(heading()).toBeVisible();
  await expect.element(where).not.toBeInTheDocument();
  await expect.element(card()).toBeVisible();
  // Opening from a card keeps the camera the card left.
  expect(param("x")).toBe(camera);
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
  ];
  for (const label of own) expect(labels).toContain(label);
  expect(labels.filter((label) => own.includes(label))).toHaveLength(own.length);
  await act(en.feature.close, "press");
  await expect.poll(() => param("sel")).toBeNull();
  await act(en.items.fit, "press");
  await expect.poll(() => inOpenMap(30, 30)).toBe(true);
  await act(own[1]!, "press");
  await expect.poll(() => param("item")).toBeNull();
});

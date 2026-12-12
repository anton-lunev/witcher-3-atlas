/// <reference types="@vitest/browser-playwright" />
// The Items tab's items with no place (docs/ui.md section 6.25, Source) and their item view
// (section 6.22, An item with no place): the catalogue loads with the tab, a row says it has no
// place, and its view leads to a diagram's pins or a quest.
import { Schema } from "effect";
import OlMap from "ol/Map";
import type BaseLayer from "ol/layer/Base";
import type VectorLayer from "ol/layer/Vector";
import type Cluster from "ol/source/Cluster";
import { afterEach, beforeEach, expect, type MockInstance, test, vi } from "vitest";
import { page } from "vitest/browser";
import { agent } from "../../src/agent.ts";
import { AtlasEntry, SearchFile } from "../../src/data/schema.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { HIGHLIGHT_PIN_LAYER_Z } from "../../src/map/layer-order.ts";
import { CATALOG_FILES, LOOT_REQUEST, openRegion, param, prepare } from "../agent/fixture.ts";
import { fill, serve, urlOf } from "../browser.ts";
import { openApp, restoreUrl } from "../open-app.ts";
import { Q1 } from "../quests/data.ts";

const CATALOG = "data/items/catalog.eeeeeeeeeeeeeeee.json";
const ITEM_STRINGS = "data/strings/items-en.ffffffffffffffff.json";
const CROSSBOW = "9000744";
const DIAGRAM = "9000745";
const BLADE = "9000746";
const ERRAND_BLADE = "9000747";
const ESSENCE = "9000750";
const RATION = "9000752";
const WEREWOLF = "9000751";
const atlas = Schema.encodeSync(AtlasEntry)(
  Schema.decodeUnknownSync(AtlasEntry)(CATALOG_FILES["/atlas.json"]),
);
const SEARCH = `/${atlas.search ?? ""}`;
const search = Schema.encodeSync(SearchFile)(
  Schema.decodeUnknownSync(SearchFile)(CATALOG_FILES[SEARCH]),
);
const coin = search.items.find((item) => item.nameStringId === "9000704");
const STRINGS = "/data/strings/en.cccccccccccccccc.json";
const strings = CATALOG_FILES[STRINGS] as { readonly strings: object };
// The essence's only places are the containers a nest pin owns, which may hold it.
const nest = search.spots.findIndex((spot) => spot._tag === "Pin" || spot._tag === "Container");
const loot = CATALOG_FILES[LOOT_REQUEST] as {
  readonly items: ReadonlyArray<object>;
  readonly tables: ReadonlyArray<object>;
};
const stated = (item: string, value: number) => ({
  item,
  quantity: { min: 1, max: 1 },
  odds: { _tag: "Stated", value },
});
const lootTable = (id: string, giver: object, entries: ReadonlyArray<object>) => ({
  id,
  entries,
  rolls: { min: 1, max: 1 },
  source: 0,
  giver,
});
const lootItem = (id: string, nameStringId: string) => ({
  id,
  nameStringId,
  category: "misc",
  quest: false,
});
// The crossbow's diagram is sold where the coin is, so its name is in the strings file; the
// crossbow itself has no search row.
const FILES: Readonly<Record<string, unknown>> = {
  ...CATALOG_FILES,
  [STRINGS]: {
    ...strings,
    strings: {
      ...strings.strings,
      [DIAGRAM]: "Diagram: Fixture Crossbow",
      [ESSENCE]: "Fixture Essence",
      [WEREWOLF]: "Werewolf",
    },
  },
  // A werewolf drops the essence 35 times in 113, a guardian at weights that are not whole; a
  // nest's pool holds it. A quest's loot and a shop no merchant stands for give the ration.
  [LOOT_REQUEST]: {
    ...loot,
    items: [
      ...loot.items,
      lootItem("fixture_essence", ESSENCE),
      lootItem("fixture_ration", RATION),
      lootItem("fixture_bolt", "9000707"),
    ],
    tables: [
      ...loot.tables,
      lootTable(
        "_monster__Werewolf",
        { _tag: "Creature", name: "Werewolf", nameStringId: WEREWOLF },
        [stated("fixture_essence", 35), stated("fixture_coin", 78)],
      ),
      lootTable("_monster__Panther_guardian", { _tag: "Creature", name: "Panther guardian" }, [
        stated("fixture_essence", 2.5),
        stated("fixture_coin", 7.5),
      ]),
      lootTable("Fixture Nest", { _tag: "Container" }, [
        stated("fixture_essence", 1),
        stated("fixture_bolt", 1),
      ]),
      lootTable("q001_ration", { _tag: "Quest", quest: Q1 }, [stated("fixture_ration", 1)]),
      lootTable("_store__wanderer", { _tag: "Shop" }, [stated("fixture_ration", 1)]),
    ],
  },
  "/atlas.json": {
    ...atlas,
    itemCatalog: CATALOG,
    locales: atlas.locales.map((locale) => ({ ...locale, itemStrings: ITEM_STRINGS })),
  },
  [SEARCH]: {
    ...search,
    items: [
      ...search.items.map((item) =>
        item.nameStringId === "9000702" ? { ...item, category: "steelsword", level: 12 } : item,
      ),
      { ...coin, nameStringId: DIAGRAM, category: "crafting_schematic" },
      {
        nameStringId: ESSENCE,
        category: "crafting_ingredient",
        sold: [],
        found: [],
        picked: [],
        mayHold: [nest],
      },
    ],
  },
  [`/${CATALOG}`]: {
    items: [
      { id: "fixture_sword", nameStringId: "9000702", category: "steelsword", onMap: true },
      {
        id: "fixture_crossbow",
        nameStringId: CROSSBOW,
        category: "crossbow",
        quality: 3,
        level: 8,
        setTag: "GryphonSet",
        craftedBy: ["fixture_crossbow_schematic"],
      },
      {
        id: "fixture_crossbow_schematic",
        nameStringId: DIAGRAM,
        category: "crafting_schematic",
        onMap: true,
      },
      {
        id: "fixture_blade",
        nameStringId: BLADE,
        category: "steelsword",
        quality: 4,
        setTag: "WolfSet",
        expansion: "blood-and-wine",
      },
      {
        id: "fixture_errand_blade",
        nameStringId: ERRAND_BLADE,
        category: "steelsword",
        quality: 4,
        level: 5,
        rewardOf: [Q1],
      },
      { id: "fixture_bolt", nameStringId: "9000707", category: "bolt", onMap: true },
      {
        id: "fixture_essence",
        nameStringId: ESSENCE,
        category: "crafting_ingredient",
        onMap: true,
      },
      { id: "fixture_ration", nameStringId: RATION, category: "edibles", onMap: true },
      // A quest's item stays with the journal.
      { id: "fixture_note", nameStringId: "9000748", category: "steelsword", quest: true },
    ],
    quests: [{ id: Q1, titleStringId: "9000400" }],
  },
  [`/${ITEM_STRINGS}`]: {
    locale: "en",
    strings: {
      [CROSSBOW]: "Fixture Crossbow",
      [BLADE]: "Fixture Blade",
      [ERRAND_BLADE]: "Fixture Errand Blade",
      "9000707": "Fixture Bolt",
      "9000748": "Fixture Note",
      [RATION]: "Fixture Ration",
    },
  },
};

let added: MockInstance<OlMap["addLayer"]>;
beforeEach(async () => {
  await prepare();
  serve(FILES);
  added = vi.spyOn(OlMap.prototype, "addLayer");
});
afterEach(async () => {
  vi.restoreAllMocks();
  restoreUrl();
  await page.viewport(1920, 1080);
});

const highlighted = () =>
  (
    ((added.mock.contexts.at(-1) as OlMap | undefined)?.getLayers().getArray() ?? []).find(
      (layer: BaseLayer) =>
        layer.get("overlay") === "pins" && layer.getZIndex() === HIGHLIGHT_PIN_LAYER_Z,
    ) as VectorLayer<Cluster> | undefined
  )
    ?.getSource()
    ?.getSource()
    ?.getFeatures()
    .map((pin) => String(pin.getId())) ?? [];
const panel = () => page.getByRole("region", { name: en.items.browse.heading });
const rowNames = () =>
  panel()
    .getByRole("button", { name: /^(Show where|How) to get / })
    .elements()
    .map((row) => row.getAttribute("aria-label")?.replace(/^(Show where|How) to get /u, ""));
const choose = async (label: string, option: string) => {
  await panel().getByRole("combobox", { name: label }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
};
const openTab = async () => {
  await page.getByRole("tab", { name: en.items.browse.heading }).click();
  await expect.element(panel()).toBeVisible();
};
const catalogRow = (name: string) =>
  panel().getByRole("button", { name: fill(en.items.browse.chooseCatalog, { name }) });
const viewHeading = (name: string) =>
  page.getByRole("heading", { name: fill(en.items.heading, { name }) });

test("the tab adds the items with no place, marked so, and Source and the filters narrow them", async () => {
  await openRegion("/fixture-land");
  await openTab();
  // The map's five items, then the catalogue's four: levels first, then by name.
  await expect
    .poll(rowNames)
    .toEqual([
      "Fixture Errand Blade",
      "Fixture Crossbow",
      "Fixture Sword",
      "Diagram: Fixture Crossbow",
      "Fixture Blade",
      "Fixture Bolt",
      "Fixture Coin",
      "Fixture Essence",
      "Fixture Map",
      "Fixture Moss",
      "Fixture Ration",
      "Fixture Root",
    ]);
  // Each says first that it has no place, then how to get it instead.
  await expect
    .element(catalogRow("Fixture Crossbow").getByText("Level 8 · No place on the map · 1 recipe"))
    .toBeVisible();
  await expect
    .element(
      catalogRow("Fixture Errand Blade").getByText(
        "Level 5 · No place on the map · Reward in 1 quest",
      ),
    )
    .toBeVisible();
  await expect.element(catalogRow("Fixture Blade").getByText("No known source")).toBeVisible();
  await expect
    .element(catalogRow("Fixture Bolt").getByText("No place on the map · Random container loot"))
    .toBeVisible();
  await expect
    .element(
      catalogRow("Fixture Ration").getByText(
        "No place on the map · Quest loot · Sold by merchants",
      ),
    )
    .toBeVisible();
  await choose(en.items.browse.source, en.items.browse.sourceNone);
  await expect
    .poll(rowNames)
    .toEqual([
      "Fixture Errand Blade",
      "Fixture Crossbow",
      "Fixture Blade",
      "Fixture Bolt",
      "Fixture Ration",
    ]);
  // Show on map draws places, so with no map item it is not offered.
  await expect
    .element(panel().getByRole("button", { name: en.items.browse.showOnMap }))
    .not.toBeInTheDocument();
  await choose(en.items.browse.category, "Steel sword");
  await expect.poll(rowNames).toEqual(["Fixture Errand Blade", "Fixture Blade"]);
  await choose(en.items.browse.quality, en.items.browse.school.WolfSet);
  await expect.poll(rowNames).toEqual(["Fixture Blade"]);
  await choose(en.items.browse.quality, en.items.browse.anyQuality);
  await choose(en.items.browse.expansion, en.filters.expansion.base);
  await expect.poll(rowNames).toEqual(["Fixture Errand Blade"]);
  await choose(en.items.browse.expansion, en.items.browse.allExpansions);
  await choose(en.items.browse.category, en.items.browse.allCategories);
  await panel().getByRole("textbox", { name: en.items.browse.levelFrom }).fill("6");
  await expect.poll(rowNames).toEqual(["Fixture Crossbow"]);
  await panel().getByRole("textbox", { name: en.items.browse.levelFrom }).fill("");
  await panel().getByRole("searchbox", { name: en.items.browse.filter }).fill("bol");
  await expect.poll(rowNames).toEqual(["Fixture Bolt"]);
  await panel().getByRole("searchbox", { name: en.items.browse.filter }).fill("");
  await choose(en.items.browse.source, en.items.browse.sourceMap);
  await expect
    .poll(rowNames)
    .toEqual([
      "Fixture Sword",
      "Diagram: Fixture Crossbow",
      "Fixture Coin",
      "Fixture Essence",
      "Fixture Map",
      "Fixture Moss",
      "Fixture Root",
    ]);
  await choose(en.items.browse.source, en.items.browse.sourceAll);
});

test("the Source field lines up with the filter field to the half pixel", async () => {
  await openRegion("/fixture-land");
  await openTab();
  const box = (element: Element) => element.getBoundingClientRect();
  const filter = panel().getByRole("searchbox", { name: en.items.browse.filter }).element();
  const source = panel().getByRole("combobox", { name: en.items.browse.source }).element();
  const field = filter.parentElement;
  expect(field).not.toBeNull();
  const [outer, select] = [box(field!), box(source)];
  expect(Math.abs(outer.left - select.left)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(outer.right - select.right)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(outer.height - select.height)).toBeLessThanOrEqual(0.5);
});

test("a crafted item with no place lists its diagram, and the diagram's view draws its pins", async () => {
  await openRegion("/fixture-land");
  await openTab();
  const crossbow = catalogRow("Fixture Crossbow");
  await expect.element(crossbow).toBeVisible();
  const button = crossbow.element();
  expect(getComputedStyle(button).contentVisibility).toBe("auto");
  await crossbow.click();
  await expect.poll(() => param("item")).toBe(CROSSBOW);
  await expect.element(viewHeading("Fixture Crossbow")).toBeVisible();
  await expect.poll(() => button.getAttribute("aria-current")).toBe("true");
  await expect.element(page.getByRole("status").getByText(en.items.noPlace)).toBeVisible();
  // No pins and no fit for the crossbow itself.
  expect(highlighted()).toEqual([]);
  await expect.element(page.getByRole("button", { name: en.items.fit })).not.toBeInTheDocument();
  await page
    .getByRole("button", {
      name: fill(en.items.craftedFromItem, { name: "Diagram: Fixture Crossbow" }),
    })
    .click();
  await expect.poll(() => param("item")).toBe(DIAGRAM);
  await expect.element(viewHeading("Diagram: Fixture Crossbow")).toBeVisible();
  await expect.poll(() => highlighted().length).toBeGreaterThan(0);
  await expect.element(page.getByRole("button", { name: en.items.fit })).toBeVisible();
});

test("a quest reward links its quest, and an item with no source says so", async () => {
  await openRegion("/fixture-land");
  await openTab();
  await catalogRow("Fixture Blade").click();
  await expect.element(viewHeading("Fixture Blade")).toBeVisible();
  await expect.element(page.getByText(en.items.noSource)).toBeVisible();
  history.back();
  await catalogRow("Fixture Errand Blade").click();
  await expect.element(viewHeading("Fixture Errand Blade")).toBeVisible();
  await expect.element(page.getByText(en.items.rewards, { exact: true })).toBeVisible();
  await page
    .getByRole("button", { name: fill(en.catalog.questLink, { name: "The Fixture Errand" }) })
    .click();
  await expect.poll(() => param("quest")).toBe(Q1);
});

test("the catalogue loads with the tab, never before, and says while it loads", async () => {
  const spy = serve(FILES);
  const base = spy.getMockImplementation();
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  spy.mockImplementation(async (input, init) => {
    if (urlOf(input) === `/${CATALOG}`) await held;
    return base!(input, init);
  });
  await openRegion("/fixture-land");
  const asked = () => spy.mock.calls.filter(([input]) => urlOf(input) === `/${CATALOG}`).length;
  expect(asked()).toBe(0);
  await openTab();
  await expect.element(panel().getByText(en.items.browse.catalogLoading)).toBeVisible();
  // The map's items list meanwhile.
  await expect.poll(() => rowNames().length).toBe(7);
  expect(asked()).toBe(1);
  release();
  await expect.element(panel().getByText(en.items.browse.catalogLoading)).not.toBeInTheDocument();
  await expect.poll(() => rowNames().length).toBe(12);
});

test("a catalogue that fails leaves the map's items and says so", async () => {
  serve(FILES, { [`/${CATALOG}`]: 500 });
  await openRegion("/fixture-land");
  await openTab();
  await expect.element(panel().getByText(en.items.browse.catalogFailed)).toBeVisible();
  expect(rowNames()).toHaveLength(7);
});

test("the view of an item with no search row says when the catalogue fails", async () => {
  serve(FILES, { [`/${CATALOG}`]: 500 });
  await openApp(`/fixture-land?item=${BLADE}`);
  await expect.element(viewHeading(en.items.unnamed)).toBeVisible();
  await expect.element(page.getByRole("status").getByText(en.items.catalogFailed)).toBeVisible();
});

test("an agent reaches Source, a catalogue row, its diagram and its quest, each named once", async () => {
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
  await expect.poll(labels).toContain(en.items.browse.source);
  await act(en.items.browse.source, "setValue", ["none"]);
  await expect.poll(() => rowNames().length).toBe(5);
  const crossbow = fill(en.items.browse.chooseCatalog, { name: "Fixture Crossbow" });
  const errand = fill(en.items.browse.chooseCatalog, { name: "Fixture Errand Blade" });
  expect(labels()).toEqual(expect.arrayContaining([crossbow, errand]));
  unique();
  await act(crossbow, "press");
  const diagram = fill(en.items.craftedFromItem, { name: "Diagram: Fixture Crossbow" });
  await expect.poll(labels).toContain(diagram);
  unique();
  await act(diagram, "press");
  await expect.poll(() => param("item")).toBe(DIAGRAM);
  history.back();
  await expect.poll(() => param("item")).toBe(CROSSBOW);
  history.back();
  await expect.poll(() => param("item")).toBeNull();
  await expect.poll(labels).toContain(errand);
  await act(errand, "press");
  const quest = fill(en.catalog.questLink, { name: "The Fixture Errand" });
  await expect.poll(labels).toContain(quest);
  unique();
  await act(quest, "press");
  await expect.poll(() => param("quest")).toBe(Q1);
});

test("an essence lists the creatures that drop it and lights up the nests that may hold it", async () => {
  await openRegion("/fixture-land");
  await openTab();
  await panel().getByRole("searchbox", { name: en.items.browse.filter }).fill("essence");
  await expect.poll(rowNames).toEqual(["Fixture Essence"]);
  await expect
    .element(panel().getByText(fill(en.items.browse.kind.may_one, { formatted: "1" })))
    .toBeVisible();
  await panel().getByRole("button", { name: "Show where to get Fixture Essence" }).click();
  await expect.element(viewHeading("Fixture Essence")).toBeVisible();
  await expect.element(page.getByText(en.items.droppedBy, { exact: true })).toBeVisible();
  await expect.element(page.getByText("Werewolf · chance 35 · 1 drop per kill")).toBeVisible();
  // The game's own value, even where it is not a whole number.
  await expect
    .element(page.getByText("Panther guardian · chance 2.5 · 1 drop per kill"))
    .toBeVisible();
  await expect
    .element(page.getByText(fill(en.items.mayHoldCount_one, { formatted: "1" }), { exact: false }))
    .toBeVisible();
  // The nest says it may hold the essence, so no line repeats it.
  await expect.element(page.getByText(en.items.containerLoot)).not.toBeInTheDocument();
  await expect.poll(() => highlighted().length).toBe(1);
});

test("an item in a quest's loot links the quest, and a shop no merchant stands for is named", async () => {
  await openRegion("/fixture-land");
  await openTab();
  await catalogRow("Fixture Ration").click();
  await expect.element(viewHeading("Fixture Ration")).toBeVisible();
  await expect.element(page.getByRole("status").getByText(en.items.noPlace)).toBeVisible();
  await expect.element(page.getByText(en.items.soldUnplaced)).toBeVisible();
  expect(highlighted()).toEqual([]);
  // Named for the loot, so it differs from a reward's link to the same quest; an agent reaches it.
  const link = fill(en.catalog.questLinkOf, {
    label: fill(en.catalog.questLink, { name: "The Fixture Errand" }),
    owner: en.items.questLoot,
  });
  const named = agent.snapshot().filter((entry) => entry.offPage !== true && entry.label === link);
  expect(named).toHaveLength(1);
  const result = await agent.act({ steps: [{ ref: link, action: "press" }] });
  expect(result.ok, result.error?.message).toBe(true);
  await expect.poll(() => param("quest")).toBe(Q1);
});

test("the atlas search finds an item only a nest may hold", async () => {
  await openRegion("/fixture-land");
  const result = await agent.act({
    steps: [{ ref: en.search.label, action: "setValue", args: ["Fixture Essence"] }],
  });
  expect(result.ok, result.error?.message).toBe(true);
  await expect.poll(() => param("item")).toBe(ESSENCE);
  await expect.element(page.getByText("Werewolf · chance 35 · 1 drop per kill")).toBeVisible();
});

/// <reference types="@vitest/browser-playwright" />
import { Schema } from "effect";
import { FeatureId } from "../../src/data/schema.ts";
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import "../../src/index.css";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { coveredPadding, openPlace } from "../../src/interiors/go-inside.ts";
import { readCamera } from "../../src/map/camera.ts";
import { LEGEND_SCALE, TWIPS_PER_PIXEL } from "../../src/map/pin-symbols.ts";
import {
  allLoaded,
  answerArtImages,
  clickTold,
  artImages,
  artIndexFiles,
  fill,
  layerOf,
  manifestOf,
  near,
  settled,
  recordImages,
  serve,
  urlOf,
} from "../browser.ts";
import { CATALOG_FILES, FULL_REQUEST } from "../agent/fixture.ts";
import { featureJson as pin } from "../builders.ts";
import {
  card,
  categoryFilter,
  counted,
  openView,
  viewButton,
  clickMapUntil,
  field as searchField,
  HIDDEN,
  historyIndex,
  inOpenMap,
  map,
  openApp,
  pinFilter,
  restoreUrl,
  row,
  saveUrl,
  sel,
  SHOWN,
  showing,
} from "../open-app.ts";
import { resultOption } from "../search-box.tsx";
import { allowPageScroll, ATLAS, drawnNames, watchRegionMap } from "./atlas.ts";

// At 2 m per pixel a cluster spans 80 m. No two of these pins are within 80 m of each other on both axes, so none cluster.
const FEATURES = [
  pin("fixture_crossing", "RoadSign", 100, 50, { nameStringId: "9000001" }),
  pin("fixture_mill", "RoadSign", -100, 150),
  pin("old_quay", "Harbor", 200, 150),
  pin("Whetstone", "Whetstone", 150, -100, { expansion: "hearts-of-stone" }),
  pin("rift_1", "Rift", 0, -200),
  pin("fixture_cave_mouth", "Entrance", -108, -100),
];
const CROSSING = "fixture-land/RoadSign/fixture_crossing";
const MILL = "fixture-land/RoadSign/fixture_mill";
const FILES: Readonly<Record<string, unknown>> = {
  "/atlas.json": ATLAS,
  "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json": manifestOf("fixture-land", [
    layerOf("regional"),
    layerOf("outdoor"),
  ]),
  "/data/regions/fixture-land/features.0000000000000000.json": {
    region: "fixture-land",
    features: FEATURES,
  },
  "/data/legend.eeeeeeeeeeeeeeee.json": {
    pinTypes: [
      { pinType: "Entrance", nameStringId: "9000200" },
      { pinType: "Harbor" },
      { pinType: "Rift" },
      { pinType: "RoadSign", nameStringId: "9000201" },
      { pinType: "Whetstone" },
    ],
    categories: [
      { id: "general", nameStringId: "9000210" },
      { id: "exploration", nameStringId: "9000211" },
      { id: "buffs", nameStringId: "9000212" },
      { id: "other" },
      { id: "hidden" },
    ],
  },
  "/data/strings/en.cccccccccccccccc.json": {
    locale: "en",
    strings: {
      "9000000": "Fixture Land",
      "9000001": "Fixture Crossing",
      "9000200": "Entrance",
      "9000201": "Signpost",
      "9000210": "Common places",
      "9000211": "Exploration",
      "9000212": "Workshops",
    },
  },
};

const LEGEND_TYPES = [
  ["RoadSign", "Signpost"],
  ["NoticeBoard", "Notice board"],
  ["Harbor", "Harbor"],
  ["PlayerStash", "Stash"],
  ["TreasureHuntMappin", "Scavenger Hunt"],
  ["Entrance", "Entrance"],
  ["BossAndTreasure", "Guarded Treasure"],
  ["Contraband", "Smugglers’ Cache"],
  ["BanditCampfire", "Bandit Camp"],
  ["MonsterNest", "Monster Nest"],
  ["RescuingTown", "Abandoned Site"],
  ["DungeonCrawl", "Hidden Treasure"],
  ["BanditCamp", "Person(s) in Distress"],
  ["SpoilsOfWar", "Spoils of War"],
  ["KnightErrant", "Knight Errant in Distress"],
  ["Plegmund", "The Prophet Lebioda’s Footsteps"],
  ["InfestedVineyard", "Vineyard Infestation"],
  ["WineContract", "Vintner’s Contract"],
  ["Whetstone", "Grindstone"],
  ["ArmorRepairTable", "Armorer’s Table"],
  ["PlaceOfPower", "Place of Power"],
  ["AlchemyTable", "Alchemy Table"],
  ["Bookshelf", "Bookshelf"],
  ["MutagenDismantle", "Mutagen Dismantling"],
  ["WitcherHouse", "Corvo Bianco"],
  ["Bed", "Bed"],
] as const;

const LEGEND_VIEW_BOX = [-288, -135, 433, 411] as const;
const { entry: largeArt, ...largeArtFiles } = artIndexFiles(
  LEGEND_TYPES.map(([type]) => type),
  [],
  LEGEND_VIEW_BOX,
);
const legendStringId = (index: number) => String(9000400 + index);
const placeStringId = (index: number) => String(9000500 + index);
const LARGE_LEGEND_FILES: Readonly<Record<string, unknown>> = {
  ...FILES,
  ...largeArtFiles,
  "/atlas.json": { ...ATLAS, ...largeArt },
  "/data/regions/fixture-land/features.0000000000000000.json": {
    region: "fixture-land",
    features: LEGEND_TYPES.map(([type], index) =>
      pin(`fixture_pin_${index}`, type, index * 10, 0, {
        nameStringId: placeStringId(index),
        expansion: "blood-and-wine",
      }),
    ),
  },
  "/data/legend.eeeeeeeeeeeeeeee.json": {
    pinTypes: LEGEND_TYPES.map(([pinType], index) => ({
      pinType,
      nameStringId: legendStringId(index),
    })),
    categories: ["general", "exploration", "buffs", "other"].map((id) => ({ id })),
  },
  "/data/strings/en.cccccccccccccccc.json": {
    locale: "en",
    strings: Object.fromEntries([
      ["9000000", "Fixture Land"],
      ...LEGEND_TYPES.flatMap(([, name], index) => [
        [legendStringId(index), name],
        [placeStringId(index), `Fixture ${name}`],
      ]),
    ]),
  },
};

beforeEach(async () => {
  saveUrl();
  localStorage.clear();
  // These tests start from the open legend; below 1440 px a first visit opens it closed (docs/ui.md 9.2).
  localStorage.setItem("atlas.legendOpen", "true");
  await page.viewport(1280, 800);
  serve(FILES);
  recordImages();
});
afterEach(async () => {
  vi.restoreAllMocks();
  restoreUrl();
  await page.viewport(414, 896);
  await cdp().send("Emulation.setEmulatedMedia", { features: [] });
});
const open = async (url: string) => (await openApp(url)).screen;
const storedView = (): unknown =>
  JSON.parse(localStorage.getItem("atlas.view.fixture-land") ?? "null");

test("collapsing the legend while the map rests brings back the names it covered", async () => {
  const regionMap = watchRegionMap();
  // At 1024 px the crossing lands under the legend with every side of its name; wider, the region's edge stops the pan.
  await page.viewport(1024, 800);
  await open("/fixture-land?x=270&y=50&res=0.5");
  await expect.element(showing(5, 6)).toBeVisible();
  await settled();
  const olMap = regionMap();
  let named: ReadonlyArray<string> | undefined;
  olMap.on("postrender", ({ frameState }) => {
    named = drawnNames(olMap, frameState ?? undefined);
  });
  olMap.render();
  await expect.poll(() => named).toBeDefined();
  expect(named).not.toContain(CROSSING);
  // No pan and no zoom: the map draws again only because a panel changed.
  await page.getByRole("tab", { name: en.filters.heading }).click();
  await expect.poll(() => named).toContain(CROSSING);
  await page.getByRole("tab", { name: en.filters.heading }).click();
  await expect.poll(() => named?.includes(CROSSING)).toBe(false);
});

test("names keep clear of the region switcher row and the left panel's tab row", async () => {
  await open("/fixture-land?x=100&y=50&res=2");
  await expect.element(showing(5, 6)).toBeVisible();
  const covers = "[data-map-cover], [data-label-cover]";
  const switcher = page.getByRole("button", {
    name: fill(en.region.switch, { name: "Fixture Land" }),
  });
  const tabs = page.getByRole("tablist", { name: en.layout.choose });
  for (const control of [switcher, tabs]) {
    const cover = control.element().closest(covers);
    expect(cover).not.toBeNull();
    // The cover is the control's own box, not a column of empty map round it.
    const { width } = cover!.getBoundingClientRect();
    expect(width).toBeLessThan(600);
  }
});

test("search keeps focus for camera changes and releases it before leaving the region", async () => {
  const { router } = await openApp("/fixture-land?x=100&y=50&res=2");
  await expect.element(searchField()).toBeVisible();
  await searchField().click();
  const field = searchField().element();
  const released = vi.fn(() => field.isConnected);
  field.addEventListener("focusout", released, { once: true });
  await router.navigate({ to: ".", search: (prev) => ({ ...prev, x: 110 }) });
  expect(document.activeElement).toBe(field);
  await router.navigate({ to: "/" });
  await expect.poll(() => field.isConnected).toBe(false);
  expect(released).toHaveReturnedWith(true);
});

test("names keep clear of the open search results", async () => {
  await open("/fixture-land?x=100&y=50&res=2");
  await expect.element(showing(5, 6)).toBeVisible();
  const search = page.getByRole("combobox", { name: en.search.label });
  await search.click();
  await userEvent.keyboard("Fixture");
  const results = page.getByRole("listbox", { name: en.search.results });
  await expect.element(results).toBeVisible();
  expect(results.element().closest("[data-label-cover]")).not.toBeNull();
});

test("the filter panel shows game names and regional counts for individual pin types", async () => {
  await open("/fixture-land?x=100&y=50&res=2");
  await expect.element(page.getByRole("tabpanel", { name: en.filters.heading })).toBeVisible();
  await expect.element(showing(5, 6)).toBeVisible();
  await expect
    .element(categoryFilter(en.filters.group.travel, "general"))
    .toHaveAttribute(...SHOWN);
  await expect.element(categoryFilter("Workshops", "buffs")).toHaveAttribute(...SHOWN);
  await expect
    .element(pinFilter("Signpost", "RoadSign"))
    .toHaveAccessibleDescription("0 of 2 found");
  await expect
    .element(pinFilter("Entrance", "Entrance"))
    .toHaveAccessibleDescription("0 of 1 found");
  await expect.element(pinFilter("Rift", "Rift")).toHaveAttribute(...HIDDEN);
  await expect.element(row(en.filters.expansion.base)).toHaveAttribute(...SHOWN);
  // On a desktop the legend folds away under its own toggle, and stays as it was left.
  const toggle = page.getByRole("tab", { name: en.filters.heading });
  await expect.element(toggle).toHaveAttribute("aria-expanded", "true");
  // F toggles it on desktop too (docs/ui.md 6.5).
  expect(toggle.element().getAttribute("aria-keyshortcuts")).toBe("F");
  await toggle.click();
  await expect
    .element(page.getByRole("tabpanel", { name: en.filters.heading }))
    .not.toBeInTheDocument();
  expect(localStorage.getItem("atlas.legendOpen")).toBe("false");
  await toggle.click();
  await expect.element(page.getByRole("tabpanel", { name: en.filters.heading })).toBeVisible();
});

test.each([false, true])(
  "a scrolling legend uses all but the 10 px attribution gutter (touch %s)",
  async (touch) => {
    await page.viewport(1366, 768);
    await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: touch });
    try {
      serve(LARGE_LEGEND_FILES);
      answerArtImages();
      await open("/fixture-land?x=100&y=50&res=2");
      await expect.element(pinFilter("Bed", "Bed")).toBeVisible();
      await document.fonts.ready;
      const legend = page.getByRole("tabpanel", { name: en.filters.heading });
      const panel = legend.element().querySelector<HTMLElement>(".overflow-y-auto")!;
      // The notice's row, which the language control sets the height of (docs/ui.md section 6.3).
      const row = page.getByRole("contentinfo").element().parentElement!;
      expect(panel.scrollHeight).toBeGreaterThan(panel.clientHeight);
      expect(row.getBoundingClientRect().top - panel.getBoundingClientRect().bottom).toBe(10);
    } finally {
      await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: false });
    }
  },
);

test("a 26-type legend shows every label at 1920 × 1080 and clears the attribution", async () => {
  await page.viewport(1920, 1080);
  serve(LARGE_LEGEND_FILES);
  answerArtImages();
  await open("/fixture-land?x=100&y=50&res=2");
  const legend = page.getByRole("tabpanel", { name: en.filters.heading });
  await expect.element(pinFilter("Bed", "Bed")).toBeVisible();
  await document.fonts.ready;
  const panel = legend.element().querySelector<HTMLElement>(".overflow-y-auto")!;
  expect.soft(legend.element().getBoundingClientRect().width).toBeGreaterThanOrEqual(416);
  // docs/ui.md §9.6: 10 px between panels.
  const footer = page.getByRole("contentinfo").element();
  // Without the arrow buttons the 26 rows fit the panel, which stops short of its cap.
  expect
    .soft(footer.getBoundingClientRect().top - panel.getBoundingClientRect().bottom)
    .toBeGreaterThanOrEqual(10);
  await openView();
  const groupingLabel = legend.getByText(en.filters.groupPins, { exact: true }).element();
  // docs/ui.md §9.6: the legend's toolbar takes the one control height.
  expect.soft(groupingLabel.parentElement!.getBoundingClientRect().height).toBe(40);
  const clipped = LEGEND_TYPES.filter(([type, name]) => {
    const label = pinFilter(name, type).element().querySelector("[data-part=label]")!;
    return label.scrollWidth > label.clientWidth;
  });
  expect(clipped).toEqual([]);
});

test("at 1024 px the legend fits Guarded Treasure in its row and keeps the badge on line one", async () => {
  await page.viewport(1024, 768);
  serve(LARGE_LEGEND_FILES);
  answerArtImages();
  await open("/fixture-land?x=100&y=50&res=2");
  const filter = pinFilter("Guarded Treasure", "BossAndTreasure");
  await expect.element(filter).toBeVisible();
  await document.fonts.ready;
  const row = filter.element();
  const label = row.querySelector<HTMLElement>("[data-part=label]")!;
  const wordBox = (start: number, end: number) => {
    const range = document.createRange();
    range.setStart(label.firstChild!, start);
    range.setEnd(label.firstChild!, end);
    const boxes = range.getClientRects();
    expect(boxes.length).toBe(1);
    return boxes[0]!;
  };
  const first = wordBox(0, 7);
  const second = wordBox(8, 16);
  for (const [type, name] of LEGEND_TYPES) {
    const text = pinFilter(name, type).element().querySelector("[data-part=label]")!;
    expect(text.scrollWidth, name).toBe(text.clientWidth);
  }
  for (const word of [first, second]) {
    expect(word.right).toBeLessThanOrEqual(label.getBoundingClientRect().right + 1);
    expect(word.bottom).toBeLessThanOrEqual(label.getBoundingClientRect().bottom + 1);
  }
  const badge = row.lastElementChild!.getBoundingClientRect();
  const middle = (rect: DOMRect) => (rect.top + rect.bottom) / 2;
  expect(Math.abs(middle(badge) - middle(first))).toBeLessThanOrEqual(
    Math.abs(middle(badge) - middle(second)),
  );
  const wholeRow = row;
  const rowBox = wholeRow.getBoundingClientRect();
  const peer = [...wholeRow.parentElement!.children].find(
    (child) => child !== wholeRow && child.getBoundingClientRect().top === rowBox.top,
  );
  expect(peer?.getBoundingClientRect().height).toBe(rowBox.height);
});

test("desktop pin symbols stay readable and centred inside the row on padded canvases", async () => {
  await page.viewport(1920, 1080);
  serve(LARGE_LEGEND_FILES);
  const [x, y, width, height] = LEGEND_VIEW_BOX;
  const perTwip = LEGEND_SCALE / TWIPS_PER_PIXEL;
  // Match the source canvas and anchor in docs/ui.md section 7.1.
  const ink = {
    left: 2 + (381 + x) * perTwip,
    top: 2 + (401 + y) * perTwip,
    width: width * perTwip,
    height: height * perTwip,
  };
  const art = `<svg xmlns="http://www.w3.org/2000/svg" width="76" height="84"><rect x="${ink.left}" y="${ink.top}" width="${ink.width}" height="${ink.height}" fill="orange"/></svg>`;
  answerArtImages(`data:image/svg+xml,${encodeURIComponent(art)}`);
  await open("/fixture-land?x=100&y=50&res=2");
  const legend = page.getByRole("tabpanel", { name: en.filters.heading });
  const icons = () => [...legend.element().querySelectorAll("img")];
  await expect.poll(() => icons().filter((icon) => icon.complete).length).toBe(26);
  for (const [type, name] of LEGEND_TYPES) {
    const row = pinFilter(name, type).element();
    const icon = row.querySelector("img")!;
    const box = icon.getBoundingClientRect();
    const column = row.querySelector("span")!.getBoundingClientRect();
    const rowBox = row.getBoundingClientRect();
    expect.soft([icon.naturalWidth, icon.naturalHeight], name).toEqual([76, 84]);
    const scale = Math.min(box.width / icon.naturalWidth, box.height / icon.naturalHeight);
    const drawnWidth = ink.width * scale;
    const drawnHeight = ink.height * scale;
    const left = box.left + (box.width - icon.naturalWidth * scale) / 2 + ink.left * scale;
    const top = box.top + (box.height - icon.naturalHeight * scale) / 2 + ink.top * scale;
    expect.soft(Math.max(drawnWidth, drawnHeight), name).toBeGreaterThanOrEqual(24);
    expect.soft(drawnWidth, name).toBeLessThanOrEqual(28.01);
    expect.soft(drawnHeight, name).toBeLessThanOrEqual(28.01);
    expect.soft(left + drawnWidth / 2, name).toBeCloseTo((column.left + column.right) / 2, 1);
    expect.soft(top + drawnHeight / 2, name).toBeCloseTo((rowBox.top + rowBox.bottom) / 2, 1);
    expect.soft(left, name).toBeGreaterThanOrEqual(column.left);
    expect.soft(left + drawnWidth, name).toBeLessThanOrEqual(column.right);
    expect.soft(top, name).toBeGreaterThanOrEqual(rowBox.top);
    expect.soft(top + drawnHeight, name).toBeLessThanOrEqual(rowBox.bottom);
  }
});

test("desktop search at 1366 × 768 can overlay the legend and Escape restores its actions", async () => {
  await page.viewport(1366, 768);
  serve(LARGE_LEGEND_FILES);
  await open("/fixture-land?x=100&y=50&res=2");
  const actions = page.getByRole("button", { name: en.filters.actions, exact: true });
  await expect.element(actions).toBeVisible();
  const grouping = viewButton().element();
  await searchField().fill("fixture");
  const results = page.getByRole("listbox", { name: en.search.results });
  await expect.element(results).toBeVisible();
  const box = results.element().getBoundingClientRect();
  const legendBox = page
    .getByRole("tabpanel", { name: en.filters.heading })
    .element()
    .getBoundingClientRect();
  expect.soft(box.left).toBe(legendBox.left);
  expect.soft(box.right).toBe(legendBox.right);
  expect.soft(box.height).toBeGreaterThanOrEqual(231);
  // The results cover the legend's toolbar (docs/ui.md §9.2): its first row of controls at least.
  expect.soft(box.bottom).toBeGreaterThan(grouping.getBoundingClientRect().bottom);
  await userEvent.keyboard("{Escape}");
  await expect.element(results).not.toBeInTheDocument();
  await actions.click();
  await page.getByRole("menuitem", { name: en.filters.hideAll, exact: true }).click();
  await expect.element(showing(0, 26)).toBeVisible();
});

test.each([
  [1920, 1080],
  [390, 844],
])(
  "at %i × %i the no-results status sits right under the field, as wide as it",
  async (width, height) => {
    await page.viewport(width, height);
    serve(LARGE_LEGEND_FILES);
    await open("/fixture-land?x=100&y=50&res=2");
    // On a phone the field opens from its button in the top row.
    if (width < 1024) await page.getByRole("button", { name: en.layout.openSearch }).click();
    await expect.element(searchField()).toBeVisible();
    await searchField().fill("zzzz");
    const status = page.getByRole("status").filter({ hasText: en.search.noResults });
    await expect.element(status).toBeVisible();
    const box = status.element().getBoundingClientRect();
    const fieldBox = searchField().element().parentElement!.getBoundingClientRect();
    expect([box.top, box.left, box.width]).toEqual([
      fieldBox.bottom,
      fieldBox.left,
      fieldBox.width,
    ]);
  },
);

test("a click on a pin puts it in the URL in a new history entry and shows its card, and Close clears it", async () => {
  await open("/fixture-land?x=100&y=50&res=2");
  await expect.element(showing(5, 6)).toBeVisible();
  const before = historyIndex();
  await clickMapUntil(() => sel() === CROSSING);
  await expect
    .element(card().getByRole("heading", { level: 3, name: "Fixture Crossing" }))
    .toBeVisible();
  await expect
    .element(card().getByRole("button", { name: en.feature.goInside }))
    .not.toBeInTheDocument();
  expect(historyIndex()).toBe(before + 1);
  expect(new URLSearchParams(location.search).get("x")).toBe("100");
  expect(document.title).toBe(`Fixture Crossing · Fixture Land – ${en.app.title}`);
  await card().getByRole("button", { name: en.feature.close }).click();
  await expect.poll(sel).toBeNull();
  await expect.poll(() => document.title).toBe(`Fixture Land – ${en.app.title}`);
  await expect.element(card()).not.toBeInTheDocument();
});

test("a desktop selection link shows the unnamed pin type without scrolling, and an empty map click clears it", async () => {
  allowPageScroll();
  const before = [scrollX, scrollY];
  // Not at (0, 0): the label of Fixture Crossing, 50 px right and 25 px up of it, reaches there.
  await open(`/fixture-land?x=0&y=-100&res=2&sel=${MILL}`);
  await expect.element(card().getByRole("heading", { level: 3, name: "Signpost" })).toBeVisible();
  expect(sel()).toBe(MILL);
  await settled();
  expect(document.documentElement.scrollHeight).toBeGreaterThan(innerHeight);
  expect([scrollX, scrollY]).toEqual(before);
  await clickMapUntil(() => sel() === null);
  await expect.element(card()).not.toBeInTheDocument();
});

test("a pin of a hidden type cannot be clicked, and can again once its type is shown", async () => {
  const regionMap = watchRegionMap();
  await open("/fixture-land?x=100&y=50&res=2");
  await clickMapUntil(() => sel() === CROSSING);
  await card().getByRole("button", { name: en.feature.close }).click();
  await expect.poll(sel).toBeNull();
  await pinFilter("Signpost", "RoadSign").click();
  await expect.element(showing(3, 6)).toBeVisible();
  await settled();
  const told = clickTold(regionMap());
  await map().click();
  await told;
  await settled();
  expect(sel()).toBeNull();
  await pinFilter("Signpost", "RoadSign").click();
  await clickMapUntil(() => sel() === CROSSING);
});

test("a move stores the view, and a later visit without a view returns to it", async () => {
  const first = await open("/fixture-land?x=100&y=50&res=4");
  await expect.poll(storedView).toEqual({ x: 100, y: 50, res: 4 });
  await first.unmount();
  await open("/fixture-land");
  await expect.poll(() => location.search).toBe("?x=100&y=50&res=4");
});

test("a link that names a view is not replaced by the stored view, and a view stored with the retired layer still returns", async () => {
  localStorage.setItem(
    "atlas.view.fixture-land",
    JSON.stringify({ x: 100, y: 50, res: 4, layer: "outdoor" }),
  );
  const first = await open("/fixture-land?x=-50&y=20&res=8");
  await expect.poll(storedView).toEqual({ x: -50, y: 20, res: 8 });
  expect(location.search).toBe("?x=-50&y=20&res=8");
  await first.unmount();
  localStorage.setItem(
    "atlas.view.fixture-land",
    JSON.stringify({ x: 100, y: 50, res: 4, layer: "outdoor" }),
  );
  await open("/fixture-land?layer=regional");
  await expect.poll(() => location.search).toBe("?x=100&y=50&res=4");
});

const findCrossing = async (): Promise<void> => {
  await expect.element(showing(5, 6)).toBeVisible();
  await searchField().fill("crossing");
  await expect.element(resultOption("Fixture Crossing")).toBeVisible();
};

test("choosing a search result with the keyboard selects the place and brings it to the open map", async () => {
  const regionMap = watchRegionMap();
  await open("/fixture-land?x=-100&y=-100&res=2");
  const before = historyIndex();
  await findCrossing();
  // Listen before Enter so even a fast flight is observed. Ignore the initial map's moveend.
  const atlas = regionMap();
  const view = atlas.getView();
  const start = readCamera(view);
  const landed = new Promise<void>((resolve) => {
    const moved = () => {
      if (!view.getAnimating() && readCamera(view).x !== start.x) resolve();
    };
    atlas.on("moveend", moved);
    onTestFinished(() => atlas.un("moveend", moved));
  });
  await userEvent.keyboard("{Enter}");
  await expect.poll(sel).toBe(CROSSING);
  await landed;
  // It ends in the middle of the part of the map no panel covers (docs/ui.md section 9.5).
  const { x, y } = readCamera(view);
  await expect.poll(() => camera(location.search)).toEqual([String(x), String(y), "2"]);
  await expect.poll(() => location.search.startsWith("?x=-100&")).toBe(false);
  await expect.poll(() => inOpenMap(100, 50)).toBe(true);
  expect(new URLSearchParams(location.search).get("res")).toBe("2");
  await expect
    .element(card().getByRole("heading", { level: 3, name: "Fixture Crossing" }))
    .toBeVisible();
  expect(historyIndex()).toBe(before + 1);
  // Back undoes the selection and returns the camera the choice moved.
  history.back();
  await expect.poll(sel).toBeNull();
  await expect.poll(() => new URLSearchParams(location.search).get("x")).toBe("-100");
  await expect.element(card()).not.toBeInTheDocument();
});

test("with reduced motion the map also ends on the chosen place", async () => {
  await cdp().send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "reduce" }],
  });
  await open("/fixture-land?x=-100&y=-100&res=2");
  await findCrossing();
  await userEvent.keyboard("{Enter}");
  await expect.poll(sel).toBe(CROSSING);
  await expect.poll(() => inOpenMap(100, 50)).toBe(true);
});

test("a selected container uses its floor row when the full catalogue fails", async () => {
  serve(CATALOG_FILES, { [FULL_REQUEST]: 404 });
  const barrel = "fixture-land/Container/W3AnimatedContainer/fixture_barrel";
  await openApp(`/fixture-land?sel=${barrel}`);
  await expect
    .element(card().getByRole("heading", { level: 3, name: new RegExp(en.catalog.kind.barrel) }))
    .toBeVisible();
  await expect.element(card().getByRole("button", { name: en.feature.goInside })).toBeVisible();
});

// The catalogue with the full container file held back until `release`, so a container's pin
// resolves late; the camera as the URL has it.
const holdContainers = () => {
  const spy = serve(CATALOG_FILES);
  const files = spy.getMockImplementation()!;
  let release = (): void => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  spy.mockImplementation(async (input, init) => {
    if (urlOf(input) === FULL_REQUEST) await held;
    return files(input, init);
  });
  return () => release();
};
const LATE_BARREL = "fixture-land/Container/W3AnimatedContainer/fixture_barrel";
const camera = (search: string) =>
  ["x", "y", "res"].map((name) => new URLSearchParams(search).get(name));

test("a link's pin that resolves after the player chose another place stays unchosen and still", async () => {
  // With every container shown the held file still answers the link's pin once it loads.
  localStorage.setItem("atlas.allContainers", "true");
  const release = holdContainers();
  const { router } = await openApp(`/fixture-land?sel=${LATE_BARREL}`);
  await expect.poll(() => new URLSearchParams(location.search).get("x")).not.toBeNull();
  await settled();
  // A choice that moves nothing, as a click on a pin does.
  await router.navigate({
    to: "/$region",
    params: { region: "fixture-land" },
    search: (prev) => ({ ...prev, sel: Schema.decodeSync(FeatureId)(CROSSING) }),
  });
  await expect.poll(sel).toBe(CROSSING);
  await settled();
  const chosen = location.search;
  const counts = counted().element().textContent;
  release();
  // The held file's containers are counted once it is in.
  await expect.poll(() => counted().element().textContent).not.toBe(counts);
  await settled();
  expect(sel()).toBe(CROSSING);
  expect(camera(location.search)).toEqual(camera(chosen));
});

test("a link's pin that resolves after the player panned leaves the view where they put it", async () => {
  const release = holdContainers();
  const barrel = LATE_BARREL;
  await openApp(`/fixture-land?sel=${barrel}`);
  await expect.poll(() => new URLSearchParams(location.search).get("x")).not.toBeNull();
  await settled();
  map().element().focus();
  const linked = viewParam("x");
  await userEvent.keyboard("{ArrowRight}");
  // The URL takes the camera when the pan lands, which on a loaded run can be after a short pause.
  await expect.poll(() => viewParam("x")).toBeGreaterThan(linked);
  await settled();
  const panned = location.search;
  const barrelTitle = card().getByRole("heading", {
    level: 3,
    name: new RegExp(en.catalog.kind.barrel),
  });
  expect(barrelTitle.query()).toBeNull();
  release();
  await expect.element(barrelTitle).toBeVisible();
  await settled();
  expect(camera(location.search)).toEqual(camera(panned));
});

test("a link's pin that resolves after a resize changed the zoom through the constraints still lands", async () => {
  const release = holdContainers();
  await page.viewport(414, 700);
  await openApp(`/fixture-land?sel=${LATE_BARREL}`);
  await expect.poll(() => new URLSearchParams(location.search).get("x")).not.toBeNull();
  await settled();
  const before = viewParam("res");
  // A taller map, as when a phone's URL bar slides away, lowers the zoom-out limit under the view.
  await page.viewport(414, 896);
  await expect.poll(() => viewParam("res")).toBeLessThan(before);
  await settled();
  const resized = location.search;
  release();
  await expect
    .element(card().getByRole("heading", { level: 3, name: new RegExp(en.catalog.kind.barrel) }))
    .toBeVisible();
  await expect.poll(() => camera(location.search)).not.toEqual(camera(resized));
  await settled();
  expect(inOpenMap(-101, -150)).toBe(true);
});

test("a pin without a name of its own is searchable by its type", async () => {
  await open("/fixture-land?x=0&y=0&res=2");
  await expect.element(showing(5, 6)).toBeVisible();
  await searchField().fill("signpost");
  await expect.element(resultOption("Signpost")).toBeVisible();
});

// The catalogue fixture's artwork stops at 1 m per pixel.
test.each([
  ["", FILES, 2],
  [" with catalogue data", CATALOG_FILES, 1],
])("the search results keep their rows when the camera moves%s", async (_, files, res) => {
  serve(files);
  const { router } = await openApp(`/fixture-land?x=-100&y=-100&res=${res}`);
  await searchField().fill("crossing");
  const option = resultOption("Fixture Crossing");
  await expect.element(option).toBeVisible();
  const before = option.element();

  await router.navigate({
    to: "/$region",
    params: { region: "fixture-land" },
    search: (prev) => ({ ...prev, x: 100, y: 50 }),
    replace: true,
  });
  await expect.poll(storedView).toEqual({ x: 100, y: 50, res });
  await expect.element(option).toBeVisible();
  expect(option.element()).toBe(before);
});

test("at 1920 × 1080 the search popup has its own 543 px scroll budget", async () => {
  await page.viewport(1920, 1080);
  await open("/fixture-land?x=0&y=0&res=2");
  await searchField().fill("crossing");
  const list = page.getByRole("listbox", { name: en.search.results });
  await expect.element(list).toBeVisible();
  const style = getComputedStyle(list.element());
  expect(style.overflowY).toBe("auto");
  expect(style.maxHeight).toBe("543px");
});

test("in a short window from 64 rem the result list still shows a whole row", async () => {
  await page.viewport(1280, 650);
  await open("/fixture-land?x=0&y=0&res=2");
  await searchField().fill("crossing");
  const list = page.getByRole("listbox", { name: en.search.results });
  const option = resultOption("Fixture Crossing");
  await expect.element(option).toBeVisible();
  // The list keeps three rows of room, overlapping the legend, rather than clipping its option.
  const box = list.element().getBoundingClientRect();
  const row = option.element().getBoundingClientRect();
  expect(row.top).toBeGreaterThanOrEqual(box.top);
  expect(row.bottom).toBeLessThanOrEqual(box.bottom);
});

test.each([1024, 1536])("map fits and pans respect the left column at %i px", async (width) => {
  const regionMap = watchRegionMap();
  await page.viewport(width, 800);
  await open("/fixture-land?x=100&y=50&res=2");
  await expect.element(showing(5, 6)).toBeVisible();
  await settled();
  const olMap = regionMap();
  const panel = page.getByRole("tabpanel", { name: en.filters.heading }).element();
  const { right, top } = panel.getBoundingClientRect();
  const left = coveredPadding(olMap, width, 800)[3];
  near(left, right + 16, "fit padding");
  const place = (x: number) => openPlace(olMap, olMap.getCoordinateFromPixel([x, top + 24]));
  expect(place(left - 1)).toBe("covered");
  expect(place(left + 1)).toBe("open");
});

test("search sits at its stage position from 64 rem", async () => {
  await page.viewport(1024, 800);
  await open("/fixture-land?x=0&y=0&res=2");
  await expect.element(searchField()).toBeVisible();
  const field = searchField().element();
  const heading = page.getByRole("heading", { level: 2, name: "Fixture Land" }).element();
  const legend = page.getByRole("tabpanel", { name: en.filters.heading }).element();
  expect(heading.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(field.compareDocumentPosition(legend) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  const desktop = field.getBoundingClientRect();
  near(desktop.x, 10, "search field");
  expect(desktop.y).toBe(68);
  expect(desktop.width).toBe(448);
  expect(desktop.height).toBe(50);
});

test("only the map and the overview draw on canvas; legend art uses images", async () => {
  const { entry, ...indexes } = artIndexFiles(["RoadSign", "Harbor", "Entrance"], []);
  serve({ ...FILES, ...indexes, "/atlas.json": { ...ATLAS, ...entry } });
  answerArtImages();
  await open("/fixture-land?x=0&y=0&res=2");
  await expect.element(showing(5, 6)).toBeVisible();
  const files = () => artImages().map((image) => image.dataset["artFile"]);
  await expect
    .poll(files)
    .toEqual(
      expect.arrayContaining([
        "/data/pins/Harbor.0000000000000000.svg",
        "/data/pins/RoadSign.0000000000000000.svg",
        "/data/pins/Entrance.0000000000000000.svg",
      ]),
    );
  await expect.poll(() => allLoaded(artImages())).toBe(true);
  const map = page.getByRole("application", { name: en.map.label, exact: true }).element();
  await expect.poll(() => map.querySelector("canvas")).not.toBeNull();
  const overview = document.querySelector("[data-overview-art]");
  await expect.poll(() => overview?.querySelector("canvas")).not.toBeNull();
  expect(
    [...document.querySelectorAll("canvas")].every(
      (canvas) => map.contains(canvas) || overview?.contains(canvas),
    ),
  ).toBe(true);
});

test("hovering a pin without a label shows its name at once, and a labelled or selected pin shows none", async () => {
  await open(
    `/fixture-land?x=0&y=0&res=2&sel=${encodeURIComponent("fixture-land/Harbor/old_quay")}`,
  );
  await expect.element(showing(5, 6)).toBeVisible();
  await settled();
  const { width, height } = map().element().getBoundingClientRect();
  // the view is centred on (0, 0) at 2 m per pixel
  const at = (x: number, y: number) => ({
    position: { x: Math.round(width / 2 + x / 2), y: Math.round(height / 2 - y / 2) },
  });
  const tooltip = page.getByRole("tooltip");
  // the mill has no name of its own: its type's name
  await userEvent.hover(map(), at(-100, 150));
  await expect.element(tooltip).toHaveTextContent("Signpost");
  await userEvent.hover(map(), at(0, 100));
  await expect.element(tooltip).not.toBeInTheDocument();
  // the crossing's label is drawn under it, and the selected quay's name heads its card
  await userEvent.hover(map(), at(100, 50));
  await expect.poll(() => map().element().hasAttribute("data-over-pin")).toBe(true);
  await userEvent.hover(map(), at(200, 150));
  await expect.poll(() => map().element().hasAttribute("data-over-pin")).toBe(true);
  await settled();
  expect(tooltip.elements()).toHaveLength(0);
  expect(sel()).toBe("fixture-land/Harbor/old_quay");
});

test("a place at the edge of a region that covers the map comes to the middle of the map when chosen in search", async () => {
  // 16 km by 8 km: the view covers the map at the coarsest artwork, and the crossing lies 92 m inside
  // the east edge, under the journal at the default view
  serve({
    ...FILES,
    "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json": manifestOf(
      "fixture-land",
      [layerOf("regional"), layerOf("outdoor")],
      { minX: -8192, minY: -4096, maxX: 8192, maxY: 4096 },
    ),
    "/data/regions/fixture-land/features.0000000000000000.json": {
      region: "fixture-land",
      features: FEATURES.map((feature) =>
        feature.id === CROSSING
          ? { ...feature, position: { ...feature.position, x: 8100, y: 0 } }
          : feature,
      ),
    },
  });
  await open("/fixture-land");
  await findCrossing();
  await userEvent.keyboard("{Enter}");
  await expect.poll(sel).toBe(CROSSING);
  await expect.poll(() => inOpenMap(8100, 0)).toBe(true);
});

const BIG_LAND = {
  ...FILES,
  "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json": manifestOf(
    "fixture-land",
    [layerOf("regional"), layerOf("outdoor")],
    { minX: -8192, minY: -4096, maxX: 8192, maxY: 4096 },
  ),
};
const viewParam = (name: string) => Number(new URLSearchParams(location.search).get(name));

test("a link that selects a pin without a view opens on it in the open map at the place-name zoom", async () => {
  serve(BIG_LAND);
  await open(`/fixture-land?sel=${MILL}`);
  await expect.poll(() => viewParam("res")).toBe(1);
  expect(sel()).toBe(MILL);
  expect(inOpenMap(-100, 150)).toBe(true);
});

test("a region whose pins gather in a small part of it opens on all of them, not on its whole map", async () => {
  serve(BIG_LAND);
  await open("/fixture-land");
  await expect.poll(() => viewParam("res")).toBe(1);
  for (const { position } of FEATURES) expect(inOpenMap(position.x, position.y)).toBe(true);
});

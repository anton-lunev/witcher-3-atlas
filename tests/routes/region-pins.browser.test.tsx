/// <reference types="@vitest/browser-playwright" />
import OlMap from "ol/Map";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import "../../src/index.css";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { clusterMembers } from "../../src/map/features.ts";
import { LEGEND_SCALE, TWIPS_PER_PIXEL } from "../../src/map/pin-symbols.ts";
import { SearchBox } from "../../src/ui/SearchBox.tsx";
import {
  allLoaded,
  answerArtImages,
  artImages,
  artIndexFiles,
  fill,
  layerOf,
  manifestOf,
  quiet,
  recordImages,
  serve,
  wait,
} from "../browser.ts";
import { CATALOG_FILES } from "../agent/fixture.ts";
import { featureJson as pin } from "../builders.ts";
import {
  card,
  categoryFilter,
  clickMapUntil,
  field as searchField,
  HIDDEN,
  map,
  openApp,
  pinFilter,
  restoreUrl,
  row,
  saveUrl,
  SHOWN,
  showing,
} from "../open-app.ts";

vi.mock(import("../../src/ui/SearchBox.tsx"), { spy: true });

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
const ATLAS = {
  schemaVersion: 1,
  gameBuild: "0.0.0.1",
  regions: [
    {
      id: "fixture-land",
      manifest: "data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json",
      nameStringIds: ["9000000"],
    },
  ],
  locales: [{ tag: "en", table: "en", strings: "data/strings/en.cccccccccccccccc.json" }],
  coverage: "data/coverage.dddddddddddddddd.json",
  legend: "data/legend.eeeeeeeeeeeeeeee.json",
};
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
const sel = (): string | null => new URLSearchParams(location.search).get("sel");
const storedView = (): unknown =>
  JSON.parse(localStorage.getItem("atlas.view.fixture-land") ?? "null");

test("collapsing the legend while the map rests brings back the names it covered", async () => {
  const added = vi.spyOn(OlMap.prototype, "addLayer");
  // The crossing lands about 330 px from the map's left edge, under the legend, with every side of its name.
  await open("/fixture-land?x=270&y=50&res=0.5");
  await expect.element(showing(5, 6)).toBeVisible();
  await quiet();
  const olMap: unknown = added.mock.contexts.at(-1);
  if (!(olMap instanceof OlMap)) throw new Error(`no map in ${added.mock.contexts.length} calls`);
  let named: ReadonlyArray<string> = [];
  olMap.on("postrender", ({ frameState }) => {
    named =
      frameState?.declutter?.["place-names"]?.all().flatMap(({ value }) => clusterMembers(value)) ??
      [];
  });
  olMap.render();
  await quiet();
  expect(named).not.toContain(CROSSING);
  // No pan and no zoom: the map draws again only because a panel changed.
  await page.getByRole("button", { name: en.filters.heading }).click();
  await expect.poll(() => named).toContain(CROSSING);
  await page.getByRole("button", { name: en.filters.heading }).click();
  await expect.poll(() => named).not.toContain(CROSSING);
});

test("names keep clear of the region switcher row and the closed journal's button", async () => {
  await open("/fixture-land?x=100&y=50&res=2");
  await expect.element(showing(5, 6)).toBeVisible();
  const covers = "[data-map-cover], [data-label-cover]";
  const switcher = page.getByRole("button", {
    name: fill(en.region.switch, { name: "Fixture Land" }),
  });
  const journal = page.getByRole("button", { name: en.quests.heading, exact: true });
  await expect.element(journal).toHaveAttribute("aria-expanded", "false");
  for (const control of [switcher, journal]) {
    const cover = control.element().closest(covers);
    expect(cover).not.toBeNull();
    // The cover is the control's own box, not a column of empty map round it.
    const { width } = cover!.getBoundingClientRect();
    expect(width).toBeLessThan(600);
  }
});

test("the filter panel shows game names and regional counts for individual pin types", async () => {
  await open("/fixture-land?x=100&y=50&res=2");
  await expect.element(page.getByRole("region", { name: en.filters.heading })).toBeVisible();
  await expect.element(showing(5, 6)).toBeVisible();
  await expect.element(categoryFilter("Common places", "general")).toHaveAttribute(...SHOWN);
  await expect.element(categoryFilter("Workshops", "buffs")).toHaveAttribute(...SHOWN);
  await expect.element(pinFilter("Signpost", "RoadSign")).toHaveAccessibleDescription("2 pins");
  await expect.element(pinFilter("Entrance", "Entrance")).toHaveAccessibleDescription("1 pin");
  await expect.element(pinFilter("Rift", "Rift")).toHaveAttribute(...HIDDEN);
  await expect.element(row(en.filters.expansion.base, 5)).toHaveAttribute(...SHOWN);
  // On a desktop the legend folds away under its own toggle, and stays as it was left.
  const toggle = page.getByRole("button", { name: en.filters.heading });
  await expect.element(toggle).toHaveAttribute("aria-expanded", "true");
  expect(toggle.element().hasAttribute("aria-keyshortcuts")).toBe(false);
  await toggle.click();
  await expect
    .element(page.getByRole("region", { name: en.filters.heading }))
    .not.toBeInTheDocument();
  expect(localStorage.getItem("atlas.legendOpen")).toBe("false");
  await toggle.click();
  await expect.element(page.getByRole("region", { name: en.filters.heading })).toBeVisible();
});

test("a 26-type legend shows every label at 1920 × 1080 and scrolls clear of the Key guide", async () => {
  await page.viewport(1920, 1080);
  serve(LARGE_LEGEND_FILES);
  answerArtImages();
  await open("/fixture-land?x=100&y=50&res=2");
  const legend = page.getByRole("region", { name: en.filters.heading });
  await expect.element(pinFilter("Bed", "Bed")).toBeVisible();
  await document.fonts.ready;
  const panel = legend.element().querySelector<HTMLElement>(".overflow-y-auto")!;
  expect.soft(legend.element().getBoundingClientRect().width).toBeGreaterThanOrEqual(416);
  // docs/ui.md §9.6: 10 px between panels.
  const guide = page.getByRole("button", { name: en.shortcuts.open }).element();
  expect.soft(guide.getBoundingClientRect().top - panel.getBoundingClientRect().bottom).toBe(10);
  const groupingLabel = legend.getByText(en.filters.groupPins, { exact: true }).element();
  expect.soft(groupingLabel.parentElement!.getBoundingClientRect().height).toBe(30);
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
  const wholeRow = row.parentElement!;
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
  const legend = page.getByRole("region", { name: en.filters.heading });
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
  const hideAll = page.getByRole("button", { name: en.filters.hideAll, exact: true });
  await expect.element(hideAll).toBeVisible();
  await searchField().fill("fixture");
  const results = page.getByRole("listbox", { name: en.search.results });
  await expect.element(results).toBeVisible();
  const box = results.element().getBoundingClientRect();
  const legendBox = page
    .getByRole("region", { name: en.filters.heading })
    .element()
    .getBoundingClientRect();
  expect.soft(box.left).toBe(legendBox.left);
  expect.soft(box.right).toBe(legendBox.right);
  expect.soft(box.height).toBeGreaterThanOrEqual(231);
  expect.soft(box.bottom).toBeGreaterThan(hideAll.element().getBoundingClientRect().bottom);
  await userEvent.keyboard("{Escape}");
  await expect.element(results).not.toBeInTheDocument();
  await hideAll.click();
  await expect.element(showing(0, 26)).toBeVisible();
});

test("from 64 rem the no-results status sits inside the field, clear of a full legend", async () => {
  await page.viewport(1920, 1080);
  serve(LARGE_LEGEND_FILES);
  await open("/fixture-land?x=100&y=50&res=2");
  await expect.element(page.getByRole("button", { name: en.filters.hideAll })).toBeVisible();
  await searchField().fill("zzzz");
  const status = page.getByRole("status").filter({ hasText: en.search.noResults });
  await expect.element(status).toBeVisible();
  const box = status.element().getBoundingClientRect();
  const input = searchField().element();
  const fieldBox = input.parentElement!.getBoundingClientRect();
  const legendBox = page
    .getByRole("region", { name: en.filters.heading })
    .element()
    .getBoundingClientRect();
  expect.soft(box.top).toBeGreaterThanOrEqual(fieldBox.top);
  expect.soft(box.bottom).toBeLessThanOrEqual(fieldBox.bottom);
  expect.soft(box.right).toBeLessThanOrEqual(fieldBox.right);
  expect.soft(box.bottom).toBeLessThanOrEqual(legendBox.top);
  // The typed text ends where the status starts, whatever the status's length.
  const inputBox = input.getBoundingClientRect();
  const padding = Number.parseFloat(getComputedStyle(input).paddingInlineEnd);
  expect.soft(inputBox.right - padding).toBeLessThanOrEqual(box.left);
  expect.soft(box.left).toBeGreaterThan(fieldBox.left + fieldBox.width / 2);
});

test("a click on a pin puts it in the URL in a new history entry and shows its card, and Close clears it", async () => {
  await open("/fixture-land?x=100&y=50&res=2");
  await expect.element(showing(5, 6)).toBeVisible();
  const entries = history.length;
  await clickMapUntil(() => sel() === CROSSING);
  await expect
    .element(card().getByRole("heading", { level: 3, name: "Fixture Crossing" }))
    .toBeVisible();
  await expect
    .element(card().getByRole("button", { name: en.feature.goInside }))
    .not.toBeInTheDocument();
  expect(history.length).toBe(entries + 1);
  expect(new URLSearchParams(location.search).get("x")).toBe("100");
  expect(document.title).toBe(`Fixture Crossing · Fixture Land – ${en.app.title}`);
  await card().getByRole("button", { name: en.feature.close }).click();
  await expect.poll(sel).toBeNull();
  await expect.poll(() => document.title).toBe(`Fixture Land – ${en.app.title}`);
  await expect.element(card()).not.toBeInTheDocument();
});

test("a selection in the URL shows the card, with the type's name for a pin without a name of its own", async () => {
  await open(`/fixture-land?x=0&y=0&res=2&sel=${MILL}`);
  await expect.element(card().getByRole("heading", { level: 3, name: "Signpost" })).toBeVisible();
  expect(sel()).toBe(MILL);
});

test("a click on the empty map clears the selection", async () => {
  // Not at (0, 0): the label of Fixture Crossing, 50 px right and 25 px up of it, reaches there.
  await open(`/fixture-land?x=0&y=-100&res=2&sel=${MILL}`);
  await expect.element(card()).toBeVisible();
  await clickMapUntil(() => sel() === null);
  await expect.element(card()).not.toBeInTheDocument();
});

test("a pin of a hidden type cannot be clicked, and can again once its type is shown", async () => {
  await open("/fixture-land?x=100&y=50&res=2");
  await clickMapUntil(() => sel() === CROSSING);
  await card().getByRole("button", { name: en.feature.close }).click();
  await expect.poll(sel).toBeNull();
  await pinFilter("Signpost", "RoadSign").click();
  await expect.element(showing(3, 6)).toBeVisible();
  await quiet();
  await map().click();
  await wait(500);
  expect(sel()).toBeNull();
  await pinFilter("Signpost", "RoadSign").click();
  await clickMapUntil(() => sel() === CROSSING);
});

test("on a phone the filter panel is closed until the Filters button is pressed", async () => {
  await page.viewport(390, 844);
  await open("/fixture-land?x=100&y=50&res=2");
  const button = page.getByRole("button", { name: en.filters.heading });
  await expect.element(button).toHaveAttribute("aria-expanded", "false");
  await expect
    .element(page.getByRole("region", { name: en.filters.heading }))
    .not.toBeInTheDocument();
  await expect.element(map()).toBeVisible();
  await button.click();
  await expect.element(button).toHaveAttribute("aria-expanded", "true");
  await expect.element(pinFilter("Signpost", "RoadSign")).toHaveAttribute(...SHOWN);
  // The open panel sits in the page above the fixed map, not over it (section 9.4).
  const panel = page.getByRole("region", { name: en.filters.heading }).element();
  const mapTop = map().element().getBoundingClientRect().top;
  await expect.poll(() => panel.getBoundingClientRect().bottom <= mapTop).toBe(true);
  await button.click();
  await expect.element(button).toHaveAttribute("aria-expanded", "false");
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

const chooseCrossing = async (): Promise<void> => {
  await expect.element(showing(5, 6)).toBeVisible();
  await searchField().fill("crossing");
  await expect.element(page.getByRole("option", { name: "Fixture Crossing" })).toBeVisible();
  await userEvent.keyboard("{Enter}");
};

test("choosing a search result with the keyboard selects the place and centres the map on it", async () => {
  await open("/fixture-land?x=-100&y=-100&res=2");
  const entries = history.length;
  await chooseCrossing();
  await expect.poll(sel).toBe(CROSSING);
  await expect.poll(() => location.search.startsWith("?x=100&y=50&res=2&sel=")).toBe(true);
  await expect
    .element(card().getByRole("heading", { level: 3, name: "Fixture Crossing" }))
    .toBeVisible();
  expect(history.length).toBe(entries + 1);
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
  await chooseCrossing();
  await expect.poll(sel).toBe(CROSSING);
  await expect.poll(() => location.search.startsWith("?x=100&y=50&res=2&sel=")).toBe(true);
});

/**
 * Whether the whole of `element` lies within the viewport above the phone's fixed map, to the pixel:
 * the page scrolls by whole pixels.
 */
const inView = (element: Element): boolean => {
  const { top, bottom } = element.getBoundingClientRect();
  return top > -1 && bottom < map().element().getBoundingClientRect().top + 1;
};

test("on a phone the card of a selection from the URL and then of a search choice scrolls into view", async () => {
  // Reduced motion makes the scroll instant, so the test can wait for where it ends.
  await cdp().send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "reduce" }],
  });
  await page.viewport(390, 844);
  const scroll = vi.spyOn(HTMLElement.prototype, "scrollIntoView");
  await open(`/fixture-land?x=0&y=0&res=2&sel=${MILL}`);
  await expect.element(card().getByRole("heading", { level: 3, name: "Signpost" })).toBeVisible();
  await expect.poll(() => inView(card().element())).toBe(true);
  const cardBounds = card().element().getBoundingClientRect();
  expect(cardBounds.left).toBe(10);
  expect(innerWidth - cardBounds.right).toBe(10);
  expect(scrollY).toBeGreaterThan(0);
  expect(scroll).toHaveBeenLastCalledWith({ block: "nearest", behavior: "instant" });

  scrollTo({ top: 0, behavior: "instant" });
  expect(inView(card().element())).toBe(false);
  await searchField().fill("crossing");
  await expect.element(page.getByRole("option", { name: "Fixture Crossing" })).toBeVisible();
  await userEvent.keyboard("{Enter}");
  await expect
    .element(card().getByRole("heading", { level: 3, name: "Fixture Crossing" }))
    .toBeVisible();
  // It stays in view after the camera's move is written to the URL.
  await expect.poll(sel).toBe(CROSSING);
  await expect.poll(() => location.search.startsWith("?x=100&y=50&res=2&sel=")).toBe(true);
  await expect.poll(() => inView(card().element())).toBe(true);
  expect(scroll).toHaveBeenCalledTimes(2);
});

test("on a phone a camera change written to the URL keeps the page where it is scrolled", async () => {
  await page.viewport(390, 844);
  await open(`/fixture-land?x=0&y=0&res=2&sel=${MILL}`);
  await expect.element(card()).toBeVisible();
  await quiet();
  // OpenLayers hands keys to its interactions only once the first frame is drawn, and draws its canvas then.
  await expect.poll(() => map().element().querySelector("canvas")).not.toBeNull();
  map().element().focus({ preventScroll: true });
  scrollTo({ top: 100, behavior: "instant" });
  const scrolled = scrollY;
  expect(scrolled).toBeGreaterThan(0);
  await userEvent.keyboard("{ArrowRight}");
  await expect.poll(() => new URLSearchParams(location.search).get("x")).not.toBe("0");
  await quiet();
  expect(scrollY).toBe(scrolled);
});

test("on a phone without reduced motion the card scrolls into view smoothly", async () => {
  await page.viewport(390, 844);
  const scroll = vi.spyOn(HTMLElement.prototype, "scrollIntoView");
  await open(`/fixture-land?x=0&y=0&res=2&sel=${MILL}`);
  await expect.element(card()).toBeVisible();
  expect(scroll).toHaveBeenLastCalledWith({ block: "nearest", behavior: "smooth" });
  await expect.poll(() => inView(card().element())).toBe(true);
});

test("from 64 rem a selection does not scroll the page", async () => {
  const scroll = vi.spyOn(HTMLElement.prototype, "scrollIntoView");
  await open(`/fixture-land?x=0&y=0&res=2&sel=${MILL}`);
  await expect.element(card()).toBeVisible();
  expect(scroll).not.toHaveBeenCalled();
});

test("a pin without a name of its own is searchable by its type", async () => {
  await open("/fixture-land?x=0&y=0&res=2");
  await expect.element(showing(5, 6)).toBeVisible();
  await searchField().fill("signpost");
  await expect.element(page.getByRole("option", { name: "Signpost" })).toBeVisible();
});

// The catalogue fixture's artwork stops at 1 m per pixel.
test.each([
  ["", FILES, 2],
  [" with catalogue data", CATALOG_FILES, 1],
])("the search entries keep their identity when the camera moves%s", async (_, files, res) => {
  serve(files);
  const { router } = await openApp(`/fixture-land?x=-100&y=-100&res=${res}`);
  await searchField().fill("crossing");
  await expect.element(page.getByRole("option", { name: "Fixture Crossing" })).toBeVisible();
  const searchBox = vi.mocked(SearchBox);
  const before = searchBox.mock.lastCall;
  expect(before?.[0].entries).toContainEqual({
    id: CROSSING,
    text: "Fixture Crossing",
    kind: "feature",
  });

  await router.navigate({
    to: "/$region",
    params: { region: "fixture-land" },
    search: (prev) => ({ ...prev, x: 100, y: 50 }),
    replace: true,
  });
  await expect.poll(storedView).toEqual({ x: 100, y: 50, res });
  await expect.element(page.getByRole("option", { name: "Fixture Crossing" })).toBeVisible();
  expect(searchBox.mock.lastCall?.[0].entries).toBe(before?.[0].entries);
});

test("on a phone the result list pushes the Filters button down instead of lying over it", async () => {
  await page.viewport(390, 844);
  await open("/fixture-land?x=0&y=0&res=2");
  const filters = page.getByRole("button", { name: en.filters.heading });
  await expect.element(filters).toBeVisible();
  await searchField().fill("crossing");
  const list = page.getByRole("listbox", { name: en.search.results });
  await expect.element(list).toBeVisible();
  const top = filters.element().getBoundingClientRect().top;
  expect(top).toBeGreaterThanOrEqual(list.element().getBoundingClientRect().bottom);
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
  const option = list.getByRole("option", { name: "Fixture Crossing" });
  await expect.element(option).toBeVisible();
  // The list keeps three rows of room, overlapping the legend, rather than clipping its option.
  const box = list.element().getBoundingClientRect();
  const row = option.element().getBoundingClientRect();
  expect(row.top).toBeGreaterThanOrEqual(box.top);
  expect(row.bottom).toBeLessThanOrEqual(box.bottom);
});

test("search sits at its stage position from 64 rem and follows the region name on a phone", async () => {
  await page.viewport(1024, 800);
  await open("/fixture-land?x=0&y=0&res=2");
  await expect.element(searchField()).toBeVisible();
  const field = searchField().element();
  const heading = page.getByRole("heading", { level: 2, name: "Fixture Land" }).element();
  const legend = page.getByRole("region", { name: en.filters.heading }).element();
  expect(heading.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(field.compareDocumentPosition(legend) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  const desktop = field.getBoundingClientRect();
  expect(Math.abs(desktop.x - 59.2)).toBeLessThanOrEqual(2);
  expect(desktop.y).toBe(68);
  expect(desktop.width).toBe(448);
  expect(desktop.height).toBe(50);

  await page.viewport(390, 844);
  const filters = page.getByRole("button", { name: en.filters.heading });
  await expect.element(filters).toBeVisible();
  const phone = field.getBoundingClientRect();
  expect(phone.x).toBe(10);
  expect(phone.top).toBeGreaterThan(heading.getBoundingClientRect().bottom);
  expect(phone.bottom).toBeLessThan(filters.element().getBoundingClientRect().top);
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
  await quiet();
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
  await wait(100);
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
  await chooseCrossing();
  await expect.poll(sel).toBe(CROSSING);
  await expect.poll(() => location.search.startsWith("?x=8100&y=0&")).toBe(true);
  // the middle of the map is not under a panel
  const box = map().element().getBoundingClientRect();
  const middle = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
  expect(map().element().contains(middle)).toBe(true);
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
// Whether a pin draws in the map where no panel covers it, from the camera in the URL.
const inOpenMap = (x: number, y: number): boolean => {
  const box = map().element().getBoundingClientRect();
  const res = viewParam("res");
  const left = box.left + box.width / 2 + (x - viewParam("x")) / res;
  const top = box.top + box.height / 2 - (y - viewParam("y")) / res;
  return map().element().contains(document.elementFromPoint(left, top));
};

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

test("a stepped-to pin comes into the open map at the place-name zoom from farther out", async () => {
  serve(BIG_LAND);
  await open("/fixture-land?x=0&y=0&res=8");
  const next = page.getByRole("button", {
    name: fill(en.cycler.next, { name: "Signpost", id: "RoadSign" }),
  });
  await next.click();
  await expect.poll(sel).not.toBe(null);
  await expect.poll(() => viewParam("res")).toBe(1);
  const [x, y] = sel() === MILL ? [-100, 150] : [100, 50];
  expect(inOpenMap(x, y)).toBe(true);
});

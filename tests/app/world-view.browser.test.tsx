/// <reference types="@vitest/browser-playwright" />
import { createAgent } from "@ui-sdk/react/agent";
import { Schema } from "effect";
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { completionKeys } from "../../src/data/completion.ts";
import { FeaturesFile, QuestIndex } from "../../src/data/schema.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { fill, manifestOf, NO_ARTWORK, recordImages, requestedUrls, serve } from "../browser.ts";
import { featureJson } from "../builders.ts";
import { field, openApp, restoreUrl, saveUrl } from "../open-app.ts";
import { saveSource } from "../saves/folder-stub.ts";
import { clearSaves, storeSave } from "../saves/save-fixture.ts";
import { resultOption } from "../search-box.tsx";
import { Q1, index, strings } from "../quests/data.ts";

const agent = createAgent({ allow: () => true });
const art = (stem: string) =>
  [1, 2, 3].map((ratio) => `data/ui/${stem}.${String(ratio).repeat(16)}.svg`);
const hub = (
  name: string,
  region: string,
  nameStringId: string | undefined,
  x: number,
  more: object = {},
) => ({
  hub: name,
  region,
  ...(nameStringId === undefined ? {} : { nameStringId }),
  rest: { files: art(`world-${name}-rest`), box: [x, 0, 100, 80] },
  label: { box: [x + 90, 20, 300, 40], align: "left", size: 26 },
  ...more,
});
const TOTALS = { totals: { places: 3, quests: index.quests.length } };
const WORLD = {
  source: {
    bundle: "startup.bundle",
    depotPath: "gameplay/gui_new/swf/worldmap/panel_worldmap.redswf",
    recordIndex: 0,
    contentHash: "0123456789abcdef",
  },
  view: [-200, 0, 400, 80],
  backdrop: { files: art("world-backdrop"), box: [-400, -300, 800, 600] },
  edge: { files: art("world-edge"), box: [-400, -300, 800, 600] },
  hubs: [
    // An extractor before 2026-12-09 wrote the active frame too; the page reads past it.
    hub("fixture_land", "fixture-land", "9000000", -200, {
      hover: { files: art("world-fixture_land-hover"), box: [-200, 0, 100, 80] },
      ...TOTALS,
    }),
    // The game opens this hub's map at a set place, and names it from its right. Its icon's box
    // overlaps the one above, as Novigrad's and Velen's do.
    hub("fixture_coast", "fixture-land", "9000001", -200, {
      rest: { files: art("world-fixture_coast-rest"), box: [-200, 70, 100, 80] },
      camera: { x: 1263.4, y: -421.1, res: 0.49 },
      label: { box: [-300, 105, 100, 30], align: "right", size: 26 },
      ...TOTALS,
    }),
    // Its region is not in the build: the game hides such a hub.
    hub("bob", "toussaint", undefined, 100),
  ],
};
const PLACES = [
  featureJson("sign-a", "RoadSign"),
  featureJson("sign-b", "RoadSign"),
  featureJson("door", "Entrance"),
];
const FILES: Readonly<Record<string, unknown>> = {
  "/atlas.json": {
    schemaVersion: 1,
    gameBuild: "0.0.0.1",
    regions: [
      {
        id: "fixture-land",
        manifest: "data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json",
        nameStringIds: ["9000000"],
      },
      {
        id: "outdoor-only",
        manifest: "data/regions/outdoor-only/manifest.bbbbbbbbbbbbbbbb.json",
        nameStringIds: [],
      },
    ],
    locales: [{ tag: "en", table: "en", strings: "data/strings/en.cccccccccccccccc.json" }],
    coverage: "data/coverage.dddddddddddddddd.json",
    legend: "data/legend.eeeeeeeeeeeeeeee.json",
    worldView: "data/world-view.ffffffffffffffff.json",
  },
  "/data/strings/en.cccccccccccccccc.json": {
    locale: "en",
    strings: { "9000000": "Fixture Land", "9000001": "Fixture Coast" },
  },
  "/data/world-view.ffffffffffffffff.json": WORLD,
  "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json": {
    ...manifestOf("fixture-land", NO_ARTWORK),
    files: {
      features: "features.0000000000000000.json",
      quests: "quests.0123456789abcdef.json",
    },
  },
  "/data/regions/fixture-land/features.0000000000000000.json": {
    region: "fixture-land",
    features: PLACES,
  },
  "/data/regions/fixture-land/quests.0123456789abcdef.json": Schema.encodeSync(QuestIndex)(index),
};
const FOUND = { manual: { source: "manual", state: "found" } };

const openHome = async (files = FILES, status: Readonly<Record<string, number>> = {}) => {
  const requests = serve(files, status);
  await openApp("/");
  return requests;
};

const regions = () => page.getByRole("navigation", { name: en.home.regions });
const cardOf = (name: string) => page.getByLabelText(fill(en.home.card.label, { name }));
beforeEach(async () => {
  saveUrl();
  recordImages();
  localStorage.removeItem("atlas.progress");
  await page.viewport(1920, 1080);
});
afterEach(async () => {
  vi.restoreAllMocks();
  restoreUrl();
  localStorage.removeItem("atlas.progress");
  await page.viewport(414, 896);
});

const COAST = "/fixture-land?x=1263.4&y=-421.1&res=0.49";

test("the region menu marks a shared map once and keeps both destinations", async () => {
  serve(FILES);
  await openApp(COAST);
  await page
    .getByRole("button", { name: fill(en.region.switch, { name: "Fixture Land" }) })
    .click();
  const menu = page.getByRole("menu");
  await expect
    .element(menu.getByRole("menuitem", { name: /Fixture Coast/ }).last())
    .toHaveAttribute("href", COAST);
  expect(menu.element().querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  expect(
    [...menu.element().querySelectorAll("svg")].filter((icon) =>
      icon.checkVisibility({ visibilityProperty: true, opacityProperty: true }),
    ),
  ).toHaveLength(1);
  await expect
    .element(menu.getByRole("menuitem", { name: /^Fixture Land/ }))
    .toHaveAttribute("href", "/fixture-land");
});

test("the world view links each hub by name and accepts taps across each link", async () => {
  await openHome();
  await expect.element(regions().getByRole("link", { name: "Fixture Coast" })).toBeVisible();
  const links = [...regions().element().querySelectorAll("a")].map((link) => [
    link.textContent,
    link.getAttribute("href"),
  ]);
  expect(links).toEqual([
    ["outdoor-only", "/outdoor-only"],
    ["Fixture Land", "/fixture-land"],
    ["Fixture Coast", COAST],
  ]);
  await expect
    .element(page.getByRole("list", { name: en.home.otherRegions }).getByRole("link"))
    .toHaveTextContent("outdoor-only");
  await expect.element(page.getByRole("heading", { name: en.home.otherRegions })).toBeVisible();
  await expect.element(page.getByText(en.home.otherRegionsNote)).toBeVisible();
  await expect.element(page.getByText(en.home.intro)).toBeVisible();
  // One picture per hub: the hover is CSS, and an old file's hover picture is never asked for.
  expect(document.querySelectorAll("nav[aria-label] a img")).toHaveLength(2);
  expect(document.querySelector('img[src*="hover"]')).toBeNull();
  const hubs = regions().element().querySelectorAll("[data-hub]");
  expect(hubs).toHaveLength(2);
  for (const link of hubs) {
    const { left, right, top, bottom } = link.getBoundingClientRect();
    for (const x of [left + 2, (left + right) / 2, right - 2])
      for (const y of [top + 2, (top + bottom) / 2, bottom - 2])
        expect(link.contains(document.elementFromPoint(x, y))).toBe(true);
  }
});

test("keyboard focus on a hub opens its card, and Escape closes it without moving focus", async () => {
  await openHome();
  const land = regions().getByRole("link", { name: "Fixture Land" });
  await expect.element(land).toBeVisible();
  for (
    let presses = 0;
    presses < 8 && document.activeElement?.textContent !== "Fixture Land";
    presses++
  ) {
    await userEvent.keyboard("{Tab}");
  }
  expect(document.activeElement?.textContent).toBe("Fixture Land");
  const card = cardOf("Fixture Land");
  await expect.element(card).toBeVisible();
  await expect
    .poll(() => card.element().textContent)
    .toContain(fill(en.home.card.shared, { names: "Fixture Coast" }));
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => card.query()).toBeNull();
  expect(document.activeElement?.textContent).toBe("Fixture Land");
}, 30_000);

test("pausing on a hub opens a card with its map's counts and found progress", async () => {
  localStorage.setItem(
    "atlas.progress",
    JSON.stringify({
      version: 1,
      entries: { "feature:fixture-land/RoadSign/sign-a": FOUND, [`quest:${Q1}`]: FOUND },
    }),
  );
  await openHome();
  const coast = regions().getByRole("link", { name: "Fixture Coast" });
  await expect.element(coast).toBeVisible();
  expect(cardOf("Fixture Coast").query()).toBeNull();
  await userEvent.hover(coast);
  const card = cardOf("Fixture Coast");
  await expect.element(card).toBeVisible();
  const places = fill(en.progress.foundDescription, { found: "1", total: "3" });
  const quests = fill(en.progress.foundDescription, {
    found: "1",
    total: String(index.quests.length),
  });
  const text = () => card.element().textContent;
  await expect.poll(text).toContain(places);
  expect(text()).toContain(quests);
  expect(text()).toContain(fill(en.home.card.shared, { names: "Fixture Land" }));
  // Announced: assistive technology hears the counts without reaching the card.
  await expect
    .element(page.getByRole("status"))
    .toHaveTextContent(fill(en.home.card.announcement, { name: "Fixture Coast", places, quests }));
  // The pointer passes through it.
  const box = card.element().getBoundingClientRect();
  const middle = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
  expect(card.element().contains(middle)).toBe(false);
});

const HOVER_MANIFEST = "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json";

test("the world view uses its totals and warms just one manifest for hubs sharing a region", async () => {
  const spy = await openHome();
  const land = regions().getByRole("link", { name: "Fixture Land" });
  await expect.element(land).toBeVisible();
  expect(requestedUrls(spy).filter((url) => url.includes("/regions/"))).toEqual([]);
  await userEvent.hover(land);
  const card = cardOf("Fixture Land");
  await expect.element(card).toBeVisible();
  const places = `${en.home.card.places}${PLACES.length}`;
  const quests = `${en.home.card.quests}${index.quests.length}`;
  expect(card.element().textContent).toContain(places);
  expect(card.element().textContent).toContain(quests);
  await userEvent.hover(regions().getByRole("link", { name: "Fixture Coast" }));
  await expect.element(cardOf("Fixture Coast")).toBeVisible();
  // Opening the next hub's card closes the last one at once.
  expect(cardOf("Fixture Land").query()).toBeNull();
  await expect
    .poll(() => requestedUrls(spy).filter((url) => url.includes("/regions/")))
    .toEqual([HOVER_MANIFEST]);
});

test("a world view without totals counts from the region's files", async () => {
  serve({
    ...FILES,
    "/data/world-view.ffffffffffffffff.json": {
      ...WORLD,
      // An extract before 2026-12-10; JSON leaves the undefined field out.
      hubs: WORLD.hubs.map((hub) => ({ ...hub, totals: undefined })),
    },
  });
  await openApp("/");
  const land = regions().getByRole("link", { name: "Fixture Land" });
  await expect.element(land).toBeVisible();
  await userEvent.hover(land);
  const card = cardOf("Fixture Land");
  await expect
    .poll(() => card.element().textContent)
    .toContain(`${en.home.card.places}${PLACES.length}`);
  expect(card.element().textContent).toContain(`${en.home.card.quests}${index.quests.length}`);
});

const expectHubNames = () => {
  const names = agent
    .snapshot()
    .filter((entry) => !entry.offPage && entry.actions.includes("press"))
    .map((entry) => entry.label ?? "");
  expect(names).toEqual(expect.arrayContaining(["Fixture Land", "Fixture Coast", "outdoor-only"]));
  expect(new Set(names).size).toBe(names.length);
};

test("an agent opens a region from the world view by its hub's name, and reads its card", async () => {
  await openHome();
  await expect.element(regions().getByRole("link", { name: "Fixture Coast" })).toBeVisible();
  expectHubNames();
  const opened = await agent.act({
    steps: [{ ref: "Fixture Coast", action: "setOpen", args: [true] }],
  });
  expect(opened.ok, opened.error?.message).toBe(true);
  await expect
    .poll(
      () =>
        agent.snapshot().find((entry) => entry.label === "Fixture Coast" && entry.open === true)
          ?.text,
    )
    .toEqual([expect.stringContaining(en.home.card.places)]);
  const result = await agent.act({ steps: [{ ref: "Fixture Coast", action: "press" }] });
  expect(result.ok, result.error?.message).toBe(true);
  // The region page then holds the camera to its bounds; the link's own camera is checked above.
  await expect.poll(() => location.pathname).toBe("/fixture-land");
});

test.each([
  [390, 844],
  [360, 800],
])("at %i × %i the phone list names every region once", async (width, height) => {
  await page.viewport(width, height);
  await openHome(COMPLETED);
  const list = page.getByRole("list", { name: en.home.allRegions });
  await expect.element(list.getByRole("link", { name: "Fixture Coast" })).toBeVisible();
  expect(
    [...list.element().querySelectorAll("a")].map((link) => [
      link.textContent,
      link.getAttribute("href"),
    ]),
  ).toEqual([
    ["Fixture Land", "/fixture-land"],
    ["Fixture Coast", COAST],
    ["outdoor-only", "/outdoor-only"],
  ]);
  expect(page.getByRole("list", { name: en.home.otherRegions }).query()).toBeNull();
  // The map's own links are for the pointer; the list is what assistive technology and agents get.
  // Besides the attribution's links, which end the scrolling list.
  const hubs = regions()
    .getByRole("link")
    .all()
    .filter((link) => link.element().closest("footer") === null);
  expect(hubs).toHaveLength(3);
  expectHubNames();
  const result = await agent.act({ steps: [{ ref: "Fixture Coast", action: "press" }] });
  expect(result.ok, result.error?.message).toBe(true);
  // The region page then holds the camera to its bounds; the link's own camera is checked above.
  await expect.poll(() => location.pathname).toBe("/fixture-land");
});

test("on a phone the region list ends with the attribution, after the last region", async () => {
  await page.viewport(390, 640);
  await openHome();
  const list = page.getByRole("list", { name: en.home.allRegions });
  await expect.element(list.getByRole("link", { name: "outdoor-only" })).toBeInTheDocument();
  // The list ends with the attribution; the window's fixed one hides.
  const notice = document.querySelector("[data-world-list]");
  if (notice === null) throw new Error("no attribution at the end of the list");
  const last = list.getByRole("link", { name: "outdoor-only" }).element();
  expect(last.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(page.getByRole("contentinfo").query()).toBeNull();
});

// The extractor's own files for FILES' region: the totals for the first load, the keys behind them.
const GROUPS = completionKeys({
  features: Schema.decodeSync(FeaturesFile)({ region: "fixture-land", features: PLACES }).features,
  featured: undefined,
  quests: index,
  merchants: undefined,
});
const KEYS_URL = "/data/completion-keys.1111111111111111.json";
const COMPLETED: Readonly<Record<string, unknown>> = {
  ...FILES,
  "/atlas.json": {
    ...(FILES["/atlas.json"] as object),
    completion: "data/completion.2222222222222222.json",
    completionKeys: KEYS_URL.slice(1),
  },
  "/data/completion.2222222222222222.json": {
    regions: [
      {
        region: "fixture-land",
        groups: GROUPS.map(({ group, keys }) => ({ group, total: keys.length })),
      },
    ],
  },
  [KEYS_URL]: { regions: [{ region: "fixture-land", groups: GROUPS }] },
};
const TOTAL = PLACES.length + index.quests.length;
const meter = (name: string) => page.getByRole("meter", { name });
const valueOf = (name: string) => () =>
  meter(name).query()?.querySelector('[data-slot="meter-value"]')?.textContent;
const figure = (found: number) =>
  fill(en.completion.figure, {
    found,
    total: TOTAL,
    percent: `${Math.floor((found / TOTAL) * 100)}%`,
  });
// Another tab marks a place: the page hears the storage event, as it does for a mark of its own.
const markInAnotherTab = (key: string) => {
  const value = JSON.stringify({ version: 1, entries: { [key]: FOUND } });
  localStorage.setItem("atlas.progress", value);
  dispatchEvent(new StorageEvent("storage", { key: "atlas.progress", newValue: value }));
};

test("the start page shows the game's completion and each region's in its card, with no pin file or keys", async () => {
  const spy = await openHome(COMPLETED);
  const game = meter(en.completion.gameMeter);
  await expect.poll(valueOf(en.completion.gameMeter)).toBe(figure(0));
  await expect
    .element(game)
    .toHaveAttribute(
      "aria-valuetext",
      fill(en.completion.value_other, { found: 0, total: TOTAL, percent: "0%" }),
    );
  await userEvent.hover(regions().getByRole("link", { name: "Fixture Coast" }));
  await expect.element(cardOf("Fixture Coast")).toBeVisible();
  await expect
    .poll(valueOf(fill(en.completion.regionMeter, { name: "Fixture Coast" })))
    .toBe(figure(0));
  // The counts come from the completion file, not the world view's older totals.
  expect(cardOf("Fixture Coast").element().textContent).toContain(
    `${en.home.card.places}${PLACES.length}`,
  );
  await expect.element(page.getByRole("status")).toHaveTextContent(
    fill(en.home.card.announcementCompletion, {
      name: "Fixture Coast",
      places: PLACES.length,
      quests: index.quests.length,
      completion: "0%",
    }),
  );
  // A region the totals do not name shows no figure in the Other regions list.
  expect(meter(fill(en.completion.regionMeter, { name: "outdoor-only" })).query()).toBeNull();
  await expect
    .poll(() => requestedUrls(spy).filter((url) => url.includes("/regions/") || url === KEYS_URL))
    .toEqual([HOVER_MANIFEST]);
});

test("the world card announces an unread journal and counts only readable places", async () => {
  onTestFinished(clearSaves);
  await storeSave(
    saveSource(
      { entries: { "feature:fixture-land/RoadSign/sign-a": "discovered" } },
      { unread: [{ part: "journal", reason: "damaged" }] },
    ),
  );
  await openHome(COMPLETED);
  await userEvent.hover(regions().getByRole("link", { name: "Fixture Coast" }));
  await expect
    .element(page.getByRole("status"))
    .toHaveTextContent(
      "Fixture Coast: places 1 of 3 found, quests Progress unknown, completion 33%",
    );
  await expect
    .poll(valueOf(en.completion.gameMeter))
    .toBe(fill(en.completion.figure, { found: 1, total: 3, percent: "33%" }));
});

test("the world card announces unknown progress when every counted part is unread", async () => {
  onTestFinished(clearSaves);
  await storeSave(
    saveSource(
      { untracked: [], unreadContainers: [] },
      {
        unread: [
          { part: "mapPins", reason: "damaged" },
          { part: "journal", reason: "damaged" },
        ],
      },
    ),
  );
  await openHome(COMPLETED);
  await userEvent.hover(regions().getByRole("link", { name: "Fixture Coast" }));
  await expect.element(cardOf("Fixture Coast")).toBeVisible();
  await expect
    .element(page.getByRole("status"))
    .toHaveTextContent("Fixture Coast · Save progress unknown");
  expect(meter(en.completion.gameMeter).query()).toBeNull();
  await expect.element(cardOf("Fixture Coast").getByText(en.save.unknownProgress)).toBeVisible();
});

test("a place marked found raises the world view's figures, from the keys file alone", async () => {
  const spy = await openHome(COMPLETED);
  await expect.poll(valueOf(en.completion.gameMeter)).toBe(figure(0));
  markInAnotherTab("feature:fixture-land/RoadSign/sign-a");
  await expect.poll(valueOf(en.completion.gameMeter)).toBe(figure(1));
  await userEvent.hover(regions().getByRole("link", { name: "Fixture Land" }));
  const card = cardOf("Fixture Land");
  await expect.element(card).toBeVisible();
  await expect
    .poll(() => card.element().textContent)
    .toContain(fill(en.progress.foundDescription, { found: "1", total: String(PLACES.length) }));
  await expect
    .poll(valueOf(fill(en.completion.regionMeter, { name: "Fixture Land" })))
    .toBe(figure(1));
  const urls = requestedUrls(spy);
  expect(urls.filter((url) => url === KEYS_URL)).toHaveLength(1);
  await expect
    .poll(() => requestedUrls(spy).filter((url) => url.includes("/regions/")))
    .toEqual([HOVER_MANIFEST]);
});

test("on a phone each region in the list shows its completion, which a mark raises", async () => {
  await page.viewport(390, 844);
  await openHome(COMPLETED);
  const coast = valueOf(fill(en.completion.regionMeter, { name: "Fixture Coast" }));
  await expect.poll(coast).toBe(figure(0));
  await expect.element(meter(en.completion.gameMeter)).toBeVisible();
  markInAnotherTab(`quest:${Q1}`);
  await expect.poll(coast).toBe(figure(1));
  await expect.poll(valueOf(en.completion.gameMeter)).toBe(figure(1));
  // The figure sits outside the link, so the region's name stays the link's name for agents.
  await expect
    .element(
      page
        .getByRole("list", { name: en.home.allRegions })
        .getByRole("link", { name: "Fixture Coast", exact: true }),
    )
    .toBeVisible();
});

test("when the keys file fails, a player with marks sees the totals alone, never a found count of 0", async () => {
  const spy = await openHome(COMPLETED, { [KEYS_URL]: 404 });
  await expect.poll(valueOf(en.completion.gameMeter)).toBe(figure(0));
  markInAnotherTab("feature:fixture-land/RoadSign/sign-a");
  const totalOnly = fill(en.completion.totalOnly_other, { total: TOTAL });
  // The game's line; the hidden phone list repeats it per region.
  await expect.element(page.getByText(totalOnly).first()).toBeVisible();
  // No meter: an empty bar or "0 / 4 · 0%" would say nothing is found.
  expect(meter(en.completion.gameMeter).query()).toBeNull();
  await userEvent.hover(regions().getByRole("link", { name: "Fixture Land" }));
  const card = cardOf("Fixture Land");
  await expect.element(card).toBeVisible();
  expect(card.element().textContent).toContain(`${en.home.card.places}${PLACES.length}`);
  expect(card.element().textContent).toContain(totalOnly);
  expect(meter(fill(en.completion.regionMeter, { name: "Fixture Land" })).query()).toBeNull();
  await expect.element(page.getByRole("status")).toHaveTextContent(
    fill(en.home.card.announcementCompletion, {
      name: "Fixture Land",
      places: PLACES.length,
      quests: index.quests.length,
      completion: totalOnly,
    }),
  );
  await expect
    .poll(() => requestedUrls(spy).filter((url) => url.includes("/regions/")))
    .toEqual([HOVER_MANIFEST]);
});

test("when the totals file fails, the start page counts from the world view as without the files", async () => {
  const spy = await openHome(COMPLETED, { "/data/completion.2222222222222222.json": 404 });
  await userEvent.hover(regions().getByRole("link", { name: "Fixture Land" }));
  const card = cardOf("Fixture Land");
  await expect.element(card).toBeVisible();
  // The world view's own totals: 3 places, whatever the completion file would have said.
  await expect
    .poll(() => card.element().textContent)
    .toContain(`${en.home.card.places}${TOTALS.totals.places}`);
  expect(page.getByRole("meter").query()).toBeNull();
  expect(requestedUrls(spy).filter((url) => url === KEYS_URL)).toEqual([]);
});

test("without a world view the home page lists the regions", async () => {
  await openHome(FILES, { "/data/world-view.ffffffffffffffff.json": 404 });
  await expect.element(page.getByRole("link", { name: "outdoor-only" })).toBeVisible();
  await expect.element(page.getByText(en.home.intro)).toBeVisible();
  expect(page.getByRole("navigation", { name: en.home.regions }).query()).toBeNull();
});

const SEARCHABLE: Readonly<Record<string, unknown>> = {
  ...FILES,
  "/data/strings/en.cccccccccccccccc.json": {
    locale: "en",
    strings: {
      ...strings.strings,
      "9000000": "Fixture Land",
      "9000001": "Fixture Coast",
      "9000002": "Fixture Crossing",
    },
  },
  "/data/regions/fixture-land/features.0000000000000000.json": {
    region: "fixture-land",
    features: [
      ...PLACES,
      featureJson("crossing", "RoadSign", 100, 50, { nameStringId: "9000002" }),
    ],
  },
};

test("the world view's search finds a place in a region and opens that region at it, selected", async () => {
  await openHome(SEARCHABLE);
  await field().fill("crossing");
  await resultOption("Fixture Crossing").click();
  await expect.poll(() => location.pathname).toBe("/fixture-land");
  expect(Object.fromEntries(new URLSearchParams(location.search))).toEqual({
    sel: "fixture-land/RoadSign/crossing",
    x: "100",
    y: "50",
    res: "0.5",
  });
});

test("an agent opens a region from the world view's search by the region's name", async () => {
  await openHome(SEARCHABLE);
  await expect.element(field()).toBeVisible();
  const result = await agent.act({
    steps: [{ ref: en.search.label, action: "setValue", args: ["Fixture Land"] }],
  });
  expect(result.ok, result.error?.message).toBe(true);
  await expect.poll(() => location.pathname).toBe("/fixture-land");
  expect(new URLSearchParams(location.search).get("sel")).toBeNull();
});

test("choosing a quest in the world view opens its region and journal in play order and fits the map", async () => {
  // The graph plays the orchard before the notice, whatever the journal lists first.
  const played = Schema.encodeSync(QuestIndex)({
    ...index,
    quests: index.quests.map((quest) =>
      quest.id !== Q1
        ? quest
        : {
            ...quest,
            objectives: quest.objectives.map((objective, order) => ({
              ...objective,
              playOrder: order === 0 ? 1 : order === 1 ? 0 : order,
            })),
          },
    ),
  });
  serve({ ...SEARCHABLE, "/data/regions/fixture-land/quests.0123456789abcdef.json": played });
  await openApp("/");
  await field().fill("errand");
  await resultOption("The Fixture Errand").click();
  await expect.poll(() => new URLSearchParams(location.search).get("quest")).toBe(Q1);
  expect(location.pathname).toBe("/fixture-land");
  const journal = page.getByRole("region", { name: en.quests.heading });
  await expect.element(journal.getByRole("heading", { name: "The Fixture Errand" })).toBeVisible();
  expect(localStorage.getItem("atlas.leftTab")).toBe('"quests"');
  const orchard = journal.getByRole("button", { name: "Search the old orchard." });
  const notice = journal.getByRole("button", { name: "Read the notice at the crossing." });
  await expect.element(orchard).toBeVisible();
  expect(
    orchard.element().compareDocumentPosition(notice.element()) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  // The shown objectives span (60, -60) to (145, -55): the camera moves onto them.
  await expect
    .poll(() => Number(new URLSearchParams(location.search).get("x")))
    .toBeGreaterThan(50);
});

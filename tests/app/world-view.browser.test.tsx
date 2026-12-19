/// <reference types="@vitest/browser-playwright" />
import { createAgent } from "@ui-sdk/react/agent";
import { Schema } from "effect";
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { completionKeys } from "../../src/data/completion.ts";
import { FeaturesFile, QuestIndex } from "../../src/data/schema.ts";
import i18n from "../../src/i18n/i18n.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import ru from "../../src/i18n/locales/ru/ui.json" with { type: "json" };
import { fill, manifestOf, NO_ARTWORK, recordImages, requestedUrls, serve } from "../browser.ts";
import { featureJson } from "../builders.ts";
import { field, openApp, restoreUrl, saveUrl } from "../open-app.ts";
import { saveSource } from "../saves/folder-stub.ts";
import { clearSaves, storeSave } from "../saves/save-fixture.ts";
import { resultOption } from "../search-box.tsx";
import { Q1, index, strings } from "../quests/data.ts";
import { composite, hex, layersOf, parse, ratio, TRANSPARENT } from "../contrast/paint.ts";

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
const linkOf = (name: string): Element => regions().getByRole("link", { name }).element();
const cardOf = (name: string) => page.getByLabelText(fill(en.home.card.label, { name }));
const intersects = (a: DOMRect, b: DOMRect): boolean =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
// Whether a tap at each edge, corner and the middle of a hub's link, and on its label, lands on
// that link, with the link scrolled into the frame.
const tapsLand = (link: Element): ReadonlyArray<boolean> => {
  link.scrollIntoView({ block: "nearest" });
  const box = link.getBoundingClientRect();
  // 2 px in: two links that share an edge split the pixel on it.
  const xs = [box.left + 2, box.left + box.width / 2, box.right - 2];
  const ys = [box.top + 2, box.top + box.height / 2, box.bottom - 2];
  const label = link.querySelector("[data-label]")?.getBoundingClientRect();
  const points = [
    ...xs.flatMap((x) => ys.map((y) => [x, y] as const)),
    ...(label === undefined
      ? []
      : [[label.left + label.width / 2, label.top + label.height / 2] as const]),
  ];
  return points.map(([x, y]) => link.contains(document.elementFromPoint(x, y)));
};
const within = (box: DOMRect): boolean =>
  box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight;
// What the page draws for a hub: its icon's filter and scale, and its label's colour.
const look = (name: string) => {
  const link = linkOf(name);
  const icon = link.querySelector("img");
  const label = link.querySelector("[data-label]");
  return {
    icons: link.querySelectorAll("img").length,
    filter: icon === null ? "" : getComputedStyle(icon).filter,
    scale: icon === null ? "" : getComputedStyle(icon).scale,
    label: label === null ? "" : getComputedStyle(label).color,
  };
};
const LIFTED = {
  icons: 1,
  filter: "brightness(1.43)",
  scale: "none",
  label: "rgb(255, 255, 255)",
};
const RESTING = { icons: 1, filter: "none", scale: "none", label: "rgb(243, 231, 214)" };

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

test("the home page is the world view: a link per hub of a region in the build, named by its area", async () => {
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
  // A label set from its right ends at its box's right edge, left of the icon.
  const coast = linkOf("Fixture Coast");
  const label = coast.querySelector("[data-label]")?.getBoundingClientRect();
  expect(label?.right).toBeCloseTo(coast.getBoundingClientRect().left, 0);
  // One picture per hub: the hover is CSS, and an old file's hover picture is never asked for.
  expect(document.querySelectorAll("nav[aria-label] a img")).toHaveLength(2);
  expect(document.querySelector('img[src*="hover"]')).toBeNull();
});

test("a hub brightens on hover and keyboard focus, and Escape closes its card without moving focus", async () => {
  await openHome();
  const land = regions().getByRole("link", { name: "Fixture Land" });
  await expect.element(land).toBeVisible();
  await expect.poll(() => look("Fixture Land")).toEqual(RESTING);
  await userEvent.hover(land);
  await expect.poll(() => look("Fixture Land")).toEqual(LIFTED);
  await userEvent.unhover(land);
  await userEvent.hover(document.documentElement, { position: { x: 2, y: 2 } });
  await expect.poll(() => look("Fixture Land")).toEqual(RESTING);
  for (
    let presses = 0;
    presses < 8 && document.activeElement?.textContent !== "Fixture Land";
    presses++
  ) {
    await userEvent.keyboard("{Tab}");
  }
  expect(document.activeElement?.matches(":focus-visible")).toBe(true);
  await expect.poll(() => look("Fixture Land")).toEqual(LIFTED);
  // The ring goes round the icon and its label, which hangs outside the link's box.
  const link = linkOf("Fixture Land");
  const ring = getComputedStyle(link, "::after");
  expect(ring.outlineStyle).toBe("solid");
  const box = link.getBoundingClientRect();
  const label = link.querySelector("[data-label]")!.getBoundingClientRect();
  const px = (value: string) => Number.parseFloat(value);
  expect(box.left + px(ring.left)).toBeLessThanOrEqual(Math.min(box.left, label.left) + 0.5);
  expect(box.right - px(ring.right)).toBeGreaterThanOrEqual(Math.max(box.right, label.right) - 0.5);
  expect(box.top + px(ring.top)).toBeLessThanOrEqual(Math.min(box.top, label.top) + 0.5);
  expect(box.bottom - px(ring.bottom)).toBeGreaterThanOrEqual(
    Math.max(box.bottom, label.bottom) - 0.5,
  );
  expect(label.right > box.right || label.left < box.left || label.bottom > box.bottom).toBe(true);

  const card = cardOf("Fixture Land");
  await expect.element(card).toBeVisible();
  await expect
    .poll(() => card.element().textContent)
    .toContain(fill(en.home.card.shared, { names: "Fixture Coast" }));
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => card.query()).toBeNull();
  expect(document.activeElement?.textContent).toBe("Fixture Land");
}, 30_000);

test("pausing on a hub opens a card with its map's counts and found progress, beside the hub", async () => {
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
  // Clear of its own hub and of the other, inside the window, and the pointer passes through it.
  const box = card.element().getBoundingClientRect();
  for (const name of ["Fixture Coast", "Fixture Land"]) {
    const link = linkOf(name);
    for (const part of [link, ...link.querySelectorAll("img, [data-label]")]) {
      expect(intersects(box, part.getBoundingClientRect()), name).toBe(false);
    }
  }
  expect(within(box)).toBe(true);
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
  [360, 740],
  [360, 640],
  [740, 360],
  [800, 360],
  [390, 844],
  [768, 1024],
  [1024, 768],
  [1280, 800],
  [1440, 900],
  [1920, 1080],
  [1280, 600],
  [844, 390],
])(
  "at %i × %i px nothing scrolls sideways, every hub and label is in the window, and each takes its own taps",
  async (width, height) => {
    await page.viewport(width, height);
    await openHome();
    await expect.element(page.getByText(en.home.intro)).toBeVisible();
    await expect.poll(() => document.querySelectorAll("[data-hub]").length).toBe(2);
    expect(document.documentElement.scrollWidth).toBe(innerWidth);
    const nav = regions().element();
    expect(nav.scrollWidth).toBe(nav.clientWidth);
    for (const part of document.querySelectorAll("[data-hub], [data-label]")) {
      const box = part.getBoundingClientRect();
      expect(box.left, part.textContent ?? "").toBeGreaterThanOrEqual(0);
      expect(box.right, part.textContent ?? "").toBeLessThanOrEqual(innerWidth);
    }
    for (const label of document.querySelectorAll("[data-label]")) {
      expect(Number.parseFloat(getComputedStyle(label).fontSize)).toBeGreaterThanOrEqual(14);
    }
    // A tap target of at least 44 px (WCAG 2.5.5) that no other hub covers, at its edges too.
    for (const link of document.querySelectorAll("[data-hub]")) {
      const box = link.getBoundingClientRect();
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(tapsLand(link), link.getAttribute("data-hub") ?? "").not.toContain(false);
    }
    // The painting covers the frame.
    const frame = document.querySelector(".w3-world-stage")?.getBoundingClientRect();
    const painting = document.querySelector(".w3-world-painting img");
    const drawn = painting?.getBoundingClientRect();
    expect(drawn?.left).toBeLessThanOrEqual(frame?.left ?? 0);
    expect(drawn?.right).toBeGreaterThanOrEqual(frame?.right ?? 0);
    expect(drawn?.top).toBeLessThanOrEqual(frame?.top ?? 0);
    expect(drawn?.bottom).toBeGreaterThanOrEqual(frame?.bottom ?? 0);
  },
);

test("a scrolling Other regions list stops above the touch attribution", async () => {
  await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: true });
  try {
    await page.viewport(740, 360);
    const entry = FILES["/atlas.json"] as { regions: Array<unknown> };
    const extra = Array.from({ length: 6 }, (_, i) => ({
      id: `other-${i}`,
      nameStringIds: [],
      manifest: `data/regions/other-${i}/manifest.bbbbbbbbbbbbbbbb.json`,
    }));
    await openHome({
      ...FILES,
      "/atlas.json": { ...entry, regions: [...entry.regions, ...extra] },
    });
    const others = page.getByRole("list", { name: en.home.otherRegions });
    await expect.element(others).toBeVisible();
    const panel = others.element().parentElement!;
    expect(panel.scrollHeight).toBeGreaterThan(panel.clientHeight);
    const row = page.getByRole("contentinfo").element().parentElement!;
    expect(panel.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      row.getBoundingClientRect().top,
    );
  } finally {
    await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: false });
  }
});

// The stage's fit leaves room below for the two-line attribution; in a short window that can move
// a hub towards the Other regions list, which the layout then keeps it clear of.
test.each([
  [740, 360],
  [800, 360],
  [844, 390],
  [1024, 500],
  [1280, 600],
  [1366, 640],
  [1440, 700],
  [1920, 720],
])("at %i × %i no hub or label lies under the Other regions list", async (width, height) => {
  await page.viewport(width, height);
  await openHome();
  const others = page.getByRole("list", { name: en.home.otherRegions });
  await expect.element(others).toBeVisible();
  await expect.poll(() => document.querySelectorAll("[data-hub]").length).toBe(2);
  const list = others.element().parentElement!.getBoundingClientRect();
  const parts = document.querySelectorAll("[data-hub], [data-hub] img, [data-label]");
  expect(parts.length).toBeGreaterThan(2);
  for (const part of parts) {
    const box = part.getBoundingClientRect();
    expect(intersects(box, list), part.textContent ?? part.tagName).toBe(false);
    expect(box.right, part.textContent ?? part.tagName).toBeLessThanOrEqual(width);
  }
});

test.each([
  [390, 844],
  [360, 800],
])(
  "at %i × %i the phone map fits below the header and its list names every region once",
  async (width, height) => {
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
    const map = document.querySelector(".w3-world-stage")!;
    expect(map.scrollWidth).toBe(map.clientWidth);
    const game = meter(en.completion.gameMeter);
    await expect.element(game).toBeVisible();
    const frame = map.getBoundingClientRect();
    for (const part of [
      field().element(),
      page.getByText(en.home.intro).element(),
      game.element(),
    ]) {
      expect(part.getBoundingClientRect().bottom).toBeLessThanOrEqual(frame.top + 0.5);
    }
    for (const each of document.querySelectorAll("[data-hub]")) {
      const box = each.getBoundingClientRect();
      expect(box.left).toBeGreaterThanOrEqual(frame.left);
      expect(box.right).toBeLessThanOrEqual(frame.right);
      expect(box.top).toBeGreaterThanOrEqual(frame.top - 0.5);
    }
    const result = await agent.act({ steps: [{ ref: "Fixture Coast", action: "press" }] });
    expect(result.ok, result.error?.message).toBe(true);
    // The region page then holds the camera to its bounds; the link's own camera is checked above.
    await expect.poll(() => location.pathname).toBe("/fixture-land");
  },
);

test("on a phone the page scrolls as one and ends with the attribution, under the last region", async () => {
  await page.viewport(390, 640);
  await openHome();
  const list = page.getByRole("list", { name: en.home.allRegions });
  await expect.element(list.getByRole("link", { name: "outdoor-only" })).toBeInTheDocument();
  // The list ends with the attribution; the window's fixed one hides.
  const notice = document.querySelector("[data-world-list]");
  if (notice === null) throw new Error("no attribution at the end of the list");
  expect(getComputedStyle(notice).position).not.toBe("fixed");
  const last = list.getByRole("link", { name: "outdoor-only" }).element();
  expect(notice.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    last.getBoundingClientRect().bottom,
  );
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

test("the desktop stage stays put when the hint font loads in either language", async () => {
  await openHome(COMPLETED);
  await expect.element(meter(en.completion.gameMeter)).toBeVisible();
  const stage = document.querySelector(".w3-world-stage")!;
  try {
    for (const [locale, labels] of [
      ["en", en],
      ["ru", ru],
    ] as const) {
      await i18n.changeLanguage(locale);
      const intro = page.getByText(labels.home.intro);
      await expect.element(intro).toBeVisible();
      const hint = intro.element() as HTMLElement;
      hint.lang = locale;
      for (const [width, height] of [
        [1280, 600],
        [1440, 900],
      ] as const) {
        await page.viewport(width, height);
        const style = getComputedStyle(hint);
        await document.fonts.load(`${style.fontSize} ${style.fontFamily}`, labels.home.intro);
        const top = stage.getBoundingClientRect().top;
        // Drop the webfont to reproduce the first paint even when the browser has cached it.
        hint.style.fontFamily = getComputedStyle(hint).fontFamily.split(",").slice(1).join(",");
        await document.fonts.load(`${style.fontSize} ${style.fontFamily}`, labels.home.intro);
        expect(stage.getBoundingClientRect().top, `${locale} at ${width}`).toBe(top);
        hint.style.removeProperty("font-family");
      }
    }
  } finally {
    await i18n.changeLanguage("en");
  }
}, 30_000);

test.each([
  [768, 1024],
  [740, 360],
  [844, 390],
  [1280, 600],
  [1280, 720],
  [1366, 768],
  [1440, 700],
  [1440, 900],
  [1536, 864],
  [1920, 1080],
  [2000, 1100],
  [2560, 1080],
  [2560, 1440],
  [3440, 1440],
])(
  "at %i × %i the painting fills the window and the header and attribution clear the world links",
  async (width, height) => {
    await page.viewport(width, height);
    // Span the full stage height like the real 7-hub world map (Skellige bottom-left, Kaer Morhen top-right).
    const tallWorld = {
      ...WORLD,
      backdrop: { files: art("world-backdrop"), box: [-1150, -750, 2300, 1500] },
      edge: { files: art("world-edge"), box: [-1165, -770, 2330, 1540] },
      hubs: [
        hub("fixture_land", "fixture-land", "9000000", 350, {
          rest: { files: art("world-fixture_land-rest"), box: [350, -400, 175, 160] },
          label: { box: [520, -410, 260, 36], align: "left", size: 26 },
          ...TOTALS,
        }),
        hub("fixture_coast", "fixture-land", "9000001", -550, {
          rest: { files: art("world-fixture_coast-rest"), box: [-550, 340, 175, 160] },
          label: { box: [-720, 400, 160, 36], align: "right", size: 26 },
          ...TOTALS,
        }),
      ],
    };
    serve({
      ...COMPLETED,
      "/data/world-view.ffffffffffffffff.json": tallWorld,
    });
    await openApp("/");
    await expect.element(regions().getByRole("link", { name: "Fixture Coast" })).toBeVisible();
    await document.fonts.ready;
    const game = meter(en.completion.gameMeter);
    await expect.element(game).toBeVisible();
    const world = document.querySelector(".w3-world")!;
    const frame = world.getBoundingClientRect();
    expect(Math.abs(frame.top)).toBeLessThanOrEqual(0.5);
    // The fitted painting and its mirrored copies, not the blurred full-bleed backdrop under them,
    // cover the window: no band beside or above the art.
    const copies = [...document.querySelectorAll("[data-world-extension] img")].map((image) =>
      image.getBoundingClientRect(),
    );
    expect(copies).toHaveLength(9);
    expect(Math.min(...copies.map(({ left }) => left))).toBeLessThanOrEqual(0.5);
    expect(Math.min(...copies.map(({ top }) => top))).toBeLessThanOrEqual(0.5);
    expect(Math.max(...copies.map(({ right }) => right))).toBeGreaterThanOrEqual(width - 0.5);
    expect(Math.max(...copies.map(({ bottom }) => bottom))).toBeGreaterThanOrEqual(height - 0.5);
    const painted = document.querySelector(".w3-world-painting")!.getBoundingClientRect();
    for (const copy of copies) {
      expect(copy.width).toBeCloseTo(painted.width, 1);
      expect(copy.height).toBeCloseTo(painted.height, 1);
    }
    const search = field().element();
    const hint = page.getByText(en.home.intro).element();
    const intro = hint.parentElement!;
    const header = [search, intro, game.element()].map((element) =>
      element.getBoundingClientRect(),
    );
    const notice = page.getByRole("contentinfo").element();
    const footer = notice.getBoundingClientRect();
    const language = page
      .getByRole("button", { name: fill(en.language.choose, { name: "English" }) })
      .element()
      .getBoundingClientRect();
    expect(footer.height).toBeGreaterThan(0);
    const others = page.getByRole("list", { name: en.home.otherRegions });
    await expect.element(others).toBeVisible();
    const hubs = document.querySelectorAll("[data-hub], [data-hub] img, [data-label]");
    expect(hubs).toHaveLength(6);
    const panel = others.element().parentElement!;
    const parts = [...hubs, panel];
    for (const part of parts) {
      const box = part.getBoundingClientRect();
      for (const overlay of header) {
        const overlap = Math.min(
          overlay.right - box.left,
          box.right - overlay.left,
          overlay.bottom - box.top,
          box.bottom - overlay.top,
        );
        expect(overlap, part.textContent ?? part.tagName).toBeLessThanOrEqual(0.5);
      }
    }
    // The glass uses the existing gutters so the tablet hint still fits on two lines.
    if (width === 768) {
      const line = Number.parseFloat(getComputedStyle(hint).lineHeight);
      expect(hint.getBoundingClientRect().height).toBeLessThanOrEqual(2 * line);
    }
    // The top-right hub rules out mirroring the search and list with the text.
    const list = panel.getBoundingClientRect();
    world.setAttribute("dir", "rtl");
    expect(intersects(intro.getBoundingClientRect(), panel.getBoundingClientRect())).toBe(false);
    expect(panel.getBoundingClientRect().x).toBe(list.x);
    expect(search.getBoundingClientRect().x).toBe(header[0]!.x);
    world.removeAttribute("dir");
    // Every hub is in the window, and neither the "Other regions" list nor another hub covers it.
    const links = [...document.querySelectorAll("[data-hub]")];
    for (const link of links) {
      const name = link.getAttribute("data-hub") ?? "";
      const parts = [link, ...link.querySelectorAll("img, [data-label]")].map((part) =>
        part.getBoundingClientRect(),
      );
      for (const box of parts) {
        expect(box.left, name).toBeGreaterThanOrEqual(0);
        expect(box.right, name).toBeLessThanOrEqual(width);
        expect(intersects(box, list), name).toBe(false);
      }
      for (const other of links) {
        if (other === link) continue;
        const box = link.getBoundingClientRect();
        const them = other.getBoundingClientRect();
        const overlap = Math.min(
          box.right - them.left,
          them.right - box.left,
          box.bottom - them.top,
          them.bottom - box.top,
        );
        expect(overlap, name).toBeLessThanOrEqual(0.5);
      }
    }
    const coast = linkOf("Fixture Coast") as HTMLElement;
    if (height <= 390) {
      expect(world.scrollHeight).toBeGreaterThan(world.clientHeight);
      coast.focus();
    }
    for (const part of parts) {
      const box = part.getBoundingClientRect();
      expect(box.bottom, part.textContent ?? part.tagName).toBeLessThanOrEqual(footer.top + 0.5);
      expect(intersects(box, footer), part.textContent ?? part.tagName).toBe(false);
      expect(intersects(box, language), part.textContent ?? part.tagName).toBe(false);
    }
    if (height <= 390) {
      await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: true });
      try {
        coast.blur();
        world.scrollTop = 0;
        coast.focus();
        const row = notice.parentElement!.getBoundingClientRect();
        expect(row.height).toBe(60);
        for (const part of parts) {
          expect(
            part.getBoundingClientRect().bottom,
            part.textContent ?? part.tagName,
          ).toBeLessThanOrEqual(row.top);
        }
      } finally {
        await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: false });
      }
    }
  },
);

// docs/ui.md section 6.16, Title and hint: a blur leaves black and white areas of the art as they
// are, so the glass is measured over both.
test.each([
  [768, 1024],
  [820, 1180],
  [1024, 768],
  [1280, 600],
  [1440, 900],
  [2000, 1100],
])(
  "at %i × %i the intro and the other regions read at 4.5:1 on their glass",
  async (width, height) => {
    await page.viewport(width, height);
    await openHome(COMPLETED);
    const game = meter(en.completion.gameMeter);
    await expect.element(game).toBeVisible();
    const others = page.getByRole("list", { name: en.home.otherRegions });
    await expect.element(others).toBeVisible();
    const texts = [
      regions().getByText(en.app.title).element(),
      page.getByText(en.home.intro).element(),
      game.getByText(en.completion.game).element(),
      game.element().querySelector(".tabular-nums")!,
      regions().getByText(en.home.otherRegions, { exact: true }).element(),
      page.getByText(en.home.otherRegionsNote).element(),
    ];
    for (const text of texts) {
      let glass: Element | null = text;
      while (glass !== null && !getComputedStyle(glass).backdropFilter.includes("blur")) {
        glass = glass.parentElement;
      }
      expect(glass, text.textContent ?? "").not.toBeNull();
      const layers = layersOf(text);
      for (const base of [hex("#000000"), hex("#ffffff")]) {
        const contrast = ratio(
          composite(layers, parse(getComputedStyle(text).color), base),
          composite(layers, TRANSPARENT, base),
        );
        expect(contrast, `${text.textContent} over ${base.r}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  },
);

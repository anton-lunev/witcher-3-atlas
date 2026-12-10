import { createAgent } from "@ui-sdk/react/agent";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { recordImages, serve } from "../browser.ts";
import { openApp, restoreUrl, saveUrl } from "../open-app.ts";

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
  hover: { files: art(`world-${name}-hover`), box: [x, 0, 100, 80] },
  label: { box: [x + 90, 20, 300, 40], align: "left", size: 26 },
  ...more,
});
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
    hub("fixture_land", "fixture-land", "9000000", -200),
    // The game opens this hub's map at a set place, and names it from its right.
    hub("fixture_coast", "fixture-land", "9000001", -50, {
      camera: { x: 1263.4, y: -421.1, res: 0.49 },
      label: { box: [-150, 85, 100, 30], align: "right", size: 26 },
    }),
    // Its region is not in the build: the game hides such a hub.
    hub("bob", "toussaint", undefined, 100),
  ],
};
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
};

const regions = () => page.getByRole("navigation", { name: en.home.regions });
// The visibility of a hub link's icon at rest and of its icon under the pointer.
const icons = (name: string): Array<string> => {
  const link = [...document.querySelectorAll("a")].find((each) => each.textContent === name);
  return [...(link?.querySelectorAll("img") ?? [])].map(
    (image) => getComputedStyle(image).visibility,
  );
};

beforeEach(async () => {
  saveUrl();
  recordImages();
  await page.viewport(1920, 1080);
});
afterEach(async () => {
  vi.restoreAllMocks();
  restoreUrl();
  await page.viewport(414, 896);
});

const COAST = "/fixture-land?x=1263.4&y=-421.1&res=0.49";

test("the home page is the world view: a link per hub of a region in the build, named by its area", async () => {
  serve(FILES);
  await openApp("/");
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
  // A label set from its right ends at its box's right edge, left of the icon.
  const coast = regions().getByRole("link", { name: "Fixture Coast" }).element();
  const label = coast.querySelector("span")?.getBoundingClientRect();
  expect(label?.right).toBeCloseTo(coast.getBoundingClientRect().left, 0);
  expect(document.querySelectorAll("nav[aria-label] a img")).toHaveLength(4);
  expect(page.getByText(en.home.intro).query()).toBeNull();
});

test("a hub shows the game's active icon under the pointer and with keyboard focus", async () => {
  serve(FILES);
  await openApp("/");
  const land = regions().getByRole("link", { name: "Fixture Land" });
  await expect.element(land).toBeVisible();
  expect(icons("Fixture Land")).toEqual(["visible", "hidden"]);
  await userEvent.hover(land);
  expect(icons("Fixture Land")).toEqual(["hidden", "visible"]);
  await userEvent.unhover(land);
  expect(icons("Fixture Land")).toEqual(["visible", "hidden"]);
  for (
    let presses = 0;
    presses < 8 && document.activeElement?.textContent !== "Fixture Land";
    presses++
  ) {
    await userEvent.keyboard("{Tab}");
  }
  expect(icons("Fixture Land")).toEqual(["hidden", "visible"]);
});

test("an agent opens a region from the world view by its hub's name", async () => {
  serve(FILES);
  await openApp("/");
  await expect.element(regions().getByRole("link", { name: "Fixture Coast" })).toBeVisible();
  const names = agent
    .snapshot()
    .filter((entry) => !entry.offPage && entry.actions.includes("press"))
    .map((entry) => entry.label ?? "");
  expect(names).toEqual(expect.arrayContaining(["Fixture Land", "Fixture Coast", "outdoor-only"]));
  expect(new Set(names).size).toBe(names.length);
  const result = await agent.act({ steps: [{ ref: "Fixture Coast", action: "press" }] });
  expect(result.ok, result.error?.message).toBe(true);
  await expect.poll(() => location.pathname + location.search).toBe(COAST);
});

test("on a phone the map scrolls, opens on the hubs, and a list under it names every region once", async () => {
  await page.viewport(390, 844);
  // Small labels: the stage keeps them 1 rem, so it outgrows the phone and scrolls.
  serve({
    ...FILES,
    "/data/world-view.ffffffffffffffff.json": {
      ...WORLD,
      hubs: WORLD.hubs.map((each) => ({ ...each, label: { ...each.label, size: 8 } })),
    },
  });
  await openApp("/");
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
  await expect.element(page.getByText(en.home.scrollCue)).toBeVisible();
  // The map's own links are for the pointer; the list is what assistive technology and agents get.
  expect(regions().getByRole("link").all()).toHaveLength(3);
  const names = agent
    .snapshot()
    .filter((entry) => !entry.offPage && entry.actions.includes("press"))
    .map((entry) => entry.label ?? "");
  expect(names.filter((name) => name === "Fixture Coast")).toHaveLength(1);
  expect(new Set(names).size).toBe(names.length);
  // Opens at the hubs' middle: the scroller is wider than the window and scrolled to them.
  const scroller = document.querySelector(".w3-world");
  expect(scroller?.scrollWidth).toBeGreaterThan(scroller?.clientWidth ?? 0);
  const hubs = [...document.querySelectorAll("[data-hub]")].map((each) =>
    each.getBoundingClientRect(),
  );
  const middle = hubs.reduce((sum, box) => sum + box.left + box.width / 2, 0) / hubs.length;
  const frame = scroller?.getBoundingClientRect();
  expect(Math.abs(middle - ((frame?.left ?? 0) + (frame?.width ?? 0) / 2))).toBeLessThan(2);
  const result = await agent.act({ steps: [{ ref: "Fixture Coast", action: "press" }] });
  expect(result.ok, result.error?.message).toBe(true);
  await expect.poll(() => location.pathname + location.search).toBe(COAST);
});

test("without a world view the home page lists the regions", async () => {
  serve(FILES, { "/data/world-view.ffffffffffffffff.json": 404 });
  await openApp("/");
  await expect.element(page.getByRole("link", { name: "outdoor-only" })).toBeVisible();
  await expect.element(page.getByText(en.home.intro)).toBeVisible();
  expect(page.getByRole("navigation", { name: en.home.regions }).query()).toBeNull();
});

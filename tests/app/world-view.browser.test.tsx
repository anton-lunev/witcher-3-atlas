import { createAgent } from "@ui-sdk/react/agent";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { recordImages, serve } from "../browser.ts";
import { openApp, restoreUrl, saveUrl } from "../open-app.ts";

const agent = createAgent({ allow: () => true });
const art = (stem: string) =>
  [1, 2, 3].map((ratio) => `data/ui/${stem}.${String(ratio).repeat(16)}.svg`);
const hub = (name: string, region: string, nameStringId: string | undefined, x: number) => ({
  hub: name,
  region,
  ...(nameStringId === undefined ? {} : { nameStringId }),
  rest: { files: art(`world-${name}-rest`), box: [x, 0, 100, 80] },
  hover: { files: art(`world-${name}-hover`), box: [x, 0, 100, 80] },
  label: { box: [x + 90, 20, 300, 40], align: "left", size: 26 },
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
    hub("fixture_coast", "fixture-land", "9000001", -50),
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

beforeEach(() => {
  saveUrl();
  recordImages();
});
afterEach(() => {
  vi.restoreAllMocks();
  restoreUrl();
});

test("the home page is the world view: a link per hub of a region in the build, named by its area", async () => {
  serve(FILES);
  await openApp("/");
  await expect.element(regions().getByRole("link", { name: "Fixture Coast" })).toBeVisible();
  const links = [...regions().element().querySelectorAll("a")].map((link) => [
    link.textContent,
    link.getAttribute("href"),
  ]);
  expect(links).toEqual([
    ["Fixture Land", "/fixture-land"],
    ["Fixture Coast", "/fixture-land"],
    ["outdoor-only", "/outdoor-only"],
  ]);
  await expect
    .element(page.getByRole("list", { name: en.home.otherRegions }).getByRole("link"))
    .toHaveTextContent("outdoor-only");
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
  await expect.poll(() => location.pathname).toBe("/fixture-land");
});

test("without a world view the home page lists the regions", async () => {
  serve(FILES, { "/data/world-view.ffffffffffffffff.json": 404 });
  await openApp("/");
  await expect.element(page.getByRole("link", { name: "outdoor-only" })).toBeVisible();
  await expect.element(page.getByText(en.home.intro)).toBeVisible();
  expect(page.getByRole("navigation", { name: en.home.regions }).query()).toBeNull();
});

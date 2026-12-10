import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import "../../src/index.css";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { expectHover, fill, manifestOf, quiet, recordImages, serve } from "../browser.ts";
import { featureJson, FIXTURE_INTERIORS } from "../builders.ts";
import {
  card,
  clickMapUntil,
  levelButton,
  map,
  openApp,
  restoreUrl,
  saveUrl,
  showing,
} from "../open-app.ts";

// Not the shared fixture: levels of 1 and 0.5 m per pixel, so the view may go down to 0.25. At 0.5 a cluster spans 20 m and the two entrances, 52 m apart, stay separate.
const FINE_LEVELS = [
  { z: 0, minX: 0, maxX: 1, minY: 0, maxY: 1, absent: [] },
  { z: 1, minX: 0, maxX: 3, minY: 0, maxY: 3, absent: [] },
];
const fineLayerOf = (kind: string) => ({
  _tag: "Available",
  kind,
  urlTemplate: `tiles/${kind}-0000000000000000/{z}/{x}/{y}.webp`,
  tileSize: 256,
  origin: { x: -256, y: 256 },
  resolutions: [1, 0.5],
  levels: FINE_LEVELS,
});
const MOUTH = "fixture-land/Entrance/fixture_cave_mouth";
const DOOR = "fixture-land/Entrance/fixture_house_door";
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
    ],
    locales: [{ tag: "en", table: "en", strings: "data/strings/en.cccccccccccccccc.json" }],
    coverage: "data/coverage.dddddddddddddddd.json",
    legend: "data/legend.eeeeeeeeeeeeeeee.json",
  },
  "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json": {
    ...manifestOf("fixture-land", [fineLayerOf("regional"), fineLayerOf("outdoor")]),
    files: {
      features: "features.0000000000000000.json",
      interiors: "interiors.9999999999999999.json",
    },
  },
  "/data/regions/fixture-land/features.0000000000000000.json": {
    region: "fixture-land",
    features: [
      featureJson("fixture_crossing", "RoadSign", 100, 50, { nameStringId: "9000001" }),
      featureJson("fixture_cave_mouth", "Entrance", -108, -100),
      featureJson("fixture_house_door", "Entrance", -100, -152, { z: 21 }),
    ],
  },
  "/data/regions/fixture-land/interiors.9999999999999999.json": {
    region: "fixture-land",
    interiors: FIXTURE_INTERIORS,
  },
  "/data/legend.eeeeeeeeeeeeeeee.json": {
    pinTypes: [
      { pinType: "Entrance", nameStringId: "9000200" },
      { pinType: "RoadSign", nameStringId: "9000201" },
    ],
    categories: [
      { id: "general" },
      { id: "exploration" },
      { id: "buffs" },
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
    },
  },
};

let images: Array<string> = [];
beforeEach(async () => {
  saveUrl();
  localStorage.clear();
  // "Go inside" draws its plan even with indoor maps off, which only stops drawing by zoom.
  localStorage.setItem("atlas.interiorsOnMap", "false");
  await page.viewport(1280, 800);
  serve(FILES);
  images = recordImages();
});
afterEach(async () => {
  vi.restoreAllMocks();
  restoreUrl();
  history.scrollRestoration = "auto";
  document.body.style.paddingBottom = "";
  await page.viewport(414, 896);
});
const param = (name: string): string | null => new URLSearchParams(location.search).get(name);
// OpenLayers caches a picture by its URL across tests, so only a picture no earlier test drew counts.
const drawn = (name: string) => images.some((src) => src.endsWith(`/${name}.webp`));
const GROUND = fill(en.interior.levelGround, { number: 1 });
const UPPER = fill(en.interior.levelAbove, { number: 2 });
const goInside = () => card().getByRole("button", { name: en.feature.goInside });
/** Opens the page and waits until the pins are drawn: the panel shows the counts once the features are there, and the layers draw a frame later. */
const open = async (url: string) => {
  const opened = await openApp(url);
  await expect.element(showing(3, 3)).toBeVisible();
  await quiet();
  return opened;
};

test("with indoor maps off a URL with a floor draws that level, and the picker replaces it in the URL", async () => {
  await open("/fixture-land?x=-100&y=-150&res=0.5&floor=house.2");
  await expect.element(levelButton(UPPER)).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => drawn("fixture_house_2")).toBe(true);
  expect(drawn("fixture_cave")).toBe(false);
  expect(param("sel")).toBeNull();
  const entries = history.length;
  await expectHover(levelButton(GROUND));
  await levelButton(GROUND).click();
  await expect.poll(() => param("floor")).toBe("house.1");
  await expect.element(levelButton(GROUND)).toHaveAttribute("aria-pressed", "true");
  expect(history.length).toBe(entries);
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
});

test("Go inside zooms to the house, draws its floor and keeps the door selected", async () => {
  await open(`/fixture-land?x=0&y=0&res=1&sel=${DOOR}`);
  await expect.element(levelButton(GROUND)).not.toBeInTheDocument();
  const entries = history.length;
  await expectHover(goInside());
  expect(goInside().element().hasAttribute("aria-haspopup")).toBe(false);
  await goInside().click();
  await expect.poll(() => param("floor")).toBe("house.1");
  expect(param("sel")).toBe(DOOR);
  await expect.poll(() => Number(param("res"))).toBeLessThanOrEqual(0.5);
  // In the part of the map the panels leave open, a few metres off the view's centre.
  await expect
    .poll(() => Math.hypot(Number(param("x")) + 100, Number(param("y")) + 150))
    .toBeLessThan(30);
  await expect.element(levelButton(GROUND)).toHaveAttribute("aria-pressed", "true");
  await expect.element(card()).toBeVisible();
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  expect(history.length).toBe(entries);
});

test("a click on an entrance pin goes inside its cave and selects the entrance", async () => {
  await open("/fixture-land?x=-108&y=-100&res=0.5");
  await clickMapUntil(() => param("floor") === "cave.t");
  expect(param("sel")).toBe(MOUTH);
  // The cave has one level, so no picker.
  await expect
    .element(page.getByRole("group", { name: en.interior.levels }))
    .not.toBeInTheDocument();
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
});

test("Enter on the map goes inside the selected entrance's floor", async () => {
  await open(`/fixture-land?x=-100&y=-152&res=1&sel=${DOOR}`);
  map().element().focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => param("floor")).toBe("house.1");
  expect(param("sel")).toBe(DOOR);
  await expect.element(levelButton(GROUND)).toBeVisible();
});

test("each level button names its floor in words, also as its tooltip", async () => {
  await open("/fixture-land?x=-100&y=-150&res=0.5&floor=house.2");
  await expect.element(levelButton(UPPER)).toBeVisible();
  await levelButton(UPPER).hover();
  await expect.element(levelButton(UPPER)).toHaveAttribute("title", UPPER);
});

test("a pointer over a plan shows no preview and a click there selects and opens nothing", async () => {
  await open("/fixture-land?x=-80&y=-100&res=0.5");
  await map().hover();
  await quiet();
  await expect.element(page.getByRole("figure")).not.toBeInTheDocument();
  await map().click();
  await quiet();
  expect([param("floor"), param("sel")]).toEqual([null, null]);
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
});

test("with indoor maps off, panning off a plan gone inside leaves it once nothing is selected", async () => {
  const { router } = await open("/fixture-land?x=-100&y=-150&res=0.5&floor=house.1");
  await expect.element(levelButton(GROUND)).toBeVisible();
  await router.navigate({
    to: "/$region",
    params: { region: "fixture-land" },
    search: (prev) => ({ ...prev, x: 100, y: 50 }),
    replace: true,
  });
  await expect.poll(() => param("floor")).toBeNull();
  await expect.element(levelButton(GROUND)).not.toBeInTheDocument();
});

test("on a phone a step to another page starts at the top, and Back puts the region's scroll back", async () => {
  await page.viewport(390, 844);
  await openApp(`/fixture-land?x=-80&y=-100&res=0.5&sel=${DOOR}`);
  await expect.element(card()).toBeVisible();
  await expect.poll(() => scrollY).toBeGreaterThan(0);
  await quiet();
  const scrolled = scrollY;

  // Room below About lets the window stay scrolled if the router leaves it there.
  document.body.style.paddingBottom = "1000px";
  await page.getByRole("link", { name: en.nav.about }).click();
  await expect.poll(() => location.pathname).toBe("/about");
  await quiet();
  expect(scrollY).toBe(0);

  history.back();
  await expect.element(card()).toBeVisible();
  await quiet();
  expect(scrollY).toBe(scrolled);
});

test("on a phone the level picker's buttons are 48 px, a touch target", async () => {
  await page.viewport(390, 844);
  await openApp("/fixture-land?x=-100&y=-150&res=0.5&floor=house.1");
  await expect.element(levelButton(GROUND)).toBeVisible();
  const { width, height } = levelButton(GROUND).element().getBoundingClientRect();
  expect([width, height]).toEqual([48, 48]);
});

test("a floor without any picture draws nothing and shows no picker", async () => {
  await open("/fixture-land?x=-180&y=-180&res=0.5&floor=lost.t");
  await quiet();
  await expect
    .element(page.getByRole("group", { name: en.interior.levels }))
    .not.toBeInTheDocument();
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
});

test("a floor the region does not have draws nothing", async () => {
  await open("/fixture-land?x=0&y=0&res=0.5&floor=nowhere");
  await expect
    .element(page.getByRole("group", { name: en.interior.levels }))
    .not.toBeInTheDocument();
  await expect.element(map()).toBeVisible();
});

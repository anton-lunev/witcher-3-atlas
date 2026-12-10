import { Schema } from "effect";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { FloorId } from "../../src/data/schema.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { fill, layerOf, manifestOf, quiet, recordImages, serve } from "../browser.ts";
import {
  cavePiece,
  entrance,
  featureJson,
  FIXTURE_INTERIORS,
  floor,
  interior,
  PICTURELESS_INTERIORS,
  rect,
} from "../builders.ts";
import {
  clickMapUntil,
  dialog,
  field,
  floorButton,
  openApp,
  restoreUrl,
  saveUrl,
  showing,
} from "../open-app.ts";

const UPSTAIRS = "fixture-land/RoadSign/fixture_upstairs";
const CROSSING = "fixture-land/RoadSign/fixture_crossing";
const GATE = "fixture-land/Entrance/fixture_sewer_gate";
const ATTIC_BOX = "fixture-land/RoadSign/fixture_attic_box";
const manifest = manifestOf("fixture-land", [{ ...layerOf("regional"), resolutions: [1, 0.5] }]);
// A hall wider than a fitted view draws, around everything else.
const HALL = interior("hall", [
  floor(
    "hall.1",
    "fixture_hall",
    { x: 0, y: 0 },
    0,
    rect(-240, -240, 240, 240),
    40,
    45,
    [3840, 3840],
  ),
]);

// Two stacked pieces of one cave: one plan of two levels, each piece an interior of one floor.
const DEEP = [
  cavePiece(
    "deep_a",
    floor(
      "deep_a.t",
      "fixture_deep_1",
      { x: 0, y: -200 },
      0,
      rect(-10, -210, 10, -190),
      0,
      3,
      [160, 160],
    ),
  ),
  cavePiece(
    "deep_b",
    floor(
      "deep_b.t",
      "fixture_deep_2",
      { x: 0, y: -200 },
      0,
      rect(-10, -210, 10, -190),
      4,
      7,
      [160, 160],
    ),
  ),
];

// A sewer under three houses: a cave under a settlement, drawn only when chosen.
const house = (name: string, x: number) =>
  interior(name, [
    floor(
      `${name}.1`,
      `fixture_${name}`,
      { x, y: 200 },
      0,
      rect(x - 4, 196, x + 4, 204),
      20,
      25,
      [64, 64],
    ),
  ]);
const TOWN = [
  cavePiece(
    "sewer",
    floor(
      "sewer.t",
      "fixture_sewer",
      { x: 0, y: 200 },
      0,
      rect(-40, 160, 40, 240),
      0,
      5,
      [640, 640],
    ),
    [entrance("fixture_sewer_gate", "sewer.t", "inside", 0, { x: 30, y: 230, z: 0 })],
  ),
  house("house_a", -20),
  house("house_b", 0),
  house("house_c", 20),
];

const files = (
  interiors: ReadonlyArray<unknown> = [...FIXTURE_INTERIORS, ...PICTURELESS_INTERIORS],
): Readonly<Record<string, unknown>> => ({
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
    ...manifest,
    files: { ...manifest.files, interiors: "interiors.9999999999999999.json" },
  },
  "/data/regions/fixture-land/features.0000000000000000.json": {
    region: "fixture-land",
    features: [
      featureJson("fixture_crossing", "RoadSign", 100, 50, { nameStringId: "9000001" }),
      featureJson("fixture_upstairs", "RoadSign", -100, -149, {
        z: 24,
        nameStringId: "9000002",
        floorId: "house.2",
      }),
      featureJson("fixture_attic_box", "RoadSign", 152, 152, {
        z: 4,
        nameStringId: "9000003",
        floorId: "attic.2",
      }),
      featureJson("fixture_sewer_gate", "Entrance", 30, 230, { nameStringId: "9000004" }),
    ],
  },
  "/data/regions/fixture-land/interiors.9999999999999999.json": {
    region: "fixture-land",
    interiors,
  },
  "/data/legend.eeeeeeeeeeeeeeee.json": {
    pinTypes: [{ pinType: "RoadSign" }, { pinType: "Entrance" }],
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
      "9000002": "Upstairs Shrine",
      "9000003": "Attic Box",
      "9000004": "Sewer Gate",
    },
  },
});

beforeEach(async () => {
  saveUrl();
  localStorage.clear();
  await page.viewport(1280, 800);
  recordImages();
});
afterEach(async () => {
  vi.restoreAllMocks();
  restoreUrl();
  await page.viewport(414, 896);
});

const param = (name: string): string | null => new URLSearchParams(location.search).get(name);
const open = async (url: string, interiors?: ReadonlyArray<unknown>) => {
  serve(files(interiors));
  const opened = await openApp(url);
  await expect.element(showing(4, 4)).toBeVisible();
  await quiet();
  return opened;
};
const levelButton = (number: number) =>
  page
    .getByRole("group", { name: en.interior.levels })
    .getByRole("button", { name: fill(en.interior.level, { number }) });
const openPlan = () => page.getByRole("button", { name: en.interior.openPlan });

test("indoor maps are on by default", async () => {
  await open("/fixture-land?x=-100&y=-150&res=0.5");
  await expect.element(page.getByRole("checkbox", { name: en.interior.onMap })).toBeChecked();
  await expect.element(levelButton(1)).toHaveAttribute("aria-pressed", "true");
});

test("choosing an indoor pin in search draws its level and moves to the pin, not to its whole plan", async () => {
  await open("/fixture-land?x=100&y=50&res=0.5");
  await field().fill("upstairs");
  await expect.element(page.getByRole("option", { name: "Upstairs Shrine" })).toBeVisible();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => param("sel")).toBe(UPSTAIRS);
  expect(param("floor")).toBe("house.2");
  await expect.element(levelButton(2)).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => [param("x"), param("y"), param("res")]).toEqual(["-100", "-149", "0.5"]);
  expect(param("floor")).toBe("house.2");
  await expect.element(dialog()).not.toBeInTheDocument();
});

test("a pin chosen from the plan's list keeps its level drawn on the map", async () => {
  await open("/fixture-land?x=-100&y=-150&res=0.5");
  await openPlan().click();
  await expect.element(dialog()).toBeVisible();
  await page
    .getByRole("button", {
      name: fill(en.interior.pinOnLevel, { name: "Upstairs Shrine", number: 2 }),
    })
    .click();
  await expect.element(dialog()).not.toBeInTheDocument();
  await expect.poll(() => param("sel")).toBe(UPSTAIRS);
  expect(param("floor")).toBe("house.2");
  await expect.element(levelButton(2)).toHaveAttribute("aria-pressed", "true");
});

test("a link to a floor without a picture opens that floor from Open plan", async () => {
  await open(`/fixture-land?x=150&y=150&res=0.5&floor=attic.2&sel=${ATTIC_BOX}`);
  await openPlan().click();
  await expect.element(dialog()).toBeVisible();
  await expect.element(floorButton(2)).toHaveAttribute("aria-pressed", "true");
  expect(param("floor")).toBe("attic.2");
});

test("a fly that lands where no plan is drawn still lets the next plan drop the stale floor", async () => {
  const { router } = await open("/fixture-land?x=100&y=50&res=2&floor=hall.1", [
    ...FIXTURE_INTERIORS,
    HALL,
  ]);
  // The hall fitted to the view is coarser than buildings are drawn at.
  await expect.poll(() => Math.abs(Number(param("x")))).toBeLessThan(5);
  await quiet();
  expect(param("floor")).toBe("hall.1");
  await router.navigate({
    to: "/$region",
    params: { region: "fixture-land" },
    search: (prev) => ({ ...prev, x: -100, y: -150, res: 0.25 }),
    replace: true,
  });
  await expect.poll(() => param("floor")).toBeNull();
  await expect.element(levelButton(1)).toHaveAttribute("aria-pressed", "true");
});

test("the hover preview numbers a cave piece among its whole plan's levels, as the dialog does", async () => {
  localStorage.setItem("atlas.interiorsOnMap", "false");
  await open("/fixture-land?x=0&y=-200&res=0.5", DEEP);
  await page.getByRole("application", { name: en.map.label }).hover();
  const figure = page.getByRole("figure", { name: en.interior.preview });
  await expect.element(figure).toBeVisible();
  const ofTwo = [1, 2].map((number) => fill(en.interior.description, { number, total: 2 }));
  await expect
    .poll(() => ofTwo.includes(figure.element().querySelector("figcaption")?.textContent ?? ""))
    .toBe(true);
});

test("a cave under a settlement is drawn only when its floor is chosen", async () => {
  const { router } = await open("/fixture-land?x=10&y=220&res=1", TOWN);
  await expect.element(openPlan()).not.toBeInTheDocument();
  const move = (search: {
    readonly res?: number;
    readonly floor?: FloorId;
    readonly x?: number;
    readonly y?: number;
  }) =>
    router.navigate({
      to: "/$region",
      params: { region: "fixture-land" },
      search: (prev) => ({ ...prev, ...search }),
      replace: true,
    });
  await move({ floor: Schema.decodeSync(FloorId)("sewer.t") });
  await expect.element(openPlan()).toBeVisible();
  // Zoomed in over a house the chosen sewer keeps the focus, so its floor stays.
  await move({ x: 0, y: 200, res: 0.25 });
  await quiet();
  expect(param("floor")).toBe("sewer.t");
});

test("a click on a town's street over an unchosen sewer clears the selection, not opens the sewer", async () => {
  await open(`/fixture-land?x=10&y=220&res=1&sel=${CROSSING}`, TOWN);
  await clickMapUntil(() => param("sel") === null);
  await expect.element(dialog()).not.toBeInTheDocument();
  expect(param("floor")).toBeNull();
});

test("choosing an entrance of a cave under a settlement draws the cave", async () => {
  await open("/fixture-land?x=10&y=220&res=1", TOWN);
  await expect.element(openPlan()).not.toBeInTheDocument();
  await field().fill("sewer gate");
  await expect.element(page.getByRole("option", { name: "Sewer Gate" })).toBeVisible();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => param("sel")).toBe(GATE);
  expect(param("floor")).toBe("sewer.t");
  await expect.element(openPlan()).toBeVisible();
  await expect.element(dialog()).not.toBeInTheDocument();
});

test("an indoor pin chosen while its building is not drawn keeps its level for when it is", async () => {
  const { router } = await open("/fixture-land?x=0&y=-200&res=1", [...FIXTURE_INTERIORS, ...DEEP]);
  await expect.element(openPlan()).toBeVisible();
  await field().fill("upstairs");
  await expect.element(page.getByRole("option", { name: "Upstairs Shrine" })).toBeVisible();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => param("sel")).toBe(UPSTAIRS);
  await quiet();
  expect(param("floor")).toBe("house.2");
  await router.navigate({
    to: "/$region",
    params: { region: "fixture-land" },
    search: (prev) => ({ ...prev, res: 0.5 }),
    replace: true,
  });
  await expect.element(levelButton(2)).toHaveAttribute("aria-pressed", "true");
});

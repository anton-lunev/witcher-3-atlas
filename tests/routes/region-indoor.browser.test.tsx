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
  card,
  clickMapUntil,
  field,
  historyIndex,
  levelButton,
  map,
  openApp,
  restoreUrl,
  saveUrl,
  showing,
} from "../open-app.ts";
import { resultOption } from "../search-box.tsx";

const UPSTAIRS = "fixture-land/RoadSign/fixture_upstairs";
const CROSSING = "fixture-land/RoadSign/fixture_crossing";
const GATE = "fixture-land/Entrance/fixture_sewer_gate";
const ATTIC_BOX = "fixture-land/RoadSign/fixture_attic_box";
const MOUTH = "fixture-land/Entrance/fixture_cave_mouth";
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
      "fixture_deep_cave_1",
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
      "fixture_deep_cave_2",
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
    [entrance("fixture_sewer_gate", "sewer.t", "inside", 0, { x: 30, y: 230, z: 8 })],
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
      featureJson("fixture_cave_mouth", "Entrance", -108, -100, { nameStringId: "9000005" }),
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
      "9000005": "Cave Mouth",
    },
  },
});

let images: Array<string> = [];
beforeEach(async () => {
  saveUrl();
  localStorage.clear();
  // These tests start from the open legend; below 1440 px a first visit opens it closed (docs/ui.md 9.2).
  localStorage.setItem("atlas.legendOpen", "true");
  await page.viewport(1280, 800);
  images = recordImages();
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
  await expect.element(showing(5, 5)).toBeVisible();
  await quiet();
  return opened;
};
const GROUND = fill(en.interior.levelGround, { number: 1 });
const UPPER = fill(en.interior.levelAbove, { number: 2 });
const UNDER = fill(en.interior.levelBelow, { number: 1 });
// OpenLayers caches a picture by its URL across tests, so only a picture no earlier test drew counts.
const drawn = (name: string) => images.some((src) => src.endsWith(`/${name}.webp`));

test("indoor maps are on by default", async () => {
  await open("/fixture-land?x=-100&y=-150&res=0.5");
  await page.getByRole("button", { name: en.filters.layers }).click();
  await expect.element(page.getByRole("checkbox", { name: en.interior.onMap })).toBeChecked();
  await expect.element(levelButton(GROUND)).toHaveAttribute("aria-pressed", "true");
});

const planPanel = () =>
  page.getByRole("group", { name: en.interior.levels }).element().parentElement;
// The house's widest picture, rect(-104, -154, -96, -146), on the screen.
const houseOnScreen = () => {
  const box = map().element().getBoundingClientRect();
  const [x, y, res] = ["x", "y", "res"].map((name) => Number(param(name)));
  return {
    left: box.left + box.width / 2 + (-104 - x!) / res!,
    right: box.left + box.width / 2 + (-96 - x!) / res!,
    top: box.top + box.height / 2 - (-146 - y!) / res!,
    bottom: box.top + box.height / 2 - (-154 - y!) / res!,
  };
};

test("the plan in focus is named after the nearest signpost, its level picker beside it", async () => {
  await open("/fixture-land?x=-100&y=-150&res=0.5");
  await expect.element(levelButton(GROUND)).toBeVisible();
  const panel = planPanel();
  // Place names keep clear of the panel too, as of the other controls.
  expect(panel?.closest("[data-label-cover]")).not.toBeNull();
  // Taken from a signpost nearby, so the plan says it is near the place, not that it is the place.
  expect(panel?.textContent).toContain(fill(en.interior.planNear, { place: "Upstairs Shrine" }));
  const plan = houseOnScreen();
  const { left, right, top, bottom } = panel!.getBoundingClientRect();
  expect(left >= plan.right || right <= plan.left).toBe(true);
  // Level with the plan's middle, so the eye goes from the plan to its floors.
  expect(top).toBeLessThan((plan.top + plan.bottom) / 2);
  expect(bottom).toBeGreaterThan((plan.top + plan.bottom) / 2);
  const covers = [...document.querySelectorAll("[data-map-cover]")]
    .map((cover) => cover.getBoundingClientRect())
    .filter(({ width, height }) => width > 0 && height > 0);
  expect(
    covers.filter(
      (cover) =>
        cover.left < right && cover.right > left && cover.top < bottom && cover.bottom > top,
    ),
  ).toEqual([]);
});

test("a plan of one pictured level shows its name and no level picker", async () => {
  await open("/fixture-land?x=150&y=150&res=0.5");
  await expect
    .element(page.getByText(fill(en.interior.planNear, { place: "Attic Box" }), { exact: true }))
    .toBeVisible();
  await expect
    .element(page.getByRole("group", { name: en.interior.levels }))
    .not.toBeInTheDocument();
});

test("choosing an indoor pin in search goes inside: it draws the pin's level and fits the plan", async () => {
  await open("/fixture-land?x=100&y=50&res=0.5");
  await field().fill("upstairs");
  await expect.element(resultOption("Upstairs Shrine")).toBeVisible();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => param("sel")).toBe(UPSTAIRS);
  expect(param("floor")).toBe("house.2");
  await expect.element(levelButton(UPPER)).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => Number(param("res"))).toBeLessThanOrEqual(0.5);
  await expect.poll(() => Math.abs(Number(param("y")) + 150)).toBeLessThan(40);
  expect(param("floor")).toBe("house.2");
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
});

test("the level picker draws the level chosen and keeps one history entry", async () => {
  await open("/fixture-land?x=-100&y=-150&res=0.5");
  const before = historyIndex();
  await expect.element(levelButton(GROUND)).toHaveAttribute("aria-pressed", "true");
  await levelButton(UPPER).click();
  await expect.poll(() => param("floor")).toBe("house.2");
  await expect.element(levelButton(UPPER)).toHaveAttribute("aria-pressed", "true");
  // Highest first, as floors stack.
  const order = [
    ...(page
      .getByRole("group", { name: en.interior.levels })
      .element()
      .querySelectorAll("button") ?? []),
  ].map((button) => button.getAttribute("aria-label"));
  expect(order).toEqual([UPPER, GROUND]);
  expect(historyIndex()).toBe(before);
});

test("a link to a floor without a picture draws its nearest pictured level and keeps the floor", async () => {
  await open(`/fixture-land?x=150&y=150&res=0.5&floor=attic.2&sel=${ATTIC_BOX}`);
  expect(param("floor")).toBe("attic.2");
  // The card says the game has no plan of the pin's floor.
  const card = page.getByRole("region", { name: en.feature.card });
  await expect.element(card.getByText(en.interior.unpictured, { exact: true })).toBeVisible();
  await expect
    .element(card)
    .toHaveAttribute("aria-description", `${UPPER} ${en.interior.unpictured}`);
});

const searchEntrance = async (on: boolean) => {
  localStorage.setItem("atlas.interiorsOnMap", String(on));
  await open("/fixture-land?x=100&y=50&res=4");
  await field().fill("cave mouth");
  await expect.element(resultOption("Cave Mouth")).toBeVisible();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => [param("sel"), param("floor")]).toEqual([MOUTH, "cave.t"]);
  await expect.poll(() => Number(param("res"))).toBeLessThanOrEqual(1.5);
  await field().fill("crossing");
  await expect.element(resultOption("Fixture Crossing")).toBeVisible();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => param("sel")).toBe(CROSSING);
};

test("choosing an entrance in search goes inside its cave", async () => {
  await searchEntrance(true);
});

test("with indoor maps off, an entrance chosen in search goes inside until a place elsewhere is chosen", async () => {
  await searchEntrance(false);
  await expect.poll(() => param("floor")).toBeNull();
});

test("Go inside fits the plan into the part of the map no panel covers", async () => {
  await open(`/fixture-land?x=-100&y=-149&res=0.5&sel=${UPSTAIRS}`);
  const card = page.getByRole("region", { name: en.feature.card });
  await card.getByRole("button", { name: en.feature.goInside, exact: true }).click();
  await expect.poll(() => param("floor")).toBe("house.2");
  await expect.poll(() => Number(param("res"))).toBeLessThan(0.5);
  await quiet();
  const box = map().element().getBoundingClientRect();
  const [x, y, res] = ["x", "y", "res"].map((name) => Number(param(name)));
  // The house's widest picture, rect(-104, -154, -96, -146), on the screen.
  const left = box.left + box.width / 2 + (-104 - x!) / res!;
  const right = box.left + box.width / 2 + (-96 - x!) / res!;
  const top = box.top + box.height / 2 - (-146 - y!) / res!;
  const bottom = box.top + box.height / 2 - (-154 - y!) / res!;
  const covers = [...document.querySelectorAll("[data-map-cover]")]
    .map((cover) => cover.getBoundingClientRect())
    .filter(({ width, height }) => width > 0 && height > 0);
  expect(covers.length).toBeGreaterThan(2);
  const overlaps = covers.filter(
    (cover) => cover.left < right && cover.right > left && cover.top < bottom && cover.bottom > top,
  );
  expect(overlaps).toEqual([]);
});

test("on a phone, the card's Go inside lowers the sheet first, so the plan lands in the open map", async () => {
  await page.viewport(390, 844);
  serve(files());
  await openApp(`/fixture-land?x=-100&y=-149&res=0.5&sel=${UPSTAIRS}`);
  const handle = page.getByRole("button", { name: en.layout.handle });
  await expect.poll(() => handle.element().getAttribute("data-snap-point")).toBe("0.5");
  await quiet();
  await card().getByRole("button", { name: en.feature.goInside, exact: true }).click();
  await expect.poll(() => param("floor")).toBe("house.2");
  await expect.poll(() => handle.element().getAttribute("data-snap-point")).toBe("6.5rem");
  await expect.poll(() => Number(param("res"))).toBeLessThan(0.5);
  await quiet();
  const box = map().element().getBoundingClientRect();
  const [y, res] = ["y", "res"].map((name) => Number(param(name)));
  // The house's widest picture, rect(-104, -154, -96, -146), on the screen.
  const top = box.top + box.height / 2 - (-146 - y!) / res!;
  const bottom = box.top + box.height / 2 - (-154 - y!) / res!;
  const covers = [...document.querySelectorAll("[data-map-cover]")]
    .map((cover) => cover.getBoundingClientRect())
    .filter(({ width, height }) => width > 0 && height > 0);
  // The sheet's stand-in, at its peek, lies below the plan.
  for (const cover of covers.filter((each) => each.bottom >= box.bottom - 1)) {
    expect(cover.top).toBeGreaterThan(bottom);
  }
  expect(top).toBeGreaterThan(box.top);
});

test("Go inside leaves the card once the place's level is drawn", async () => {
  await open(`/fixture-land?x=-100&y=-149&res=0.5&sel=${UPSTAIRS}`);
  const card = page.getByRole("region", { name: en.feature.card });
  const goInside = card.getByRole("button", { name: en.feature.goInside, exact: true });
  await expect.element(levelButton(GROUND)).toHaveAttribute("aria-pressed", "true");
  await goInside.click();
  await expect.poll(() => param("floor")).toBe("house.2");
  await expect.element(levelButton(UPPER)).toHaveAttribute("aria-pressed", "true");
  await expect.element(goInside).not.toBeInTheDocument();
  await levelButton(GROUND).click();
  await expect.element(goInside).toBeVisible();
});

test("a link to a plan wider than the view lands zoomed in enough to draw it", async () => {
  await open("/fixture-land?x=100&y=50&res=2&floor=hall.1", [...FIXTURE_INTERIORS, HALL]);
  await expect.poll(() => Number(param("res"))).toBeLessThanOrEqual(0.5);
  // Its middle in the part of the map the panels and the overview leave open, near the view's centre.
  await expect.poll(() => Math.abs(Number(param("x")))).toBeLessThan(100);
  expect(param("floor")).toBe("hall.1");
});

test("each level of a cave is underground, and the picker steps them", async () => {
  await open("/fixture-land?x=0&y=-200&res=0.5", DEEP);
  await expect.element(levelButton(UNDER)).toHaveAttribute("aria-pressed", "true");
  const second = fill(en.interior.levelBelow, { number: 2 });
  await levelButton(second).click();
  await expect.poll(() => param("floor")).toBe("deep_b.t");
  await expect.element(levelButton(second)).toHaveAttribute("aria-pressed", "true");
});

test("a cave under a settlement is drawn only when its floor is chosen", async () => {
  const { router } = await open("/fixture-land?x=10&y=220&res=1", TOWN);
  expect(drawn("fixture_sewer")).toBe(false);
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
  await expect.poll(() => drawn("fixture_sewer")).toBe(true);
  // Zoomed in over a house the chosen sewer keeps the focus, so its floor stays.
  await move({ x: 0, y: 200, res: 0.25 });
  await quiet();
  expect(param("floor")).toBe("sewer.t");
});

test("a click on a town's street over an unchosen sewer clears the selection and draws nothing", async () => {
  await open(`/fixture-land?x=10&y=220&res=1&sel=${CROSSING}`, TOWN);
  await clickMapUntil(() => param("sel") === null);
  expect(param("floor")).toBeNull();
  expect(drawn("fixture_sewer")).toBe(false);
});

test("choosing an entrance of a cave under a settlement draws the cave", async () => {
  await open("/fixture-land?x=10&y=220&res=1", TOWN);
  await field().fill("sewer gate");
  await expect.element(resultOption("Sewer Gate")).toBeVisible();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => param("sel")).toBe(GATE);
  expect(param("floor")).toBe("sewer.t");
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
});

test("an indoor pin chosen while its building is not drawn keeps its level for when it is", async () => {
  const { router } = await open("/fixture-land?x=0&y=-200&res=1", [...FIXTURE_INTERIORS, ...DEEP]);
  await expect.element(levelButton(UNDER)).toBeVisible();
  await field().fill("upstairs");
  await expect.element(resultOption("Upstairs Shrine")).toBeVisible();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => param("sel")).toBe(UPSTAIRS);
  // The fly inside writes its camera when it lands; a camera from elsewhere before that (this
  // test's) stops it, as Back does.
  await expect.poll(() => param("x"), { timeout: 3000 }).not.toBe("0");
  await quiet();
  expect(param("floor")).toBe("house.2");
  await router.navigate({
    to: "/$region",
    params: { region: "fixture-land" },
    search: (prev) => ({ ...prev, res: 0.5 }),
    replace: true,
  });
  await expect.element(levelButton(UPPER)).toHaveAttribute("aria-pressed", "true");
});

test("an indoor pin's card says its floor in words, and so does its accessible description", async () => {
  await open(`/fixture-land?x=-100&y=-149&res=0.5&sel=${UPSTAIRS}`);
  const card = page.getByRole("region", { name: en.feature.card });
  await expect.element(card.getByText(UPPER, { exact: true })).toBeVisible();
  await expect.element(card).toHaveAttribute("aria-description", UPPER);
});

test("an entrance's card names no floor: the entrance stands outdoors", async () => {
  await open(`/fixture-land?x=30&y=230&res=1&sel=${GATE}`, TOWN);
  const card = page.getByRole("region", { name: en.feature.card });
  await expect.element(card).toBeVisible();
  expect(card.element().hasAttribute("aria-description")).toBe(false);
});

// docs/ui.md, 6.17, Ruling: a plan follows its selection. The cave's plan is named by the
// signpost nearest it, so the panel beside the plan says whether the map draws it.
const PLAN_NAME = fill(en.interior.planNear, { place: "Upstairs Shrine" });
const planDrawn = () => page.getByText(PLAN_NAME, { exact: true });
const mapFocused = () => map().element().focus();

const chooseMouth = async () => {
  await field().fill("cave mouth");
  await expect.element(resultOption("Cave Mouth")).toBeVisible();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => [param("sel"), param("floor")]).toEqual([MOUTH, "cave.t"]);
  await expect.element(planDrawn()).toBeVisible();
  await quiet();
};

test("a plan an entrance drew hides when Close clears the selection", async () => {
  await open("/fixture-land?x=100&y=50&res=4");
  await chooseMouth();
  await card().getByRole("button", { name: en.feature.close, exact: true }).click();
  await expect.poll(() => param("sel")).toBeNull();
  expect(param("floor")).toBeNull();
  await expect.element(planDrawn()).not.toBeInTheDocument();
  expect(Number(param("res"))).toBeLessThanOrEqual(1.5);
});

test("a plan an entrance drew hides on Escape", async () => {
  await open("/fixture-land?x=100&y=50&res=4");
  await chooseMouth();
  mapFocused();
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => param("sel")).toBeNull();
  await expect.element(planDrawn()).not.toBeInTheDocument();
});

test("a plan an entrance drew hides when a click on the empty map clears the selection", async () => {
  await open("/fixture-land?x=100&y=50&res=4");
  await chooseMouth();
  await clickMapUntil(() => param("sel") === null);
  expect(param("floor")).toBeNull();
  await expect.element(planDrawn()).not.toBeInTheDocument();
});

test("a plan an entrance drew hides when a place outside it is selected, and Back brings both back", async () => {
  await open("/fixture-land?x=100&y=50&res=4");
  await chooseMouth();
  const atMouth = param("x");
  await field().fill("crossing");
  await expect.element(resultOption("Fixture Crossing")).toBeVisible();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => param("sel")).toBe(CROSSING);
  // The move to the crossing writes its camera when it lands; Back before that would land it on
  // the entrance's entry, as a player's Back mid-move does.
  await expect.poll(() => param("x"), { timeout: 3000 }).not.toBe(atMouth);
  expect(param("floor")).toBeNull();
  await expect.element(planDrawn()).not.toBeInTheDocument();
  // Clearing replaces the entry, so Back returns to the entrance's: its selection and its plan.
  mapFocused();
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => param("sel")).toBeNull();
  history.back();
  await expect.poll(() => param("sel")).toBe(MOUTH);
  expect(param("floor")).toBe("cave.t");
  await expect.element(planDrawn()).toBeVisible();
});

test("Back after a deselect returns to the view before the entrance was chosen", async () => {
  await open("/fixture-land?x=100&y=50&res=4");
  await chooseMouth();
  const before = historyIndex();
  await card().getByRole("button", { name: en.feature.close, exact: true }).click();
  await expect.poll(() => param("sel")).toBeNull();
  expect(historyIndex()).toBe(before);
  history.back();
  await expect.poll(() => new URLSearchParams(location.search).get("x")).toBe("100");
  expect(param("floor")).toBeNull();
  await expect.element(planDrawn()).not.toBeInTheDocument();
});

test("a plan the card's Go inside opened stays when the selection is cleared", async () => {
  await open(`/fixture-land?x=-80&y=-100&res=4&sel=${MOUTH}`);
  await card().getByRole("button", { name: en.feature.goInside, exact: true }).click();
  await expect.poll(() => param("floor")).toBe("cave.t");
  await expect.element(planDrawn()).toBeVisible();
  await quiet();
  await card().getByRole("button", { name: en.feature.close, exact: true }).click();
  await expect.poll(() => param("sel")).toBeNull();
  await quiet();
  expect(param("floor")).toBe("cave.t");
  await expect.element(planDrawn()).toBeVisible();
});

test("a plan whose level the player chose stays when the selection is cleared", async () => {
  await open("/fixture-land?x=100&y=50&res=4", [...FIXTURE_INTERIORS, ...DEEP]);
  await field().fill("upstairs");
  await expect.element(resultOption("Upstairs Shrine")).toBeVisible();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => param("floor")).toBe("house.2");
  await expect.element(levelButton(UPPER)).toHaveAttribute("aria-pressed", "true");
  await quiet();
  await levelButton(GROUND).click();
  await expect.poll(() => param("floor")).toBe("house.1");
  await card().getByRole("button", { name: en.feature.close, exact: true }).click();
  await expect.poll(() => param("sel")).toBeNull();
  await quiet();
  expect(param("floor")).toBe("house.1");
  await expect.element(levelButton(GROUND)).toHaveAttribute("aria-pressed", "true");
});

test("a deselected plan stays hidden while the view is on it and returns after the view leaves it", async () => {
  const { router } = await open("/fixture-land?x=100&y=50&res=4");
  await chooseMouth();
  await card().getByRole("button", { name: en.feature.close, exact: true }).click();
  await expect.element(planDrawn()).not.toBeInTheDocument();
  mapFocused();
  // A small pan keeps the view on the plan: still hidden.
  await userEvent.keyboard("{ArrowLeft}");
  await quiet();
  await expect.element(planDrawn()).not.toBeInTheDocument();
  const move = (res: number) =>
    router.navigate({
      to: "/$region",
      params: { region: "fixture-land" },
      search: (prev) => ({ ...prev, x: -80, y: -100, res }),
      state: (prev) => prev,
      replace: true,
    });
  // Zooming out past the cave limit forgets the choice, so the next visit shows the plan.
  await move(4);
  await quiet();
  await move(0.5);
  await expect.element(planDrawn()).toBeVisible();
});

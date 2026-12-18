import { Schema } from "effect";
import { AtomRegistry } from "effect/reactivity";
import { StrictMode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { App } from "../../src/App.tsx";
import { FloorId, QuestIndex } from "../../src/data/schema.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { shownLevelsAtom } from "../../src/interiors/indoor-state.ts";
import { createAppRouter } from "../../src/router.tsx";
import { fill, layerOf, manifestOf, settled, recordImages, serve } from "../browser.ts";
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
import { param, CROSSING } from "../agent/fixture.ts";
import { index as quests } from "../quests/data.ts";
import { ATLAS, watchRegionMap } from "./atlas.ts";

const UPSTAIRS = "fixture-land/RoadSign/fixture_upstairs";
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
  "/atlas.json": ATLAS,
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
  // Most tests draw plans by zoom, which needs indoor maps on; they start off (docs/ui.md 6.17).
  localStorage.setItem("atlas.interiorsOnMap.2", "true");
  await page.viewport(1280, 800);
  images = recordImages();
});
afterEach(async () => {
  vi.restoreAllMocks();
  restoreUrl();
  await page.viewport(414, 896);
});

const open = async (url: string, interiors?: ReadonlyArray<unknown>) => {
  serve(files(interiors));
  const opened = await openApp(url);
  await expect.element(showing(5, 5)).toBeVisible();
  await settled();
  return opened;
};
const GROUND = fill(en.interior.levelGround, { number: 1 });
const UPPER = fill(en.interior.levelAbove, { number: 2 });
const UNDER = fill(en.interior.levelBelow, { number: 1 });
// OpenLayers caches a picture by its URL across tests, so only a picture no earlier test drew counts.
const drawn = (name: string) => images.some((src) => src.endsWith(`/${name}.webp`));

test("indoor maps are off by default: zoom draws no plan, a click on an indoor pin keeps the surface, Go inside draws it", async () => {
  localStorage.removeItem("atlas.interiorsOnMap.2");
  await open("/fixture-land?x=-100&y=-149&res=0.5");
  await page.getByRole("button", { name: en.filters.layers }).click();
  await expect.element(page.getByRole("checkbox", { name: en.interior.onMap })).not.toBeChecked();
  await userEvent.keyboard("{Escape}");
  await expect.element(levelButton(GROUND)).not.toBeInTheDocument();
  await clickMapUntil(() => param("sel") === UPSTAIRS);
  await expect.element(card()).toHaveAttribute("aria-description", UPPER);
  expect(param("floor")).toBeNull();
  await expect.element(levelButton(UPPER)).not.toBeInTheDocument();
  await card().getByRole("button", { name: en.feature.goInside, exact: true }).click();
  await expect.poll(() => param("floor")).toBe("house.2");
  await expect.element(levelButton(UPPER)).toHaveAttribute("aria-pressed", "true");
  expect(localStorage.getItem("atlas.interiorsOnMap.2")).toBeNull();
});

test("with indoor maps off, a click on an entrance goes inside", async () => {
  localStorage.setItem("atlas.interiorsOnMap.2", "false");
  await open("/fixture-land?x=-108&y=-100&res=1");
  await clickMapUntil(() => param("sel") === MOUTH);
  await expect.poll(() => param("floor")).toBe("cave.t");
  await expect.element(page.getByText(PLAN_NAME, { exact: true })).toBeVisible();
});

test("reconnecting the indoor effects restores the floor used to hide upstairs pins", async () => {
  serve(files());
  history.replaceState(null, "", "/fixture-land?x=-100&y=-150&res=0.5");
  const registry = AtomRegistry.make();
  await render(
    <StrictMode>
      <App router={createAppRouter()} registry={registry} />
    </StrictMode>,
  );
  await expect.element(levelButton(GROUND)).toHaveAttribute("aria-pressed", "true");
  await settled();
  expect([...registry.get(shownLevelsAtom)]).toContainEqual(["house", 0]);
});

const mapCovers = () =>
  [...document.querySelectorAll("[data-map-cover]")]
    .map((cover) => cover.getBoundingClientRect())
    .filter(({ width, height }) => width > 0 && height > 0);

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
  const covers = mapCovers();
  expect(
    covers.filter(
      (cover) =>
        cover.left < right && cover.right > left && cover.top < bottom && cover.bottom > top,
    ),
  ).toEqual([]);
});

// After a pinch the panel can land under the pointer; it took every later wheel and pinch event.
test.each([
  { gesture: "a wheel notch", deltaY: -100, ctrlKey: false, ticks: 1 },
  { gesture: "a trackpad pinch", deltaY: -10, ctrlKey: true, ticks: 4 },
])("$gesture over the plan's panel zooms the map", async ({ deltaY, ctrlKey, ticks }) => {
  await open("/fixture-land?x=-100&y=-150&res=0.5");
  await levelButton(UPPER).click();
  await expect.element(levelButton(UPPER)).toHaveAttribute("aria-pressed", "true");
  await userEvent.keyboard("{ArrowDown}{Enter}");
  await expect.element(levelButton(GROUND)).toHaveAttribute("aria-pressed", "true");
  await settled();
  const button = levelButton(GROUND).element() as HTMLElement;
  button.focus();
  const forwarded = vi.fn();
  map().element().addEventListener("wheel", forwarded);
  for (let tick = 0; tick < ticks; tick++) {
    const name = page.getByText(PLAN_NAME, { exact: true }).element();
    const { left, top, width, height } = name.getBoundingClientRect();
    const clientX = left + width / 2;
    const clientY = top + height / 2;
    expect(document.elementFromPoint(clientX, clientY)).toBe(name);
    const wheel = new WheelEvent("wheel", {
      deltaY,
      ctrlKey,
      clientX,
      clientY,
      bubbles: true,
      cancelable: true,
    });
    name.dispatchEvent(wheel);
    // A pinch the page does not take zooms the whole page instead.
    expect(wheel.defaultPrevented).toBe(true);
    expect(document.activeElement === button).toBe(true);
    expect(forwarded).toHaveBeenCalledTimes(tick + 1);
    expect(forwarded).toHaveBeenLastCalledWith(
      expect.objectContaining({ clientX: wheel.clientX, clientY: wheel.clientY, deltaY, ctrlKey }),
    );
  }
  await expect.poll(() => Number(param("res"))).toBeLessThan(0.5);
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
  const order = page
    .getByRole("group", { name: en.interior.levels })
    .getByRole("button")
    .elements()
    .map((button) => button.getAttribute("aria-label"));
  expect(order).toEqual([UPPER, GROUND]);
  expect(historyIndex()).toBe(before);
});

test("the legend follows an indoor start across landings and manual level changes", async () => {
  const data = files();
  const sample = Schema.encodeSync(QuestIndex)(quests);
  const quest = sample.quests[0]!;
  const start = quest.starts[0]!;
  const location = { ...start.location, floorId: "house.2" };
  serve({
    ...data,
    "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json": {
      ...manifest,
      files: {
        ...manifest.files,
        interiors: "interiors.9999999999999999.json",
        quests: "quests.0123456789abcdef.json",
      },
    },
    "/data/regions/fixture-land/quests.0123456789abcdef.json": {
      ...sample,
      quests: [{ ...quest, starts: [{ ...start, location }] }],
    },
  });
  const { router } = await openApp("/fixture-land?x=-100&y=-150&res=1");
  await expect.element(showing(6, 6)).toBeVisible();
  const zoom = (res: number) =>
    router.navigate({
      to: "/$region",
      params: { region: "fixture-land" },
      search: (prev) => ({ ...prev, res }),
      replace: true,
    });
  await zoom(0.5);
  await expect.element(showing(5, 6)).toBeVisible();
  await levelButton(UPPER).click();
  await expect.element(showing(6, 6)).toBeVisible();
  expect(param("floor")).toBe("house.2");
  await levelButton(GROUND).click();
  await expect.element(showing(5, 6)).toBeVisible();
  await zoom(1);
  await expect.element(showing(6, 6)).toBeVisible();
  await expect.poll(() => param("floor")).toBeNull();
});

test("a link to a floor without a picture draws its nearest pictured level and keeps the floor", async () => {
  await open(`/fixture-land?x=150&y=150&res=0.5&floor=attic.2&sel=${ATTIC_BOX}`);
  expect(param("floor")).toBe("attic.2");
  // The card says the game has no plan of the pin's floor.
  await expect.element(card().getByText(en.interior.unpictured, { exact: true })).toBeVisible();
  await expect
    .element(card())
    .toHaveAttribute("aria-description", `${UPPER} ${en.interior.unpictured}`);
});

test("with indoor maps off, an entrance chosen in search goes inside until a place elsewhere is chosen", async () => {
  localStorage.setItem("atlas.interiorsOnMap.2", "false");
  await open("/fixture-land?x=100&y=50&res=4");
  await chooseMouth();
  await chooseCrossing();
  await expect.poll(() => param("floor")).toBeNull();
});

test("Go inside fits the named floor clear of panels and returns to the card on another level", async () => {
  await open(`/fixture-land?x=-100&y=-149&res=0.5&sel=${UPSTAIRS}`);
  await expect.element(card().getByText(UPPER, { exact: true })).toBeVisible();
  await expect.element(card()).toHaveAttribute("aria-description", UPPER);
  const goInside = card().getByRole("button", { name: en.feature.goInside, exact: true });
  await expect.element(levelButton(GROUND)).toHaveAttribute("aria-pressed", "true");
  await goInside.click();
  await expect.poll(() => param("floor")).toBe("house.2");
  await expect.element(levelButton(UPPER)).toHaveAttribute("aria-pressed", "true");
  await expect.element(goInside).not.toBeInTheDocument();
  await expect.poll(() => Number(param("res"))).toBeLessThan(0.5);
  await settled();
  const { left, right, top, bottom } = houseOnScreen();
  const covers = mapCovers();
  expect(covers.length).toBeGreaterThan(2);
  const overlaps = covers.filter(
    (cover) => cover.left < right && cover.right > left && cover.top < bottom && cover.bottom > top,
  );
  expect(overlaps).toEqual([]);
  await levelButton(GROUND).click();
  await expect.element(goInside).toBeVisible();
});

test("on a phone, the card's Go inside lowers the sheet first, so the plan lands in the open map", async () => {
  await page.viewport(390, 844);
  serve(files());
  await openApp(`/fixture-land?x=-100&y=-149&res=0.5&sel=${UPSTAIRS}`);
  const handle = page.getByRole("button", { name: en.layout.handle });
  await expect.poll(() => handle.element().getAttribute("data-snap-point")).toBe("0.5");
  await settled();
  await card().getByRole("button", { name: en.feature.goInside, exact: true }).click();
  await expect.poll(() => param("floor")).toBe("house.2");
  await expect.poll(() => handle.element().getAttribute("data-snap-point")).toBe("6.5rem");
  await expect.poll(() => Number(param("res"))).toBeLessThan(0.5);
  await settled();
  const box = map().element().getBoundingClientRect();
  const { top, bottom } = houseOnScreen();
  const covers = mapCovers();
  // The sheet's stand-in, at its peek, lies below the plan.
  for (const cover of covers.filter((each) => each.bottom >= box.bottom - 1)) {
    expect(cover.top).toBeGreaterThan(bottom);
  }
  expect(top).toBeGreaterThan(box.top);
});

test("a link to a plan wider than the view lands zoomed in enough to draw it", async () => {
  await open("/fixture-land?floor=hall.1", [...FIXTURE_INTERIORS, HALL]);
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
  await settled();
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
  await expect.poll(() => param("x")).not.toBe("0");
  await settled();
  expect(param("floor")).toBe("house.2");
  await router.navigate({
    to: "/$region",
    params: { region: "fixture-land" },
    search: (prev) => ({ ...prev, res: 0.5 }),
    replace: true,
  });
  await expect.element(levelButton(UPPER)).toHaveAttribute("aria-pressed", "true");
});

test("an entrance's card names no floor: the entrance stands outdoors", async () => {
  await open(`/fixture-land?x=30&y=230&res=1&sel=${GATE}`, TOWN);
  await expect.element(card()).toBeVisible();
  await expect.element(card()).not.toHaveAttribute("aria-description");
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
  await expect.poll(() => Number(param("res"))).toBeLessThanOrEqual(1.5);
  await expect.element(planDrawn()).toBeVisible();
  await settled();
};

const chooseCrossing = async () => {
  await field().fill("crossing");
  await expect.element(resultOption("Fixture Crossing")).toBeVisible();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => param("sel")).toBe(CROSSING);
};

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
  await chooseCrossing();
  // The move to the crossing writes its camera when it lands; Back before that would land it on
  // the entrance's entry, as a player's Back mid-move does.
  await expect.poll(() => param("x")).not.toBe(atMouth);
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

test("Close hides the entrance plan and Back restores the previous view", async () => {
  await open("/fixture-land?x=100&y=50&res=4");
  await chooseMouth();
  const before = historyIndex();
  await card().getByRole("button", { name: en.feature.close, exact: true }).click();
  await expect.poll(() => param("sel")).toBeNull();
  expect(param("floor")).toBeNull();
  await expect.element(planDrawn()).not.toBeInTheDocument();
  expect(Number(param("res"))).toBeLessThanOrEqual(1.5);
  expect(historyIndex()).toBe(before);
  history.back();
  await expect.poll(() => param("x")).toBe("100");
  expect(param("floor")).toBeNull();
  await expect.element(planDrawn()).not.toBeInTheDocument();
});

test("a plan the card's Go inside opened stays when the selection is cleared", async () => {
  await open(`/fixture-land?x=-80&y=-100&res=4&sel=${MOUTH}`);
  await card().getByRole("button", { name: en.feature.goInside, exact: true }).click();
  await expect.poll(() => param("floor")).toBe("cave.t");
  await expect.element(planDrawn()).toBeVisible();
  await settled();
  await card().getByRole("button", { name: en.feature.close, exact: true }).click();
  await expect.poll(() => param("sel")).toBeNull();
  await settled();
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
  await settled();
  await levelButton(GROUND).click();
  await expect.poll(() => param("floor")).toBe("house.1");
  await card().getByRole("button", { name: en.feature.close, exact: true }).click();
  await expect.poll(() => param("sel")).toBeNull();
  await settled();
  expect(param("floor")).toBe("house.1");
  await expect.element(levelButton(GROUND)).toHaveAttribute("aria-pressed", "true");
});

test("a deselected plan stays hidden while the view is on it and returns after the view leaves it", async () => {
  const regionMap = watchRegionMap();
  const { router } = await open("/fixture-land?x=100&y=50&res=4");
  await chooseMouth();
  await card().getByRole("button", { name: en.feature.close, exact: true }).click();
  await expect.element(planDrawn()).not.toBeInTheDocument();
  mapFocused();
  // A small pan keeps the view on the plan: still hidden.
  const before = param("x");
  await userEvent.keyboard("{ArrowLeft}");
  await expect.poll(() => param("x")).not.toBe(before);
  await settled();
  await expect.element(planDrawn()).not.toBeInTheDocument();
  // The plan's choice is kept or forgotten on the map's moveend, so each move waits for the one at
  // its centre; the view clamps the resolution.
  const move = async (res: number) => {
    const atlas = regionMap();
    const view = atlas.getView();
    const landed = new Promise<void>((resolve) => {
      const moved = () => {
        const [x, y] = view.getCenter() ?? [];
        if (view.getAnimating() || x !== -80 || y !== -100) return;
        atlas.un("moveend", moved);
        resolve();
      };
      atlas.on("moveend", moved);
    });
    await router.navigate({
      to: "/$region",
      params: { region: "fixture-land" },
      search: (prev) => ({ ...prev, x: -80, y: -100, res }),
      state: (prev) => prev,
      replace: true,
    });
    await landed;
  };
  // Zooming out past the cave limit forgets the choice, so the next visit shows the plan.
  await move(4);
  await move(0.5);
  await expect.element(planDrawn()).toBeVisible();
});

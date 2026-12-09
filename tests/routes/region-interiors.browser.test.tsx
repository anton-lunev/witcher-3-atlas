import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import "../../src/index.css";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { PIXEL, manifestOf, quiet, serve } from "../browser.ts";
import { featureJson, floor, interior, rect } from "../builders.ts";
import {
  card,
  dialog,
  field,
  floorButton,
  map,
  openApp,
  picture,
  repeatUntil,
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
    interiors: [
      interior(
        "cave",
        [
          floor(
            "cave.t",
            "fixture_cave",
            { x: -80, y: -100 },
            0,
            rect(-110, -120, -50, -80),
            -5,
            5,
            [480, 320],
          ),
        ],
        [
          {
            featureId: MOUTH,
            floorId: "cave.t",
            position: { x: -108, y: -100, z: 0 },
            link: "inside",
            distance: 0,
          },
        ],
      ),
      interior(
        "house",
        [
          floor(
            "house.1",
            "fixture_house_1",
            { x: -100, y: -150 },
            90,
            rect(-103, -153, -97, -147),
            20,
            22.75,
            [48, 48],
          ),
          floor(
            "house.2",
            "fixture_house_2",
            { x: -100, y: -150 },
            90,
            rect(-104, -154, -96, -146),
            23,
            26,
            [64, 64],
          ),
        ],
        [
          {
            featureId: DOOR,
            floorId: "house.1",
            position: { x: -100, y: -152, z: 21 },
            link: "inside",
            distance: 0,
          },
        ],
      ),
      interior(
        "lost",
        [
          floor(
            "lost.t",
            "fixture_missing",
            { x: -180, y: -180 },
            0,
            rect(-190, -190, -170, -170),
            0,
            4,
          ),
        ],
        [],
      ),
    ],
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

beforeEach(async () => {
  saveUrl();
  localStorage.clear();
  await page.viewport(1280, 800);
  serve(FILES);
  // Not recordImages: tiles get the transparent pixel, a floor picture keeps its own source so its src can be asserted
  const descriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src")!;
  vi.spyOn(HTMLImageElement.prototype, "src", "set").mockImplementation(function (
    this: HTMLImageElement,
    value: string,
  ) {
    descriptor.set!.call(this, value.includes("/tiles/") ? PIXEL : value);
  });
});
afterEach(async () => {
  vi.restoreAllMocks();
  restoreUrl();
  await page.viewport(414, 896);
});
const param = (name: string): string | null => new URLSearchParams(location.search).get(name);
const figure = () => page.getByRole("figure", { name: en.interior.preview });
/** Opens the page and waits until the pins and the footprints are drawn: the panel shows the counts once the features are there, and the layers draw a frame later. */
const open = async (url: string): Promise<void> => {
  await openApp(url);
  await expect.element(showing(3, 3)).toBeVisible();
  await quiet();
};
const tapMap = (): void => {
  const box = map().element().getBoundingClientRect();
  const init = {
    bubbles: true,
    cancelable: true,
    clientX: box.left + box.width / 2,
    clientY: box.top + box.height / 2,
    pointerId: 7,
    pointerType: "touch",
    isPrimary: true,
    button: 0,
  };
  map()
    .element()
    .querySelector(".ol-viewport")
    ?.dispatchEvent(new PointerEvent("pointerdown", init));
  document.dispatchEvent(new PointerEvent("pointerup", init));
};

test("a URL with a floor opens the dialog on that floor, and another floor replaces it in the URL", async () => {
  await open("/fixture-land?x=-100&y=-150&res=0.5&floor=house.2");
  await expect.element(dialog()).toBeVisible();
  await expect.element(floorButton(2)).toHaveAttribute("aria-pressed", "true");
  await expect
    .element(picture(2))
    .toHaveAttribute("src", "/data/regions/fixture-land/floors-0/fixture_house_2.webp");
  expect(param("sel")).toBeNull();
  const entries = history.length;
  await floorButton(1).click();
  await expect.poll(() => param("floor")).toBe("house.1");
  await expect
    .element(picture(1))
    .toHaveAttribute("src", "/data/regions/fixture-land/floors-0/fixture_house_1.webp");
  expect(history.length).toBe(entries);
});

test("Escape closes the dialog and leaves the view and the selection, and the card opens it again", async () => {
  await open(`/fixture-land?x=-100&y=-150&res=0.5&sel=${DOOR}&floor=house.1`);
  await expect.element(dialog("Entrance")).toBeVisible();
  const entries = history.length;
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  await expect.poll(() => param("floor")).toBeNull();
  expect([param("x"), param("y"), param("res"), param("sel")]).toEqual([
    "-100",
    "-150",
    "0.5",
    DOOR,
  ]);
  expect(history.length).toBe(entries);
  await card().getByRole("button", { name: en.feature.open }).click();
  await expect.element(dialog("Entrance")).toBeVisible();
  expect(param("floor")).toBe("house.1");
  expect(history.length).toBe(entries + 1);
});

test("a click on an entrance selects it and opens its floor; Escape puts focus back on the map and Enter opens it again", async () => {
  await open("/fixture-land?x=-108&y=-100&res=0.5");
  const entries = history.length;
  await repeatUntil(
    () => map().click(),
    () => param("floor") === "cave.t",
  );
  expect(param("sel")).toBe(MOUTH);
  expect(history.length).toBe(entries + 1);
  await expect.element(dialog("Entrance")).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  await expect.element(map()).toHaveFocus();
  expect(param("sel")).toBe(MOUTH);
  await userEvent.keyboard("{Enter}");
  await expect.element(dialog("Entrance")).toBeVisible();
  expect(param("floor")).toBe("cave.t");
});

test("hovering a footprint shows the preview, and leaving the map hides it", async () => {
  await open("/fixture-land?x=-80&y=-100&res=0.5");
  await map().hover();
  await expect.element(figure()).toBeVisible();
  await expect
    .element(picture(1))
    .toHaveAttribute("src", "/data/regions/fixture-land/floors-0/fixture_cave.webp");
  await expect.element(page.getByRole("button", { name: en.feature.open })).not.toBeInTheDocument();
  await field().hover();
  await expect.element(page.getByRole("figure")).not.toBeInTheDocument();
  expect(param("floor")).toBeNull();
});

test("a click on a footprint opens its floor without selecting anything", async () => {
  await open("/fixture-land?x=-80&y=-100&res=0.5");
  await repeatUntil(
    () => map().click(),
    () => param("floor") === "cave.t",
  );
  await expect.element(dialog()).toBeVisible();
  expect(param("sel")).toBeNull();
});

test("a touch tap on a footprint pins a preview whose Open button opens the floor", async () => {
  await open("/fixture-land?x=-80&y=-100&res=0.5");
  await repeatUntil(tapMap, () => figure().elements().length > 0);
  await figure().getByRole("button", { name: en.feature.open }).click();
  await expect.element(dialog()).toBeVisible();
  expect(param("floor")).toBe("cave.t");
  await expect.element(page.getByRole("figure")).not.toBeInTheDocument();
});

test("a floor without a picture shows the missing state", async () => {
  await open("/fixture-land?x=-180&y=-180&res=0.5&floor=lost.t");
  await expect.element(dialog()).toBeVisible();
  await expect.element(page.getByText(en.interior.missing)).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
});

test("a floor the region does not have opens nothing", async () => {
  await open("/fixture-land?x=0&y=0&res=0.5&floor=nowhere");
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  await expect.element(map()).toBeVisible();
});

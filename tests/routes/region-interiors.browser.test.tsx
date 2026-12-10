import { Schema } from "effect";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import "../../src/index.css";
import { FeatureId } from "../../src/data/schema.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { expectHover, PIXEL, fill, manifestOf, quiet, serve } from "../browser.ts";
import { featureJson, FIXTURE_INTERIORS } from "../builders.ts";
import {
  card,
  clickMapUntil,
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

beforeEach(async () => {
  saveUrl();
  localStorage.clear();
  // A floor in the URL opens its plan in the dialog while indoor maps are off.
  localStorage.setItem("atlas.interiorsOnMap", "false");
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
  history.scrollRestoration = "auto";
  document.body.style.paddingBottom = "";
  await page.viewport(414, 896);
});
const param = (name: string): string | null => new URLSearchParams(location.search).get(name);
const figure = () => page.getByRole("figure", { name: en.interior.preview });
// The whole plan's pictures of the level shown, not the other levels' faint ones.
const drawn = (level: number) =>
  [...(picture(level).query()?.querySelectorAll("img[data-current]") ?? [])].map((image) =>
    image.getAttribute("src"),
  );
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
    .poll(() => drawn(2))
    .toEqual(["/data/regions/fixture-land/floors-0/fixture_house_2.webp"]);
  expect(param("sel")).toBeNull();
  const entries = history.length;
  await expectHover(floorButton(1));
  await floorButton(1).click();
  await expect.poll(() => param("floor")).toBe("house.1");
  await expect
    .poll(() => drawn(1))
    .toEqual(["/data/regions/fixture-land/floors-0/fixture_house_1.webp"]);
  expect(history.length).toBe(entries);
  const close = page.getByRole("button", { name: en.interior.close });
  await expectHover(close);
  expect(close.element().hasAttribute("aria-disabled")).toBe(false);
  expect(close.element().hasAttribute("aria-pressed")).toBe(false);
  await close.click();
  await expect.element(map()).toHaveFocus();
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
  const opener = page.getByRole("button", { name: en.feature.open });
  await expectHover(opener);
  expect(opener.element().hasAttribute("aria-disabled")).toBe(false);
  expect(opener.element().hasAttribute("aria-pressed")).toBe(false);
  await opener.click();
  await expect.element(dialog("Entrance")).toBeVisible();
  expect(param("floor")).toBe("house.1");
  expect(history.length).toBe(entries + 1);
  await userEvent.keyboard("{Escape}");
  await expect.element(opener).toHaveFocus();
});

test("Escape keeps the map entrance selected and Enter reopens its floor", async () => {
  await open("/fixture-land?x=-108&y=-100&res=0.5");
  await clickMapUntil(() => param("floor") === "cave.t");
  expect(param("sel")).toBe(MOUTH);
  await expect.element(dialog("Entrance")).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  await expect.element(map()).toHaveFocus();
  expect(param("sel")).toBe(MOUTH);
  await userEvent.keyboard("{Enter}");
  await expect.element(dialog("Entrance")).toBeVisible();
  expect(param("floor")).toBe("cave.t");
});

test("Back after Open and Close moves to the entry before the selected place", async () => {
  const { router } = await openApp("/");
  await router.navigate({
    to: "/$region",
    params: { region: "fixture-land" },
    search: { x: -100, y: -150, res: 0.5, sel: Schema.decodeSync(FeatureId)(DOOR) },
  });
  await card().getByRole("button", { name: en.feature.open }).click();
  await expect.element(dialog("Entrance")).toBeVisible();
  await page.getByRole("button", { name: en.interior.close }).click();
  await expect.element(dialog("Entrance")).not.toBeInTheDocument();
  await expect.element(card()).toBeVisible();
  history.back();
  await expect.poll(() => location.pathname).toBe("/");
  await expect.element(card()).not.toBeInTheDocument();
});

test("two Escape presses in the same turn close the floor with one Back", async () => {
  const { router } = await openApp("/");
  const back = vi.spyOn(router.history, "back");
  await router.navigate({
    to: "/$region",
    params: { region: "fixture-land" },
    search: { x: -100, y: -150, res: 0.5, sel: Schema.decodeSync(FeatureId)(DOOR) },
  });
  await card().getByRole("button", { name: en.feature.open }).click();
  const floor = dialog("Entrance");
  await expect.element(floor).toBeVisible();
  const pressEscape = () =>
    floor.element().dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    );
  pressEscape();
  pressEscape();
  expect(back).toHaveBeenCalledTimes(1);
  await expect.element(floor).not.toBeInTheDocument();
  await expect.element(card()).toBeVisible();
  expect(location.pathname).toBe("/fixture-land");

  history.forward();
  await expect.element(floor).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(floor).not.toBeInTheDocument();
  expect(back).toHaveBeenCalledTimes(2);
});

test("hovering a footprint shows the preview, and leaving the map hides it", async () => {
  await open("/fixture-land?x=-80&y=-100&res=0.5");
  await map().hover();
  await expect.element(figure()).toBeVisible();
  await expect
    .element(picture(1))
    .toHaveAttribute("src", "/data/regions/fixture-land/floors-0/fixture_cave.webp");
  await expect
    .element(page.getByRole("button", { name: en.interior.openPreview }))
    .not.toBeInTheDocument();
  await field().hover();
  await expect.element(page.getByRole("figure")).not.toBeInTheDocument();
  expect(param("floor")).toBeNull();
});

test("a click on a footprint opens its floor without selecting anything", async () => {
  await open("/fixture-land?x=-80&y=-100&res=0.5");
  await clickMapUntil(() => param("floor") === "cave.t");
  await expect.element(dialog()).toBeVisible();
  expect(param("sel")).toBeNull();
});

test("Forward opens the floor and closing it does not restore the hover preview", async () => {
  await open("/fixture-land?x=-80&y=-100&res=0.5");
  await clickMapUntil(() => param("floor") === "cave.t");
  await expect.element(dialog()).toBeVisible();
  history.back();
  await expect.element(dialog()).not.toBeInTheDocument();
  await expect.poll(() => param("floor")).toBeNull();

  await map().hover();
  await expect.element(figure()).toBeVisible();
  history.forward();
  await expect.element(dialog()).toBeVisible();

  await userEvent.keyboard("{Escape}");
  await expect.element(dialog()).not.toBeInTheDocument();
  await expect.element(figure()).not.toBeInTheDocument();
});

test("a touch tap on a footprint pins a preview whose Open button opens the floor", async () => {
  await open("/fixture-land?x=-80&y=-100&res=0.5");
  await repeatUntil(tapMap, () => figure().elements().length > 0);
  const opener = page.getByRole("button", { name: en.interior.openPreview });
  await expectHover(opener);
  expect(opener.element().hasAttribute("aria-disabled")).toBe(false);
  expect(opener.element().hasAttribute("aria-pressed")).toBe(false);
  await opener.click();
  await expect.element(dialog()).toBeVisible();
  expect(param("floor")).toBe("cave.t");
  await expect.element(page.getByRole("figure")).not.toBeInTheDocument();
  await userEvent.keyboard("{Escape}");
  await expect.element(map()).toHaveFocus();
});

test("Escape dismisses a focused pinned preview before clearing the selected place", async () => {
  await open(`/fixture-land?x=-80&y=-100&res=0.5&sel=${DOOR}`);
  await expect.element(card()).toBeVisible();
  await repeatUntil(tapMap, () => figure().elements().length > 0);
  const openPreview = page.getByRole("button", { name: en.interior.openPreview });
  openPreview.element().focus();
  await expect.element(openPreview).toHaveFocus();

  await userEvent.keyboard("{Escape}");
  await expect.element(figure()).not.toBeInTheDocument();
  expect(param("sel")).toBe(DOOR);
  await expect.element(card()).toBeVisible();

  await userEvent.keyboard("{Escape}");
  await expect.element(card()).not.toBeInTheDocument();
  await expect.poll(() => param("sel")).toBeNull();
});

test("on a phone Back and Forward within the region keep the page where it is scrolled, as Close does", async () => {
  await page.viewport(390, 844);
  // Not open(): below 64 rem the legend and its summary are closed.
  await openApp(`/fixture-land?x=-80&y=-100&res=0.5&sel=${DOOR}`);
  await expect.element(card()).toBeVisible();
  await expect.poll(() => scrollY).toBeGreaterThan(0);
  await quiet();
  const scrolled = scrollY;
  await card().getByRole("button", { name: en.feature.open }).click();
  await expect.element(dialog("Entrance")).toBeVisible();
  // Chromium puts back an entry's scroll after a traversal by itself; other browsers may not, so
  // the test turns that off to see what the router does.
  history.scrollRestoration = "manual";

  history.back();
  await expect.element(dialog("Entrance")).not.toBeInTheDocument();
  await quiet();
  expect(scrollY).toBe(scrolled);
  history.forward();
  await expect.element(dialog("Entrance")).toBeVisible();
  await quiet();
  expect(scrollY).toBe(scrolled);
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

test("an entrance on the plan closes it, selects the entrance's pin and keeps the camera's zoom", async () => {
  await open("/fixture-land?x=-60&y=-60&res=0.5&floor=house.2");
  await expect.element(dialog()).toBeVisible();
  await page
    .getByRole("button", { name: fill(en.interior.pinOnLevel, { name: "Entrance", number: 1 }) })
    .click();
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  await expect.poll(() => param("sel")).toBe(DOOR);
  expect(param("floor")).toBeNull();
  await expect.element(card()).toBeVisible();
  await expect.poll(() => [param("x"), param("y")]).toEqual(["-100", "-152"]);
  expect(param("res")).toBe("0.5");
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

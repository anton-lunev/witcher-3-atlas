import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { act, expectNames, press } from "../agent/bridge.ts";
import { CROSSING, DOOR, prepare } from "../agent/fixture.ts";
import { fill, settled } from "../browser.ts";
import {
  card,
  clickMapUntil,
  counted,
  HIDDEN,
  map,
  openApp,
  param,
  pinFilter,
  restoreUrl,
  sel,
} from "../open-app.ts";
import { serveScene } from "./scene-fixture.ts";

beforeEach(prepare);
afterEach(async () => {
  vi.restoreAllMocks();
  restoreUrl();
  await page.viewport(414, 896);
});

const AT = "/fixture-land?x=100&y=50&res=0.5";
const toggle = () => page.getByRole("button", { name: en.scene.show, exact: true });
const button = (name: string) => page.getByRole("button", { name, exact: true });
const canvas = () => map().element().querySelector(".atlas-map-scene");
const open = async (url: string) => {
  await page.viewport(1920, 1080);
  const app = await openApp(url);
  await expect.element(counted()).toBeVisible();
  return app;
};
const openScene = async (url = `${AT}&tilt=50`) => {
  const app = await open(url);
  await expect.poll(canvas).not.toBeNull();
  await settled();
  return app;
};

test("a region without a 3D pack has no 3D controls, and its URL opens the 2D map", async () => {
  await open(`${AT}&tilt=50`);
  await expect.element(toggle()).not.toBeInTheDocument();
  expect(canvas()).toBeNull();
});

test("the 2D map asks for nothing of the 3D pack until 3D is turned on", async () => {
  const { sceneRequests } = await serveScene();
  await open(AT);
  await expect.element(toggle()).toHaveAttribute("aria-pressed", "false");
  await settled();
  expect(sceneRequests()).toEqual([]);
  await toggle().click();
  await expect.poll(canvas).not.toBeNull();
  await expect.element(toggle()).toHaveAttribute("aria-pressed", "true");
  expect(sceneRequests().filter((url) => url.endsWith("/sheet.bin"))).toHaveLength(1);
});

test("3D keeps the place and the selection, and turning it off brings the 2D map back", async () => {
  await serveScene();
  await open(`${AT}&sel=${CROSSING}`);
  await expect.element(card()).toBeVisible();
  await settled();
  const place = () => ["x", "y", "res", "sel"].map(param);
  const before = place();
  await toggle().click();
  await expect.poll(canvas).not.toBeNull();
  await expect.poll(() => param("tilt")).toBe("50");
  await settled();
  expect(place()).toEqual(before);
  await expect.element(card()).toBeVisible();
  await toggle().click();
  await expect.poll(canvas).toBeNull();
  expect(param("tilt")).toBeNull();
  expect(place()).toEqual(before);
  await expect.element(card()).toBeVisible();
});

test("a pin of the atlas is selected in 3D, and not while its filter hides it", async () => {
  await serveScene();
  await openScene();
  await clickMapUntil(() => sel() === CROSSING);
  await expect.element(card()).toBeVisible();
  map().element().focus();
  await userEvent.keyboard("{Escape}");
  await expect.poll(sel).toBeNull();
  await pinFilter("Signpost", "RoadSign").click();
  await expect.element(pinFilter("Signpost", "RoadSign")).toHaveAttribute(...HIDDEN);
  await settled();
  await map().click();
  await settled();
  expect(sel()).toBeNull();
});

test("the buttons and the keyboard turn and tilt the view, and the URL keeps it", async () => {
  await serveScene();
  await openScene();
  await expect.element(button(en.scene.north)).toBeDisabled();
  await button(en.scene.turnRight).click();
  await expect.poll(() => param("turn")).toBe("45");
  await button(en.scene.turnLeft).click();
  await button(en.scene.turnLeft).click();
  await expect.poll(() => param("turn")).toBe("315");
  await button(en.scene.north).click();
  await expect.poll(() => param("turn")).toBeNull();
  await button(en.scene.tiltLess).click();
  await expect.poll(() => param("tilt")).toBe("35");
  await button(en.scene.tiltMore).click();
  await expect.poll(() => param("tilt")).toBe("50");
  map().element().focus();
  await userEvent.keyboard("{Shift>}{ArrowRight}{/Shift}");
  await expect.poll(() => param("turn")).not.toBeNull();
  await userEvent.keyboard("{Shift>}{ArrowUp}{/Shift}");
  await expect.poll(() => param("tilt")).not.toBe("50");
});

test("an agent enters a cave, turns the underground map and returns to the surface", async () => {
  await serveScene();
  const mouth = "fixture-land/Entrance/fixture_cave_mouth";
  await openScene(`/fixture-land?x=-108&y=-100&res=0.5&tilt=50&sel=${mouth}`);
  await card().getByRole("button", { name: en.feature.goInside }).click();
  await expect.poll(() => param("floor")).toBe("cave.t");
  expect(param("tilt")).toBe("50");
  await expect.element(button(en.scene.surface)).toBeVisible();
  expectNames(en.scene.surface);
  await press(en.scene.turnRight);
  await expect.poll(() => param("turn")).toBe("45");
  await press(en.scene.surface);
  await expect.poll(() => param("floor")).toBeNull();
  expect(param("tilt")).toBe("50");
  expect(param("turn")).toBe("45");
});

test("Go inside keeps a mapped house in 3D and preserves the selected door", async () => {
  await serveScene();
  await openScene(`/fixture-land?x=-100&y=-150&res=0.5&tilt=50&sel=${DOOR}`);
  await card().getByRole("button", { name: en.feature.goInside }).click();
  await expect.element(button(en.scene.surface)).toBeVisible();
  expect(canvas()).not.toBeNull();
  expect(param("floor")).not.toBeNull();
  expect(param("tilt")).toBe("50");
  expect(sel()).toBe(DOOR);
});

test("Back leaves the 3D view that the button opened", async () => {
  await serveScene();
  const { router } = await open(AT);
  await settled();
  await toggle().click();
  await expect.poll(canvas).not.toBeNull();
  router.history.back();
  await expect.poll(canvas).toBeNull();
  await expect.element(toggle()).toHaveAttribute("aria-pressed", "false");
});

test("the 3D toggle follows the player across regions and a new visit until switched off", async () => {
  await serveScene();
  const first = await open(AT);
  await toggle().click();
  await expect.poll(canvas).not.toBeNull();
  await first.router.navigate({ to: "/$region", params: { region: "other-land" }, search: {} });
  await expect.poll(() => param("tilt")).toBe("50");
  await expect.element(toggle()).toHaveAttribute("aria-pressed", "true");
  await expect.poll(canvas).not.toBeNull();
  await first.screen.unmount();

  const again = await openScene("/fixture-land");
  await toggle().click();
  await expect.poll(canvas).toBeNull();
  await again.router.navigate({ to: "/$region", params: { region: "other-land" }, search: {} });
  await expect.element(toggle()).toHaveAttribute("aria-pressed", "false");
  await settled();
  expect(param("tilt")).toBeNull();
});

test("a shared camera takes precedence over the saved mode without changing it", async () => {
  await serveScene();
  localStorage.setItem("atlas.scene", "true");
  const flat = await open(AT);
  await settled();
  await expect.element(toggle()).toHaveAttribute("aria-pressed", "false");
  await flat.screen.unmount();
  await openScene(`${AT}&tilt=32&turn=75`);
  expect(param("tilt")).toBe("32");
  expect(param("turn")).toBe("75");
  expect(localStorage.getItem("atlas.scene")).toBe("true");
});

test("the region menu keeps 3D on for destinations with their own camera", async () => {
  await serveScene();
  await open(AT);
  await toggle().click();
  await expect.poll(canvas).not.toBeNull();
  await button(fill(en.region.switch, { name: "Fixture Land" })).click();
  const other = page.getByRole("menuitem", { name: "Fixture Crossing" });
  await expect.element(other).toHaveAttribute("href", "/other-land?x=20&y=10&res=4&tilt=50");
  await other.click();
  await expect.poll(() => location.pathname).toBe("/other-land");
  await expect.poll(canvas).not.toBeNull();
  await expect.element(toggle()).toHaveAttribute("aria-pressed", "true");
});

test.each([["overview.bin"], ["chunk.bin"]])(
  "a pack without its %s says so and leaves the 2D map working",
  async (missing) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await serveScene([missing]);
    await open(`${AT}&tilt=50`);
    await expect.element(page.getByText(en.scene.failed)).toBeVisible();
    expect(canvas()).toBeNull();
    expect(param("tilt")).toBeNull();
    await clickMapUntil(() => sel() === CROSSING);
    await button(en.scene.dismiss).click();
    await expect.element(page.getByText(en.scene.failed)).not.toBeInTheDocument();
  },
);

test("a browser without WebGL 2 says so and stays on the 2D map", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const { sceneRequests } = await serveScene();
  await open(AT);
  const real: unknown = Reflect.get(HTMLCanvasElement.prototype, "getContext");
  const spy = vi.spyOn(HTMLCanvasElement.prototype, "getContext");
  spy.mockImplementation(function (this: HTMLCanvasElement, ...args: Array<unknown>) {
    return args[0] === "webgl2" ? null : Reflect.apply(real as () => null, this, args);
  });
  await toggle().click();
  await expect.element(page.getByText(en.scene.unsupported)).toBeVisible();
  await expect.element(toggle()).toHaveAttribute("aria-pressed", "false");
  expect(sceneRequests()).toEqual([]);
});

test("an agent turns 3D on, moves the view and leaves it", async () => {
  await serveScene();
  await open(AT);
  expectNames(en.scene.show);
  await act({ ref: en.scene.show, action: "setPressed", args: [true] });
  await expect.poll(canvas).not.toBeNull();
  expectNames(
    en.scene.show,
    en.scene.north,
    en.scene.turnLeft,
    en.scene.turnRight,
    en.scene.tiltMore,
    en.scene.tiltLess,
  );
  await press(en.scene.turnRight);
  await expect.poll(() => param("turn")).toBe("45");
  await act({ ref: en.scene.show, action: "setPressed", args: [false] });
  await expect.poll(canvas).toBeNull();
});

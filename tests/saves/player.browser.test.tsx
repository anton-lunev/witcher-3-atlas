// The save's player marker and Follow player (docs/ui.md 6.26).
import { Schema } from "effect";
import OlMap from "ol/Map";
import type Feature from "ol/Feature";
import type Point from "ol/geom/Point";
import type VectorLayer from "ol/layer/Vector";
import type VectorSource from "ol/source/Vector";
import Style from "ol/style/Style";
import { afterEach, beforeEach, expect, type MockInstance, test, vi } from "vitest";
import { page } from "vitest/browser";
import { RegionId } from "../../src/data/schema.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import { zoomBy } from "../../src/map/motion.ts";
import { markerRotation, PLAYER_OVERLAY } from "../../src/saves/player-layer.ts";
import { openRegion, param, prepare } from "../agent/fixture.ts";
import { atRest, quiet, serve } from "../browser.ts";
import { historyIndex, openApp, restoreUrl } from "../open-app.ts";
import { clearSaves, PLAYER, SAVE_FILES, saveSource, storeSave } from "./save-fixture.ts";

let added: MockInstance<OlMap["addLayer"]>;
beforeEach(async () => {
  await prepare();
  await clearSaves();
  serve(SAVE_FILES);
  added = vi.spyOn(OlMap.prototype, "addLayer");
});
afterEach(async () => {
  vi.restoreAllMocks();
  restoreUrl();
  await clearSaves();
  await page.viewport(1920, 1080);
});

// A snapshot goes through IndexedDB and the decoder worker before Follow flies the camera there,
// which a loaded run stretches past the poll's default second.
const FOLLOWED = { timeout: 10_000 };

// The noninteractive overview can add its layer after the player map.
const regionMap = (): OlMap =>
  (added.mock.contexts as OlMap[]).findLast((map) => map.getInteractions().getLength() > 0)!;
const playerLayer = () =>
  regionMap()
    .getLayers()
    .getArray()
    .find((layer) => layer.get("overlay") === PLAYER_OVERLAY) as
    | VectorLayer<VectorSource<Feature<Point>>>
    | undefined;
const marker = () => playerLayer()?.getSource()?.getFeatures()[0];
const follow = () => page.getByRole("button", { name: en.save.followPlayer });

test("the marker sits on the player, turned by the save's yaw as the game's map turns it", async () => {
  await storeSave();
  await openRegion("/fixture-land?x=0&y=0&res=1");
  await expect
    .poll(() => marker()?.getGeometry()?.getCoordinates(), FOLLOWED)
    .toEqual([PLAYER.x, PLAYER.y]);
  const style = marker()?.getStyle();
  const image = style instanceof Style ? style.getImage() : undefined;
  // A yaw of 90 faces west: the game draws its pin at -yaw, clockwise.
  expect(image?.getRotation()).toBeCloseTo(-Math.PI / 2);
  expect(markerRotation(90)).toBeCloseTo(-Math.PI / 2);
  expect(markerRotation(-45)).toBeCloseTo(Math.PI / 4);
});

test("the marker remeasures the label when a pending map font arrives", async () => {
  let loaded = (): void => {};
  const pending = new Promise<FontFaceSet>((resolve) => {
    loaded = () => resolve(document.fonts);
  });
  vi.spyOn(document.fonts, "ready", "get").mockReturnValue(pending);
  vi.spyOn(document.fonts, "status", "get").mockReturnValue("loading");
  const root = document.documentElement;
  const font = () => {
    const style = marker()?.getStyle();
    return style instanceof Style ? style.getText()?.getFont() : undefined;
  };
  root.style.setProperty("--font-w3", "monospace");
  try {
    await storeSave();
    await openRegion("/fixture-land?x=0&y=0&res=1");
    await expect.poll(font, FOLLOWED).toContain("monospace");
  } finally {
    root.style.removeProperty("--font-w3");
    loaded();
  }
  await pending;
  expect(font()).toContain("Sofia Sans");
});

test("the marker waits for the game's Player art, so no stand-in shows first", async () => {
  const symbols = "data/pins/symbols.5555555555555555.json";
  let answer: (response: Response) => void = () => {};
  const held = new Promise<Response>((resolve) => {
    answer = resolve;
  });
  const fetched = serve({
    ...SAVE_FILES,
    "/atlas.json": { ...(SAVE_FILES["/atlas.json"] as object), pinSymbols: symbols },
  });
  const served = fetched.getMockImplementation();
  fetched.mockImplementation((input, init) =>
    String(input instanceof Request ? input.url : input).endsWith(symbols)
      ? held
      : (served?.(input, init) ?? Promise.reject(new Error("no fetch"))),
  );
  await storeSave();
  await openApp("/fixture-land?x=0&y=0&res=1");
  await expect.poll(() => playerLayer(), FOLLOWED).toBeDefined();
  await quiet();
  expect(marker()).toBeUndefined();
  // A failed file settles it: the stand-in triangle then shows.
  answer(new Response("no", { status: 404 }));
  await expect
    .poll(() => marker()?.getGeometry()?.getCoordinates(), FOLLOWED)
    .toEqual([PLAYER.x, PLAYER.y]);
});

test("a world the atlas doesn't map draws no marker and offers no Follow player", async () => {
  const { region: _, ...unplaced } = saveSource().player;
  await storeSave(saveSource({ player: unplaced }));
  await openRegion("/fixture-land?x=0&y=0&res=1");
  await quiet();
  expect(playerLayer()).toBeDefined();
  expect(marker()).toBeUndefined();
  await expect.element(follow()).not.toBeInTheDocument();
});

test("Manual marks only hides the marker", async () => {
  localStorage.setItem("atlas.saveChoice", JSON.stringify({ mode: "manual" }));
  await storeSave();
  await openRegion("/fixture-land?x=0&y=0&res=1");
  await quiet();
  expect(marker()).toBeUndefined();
});

test("Follow player centres the map, the zoom buttons keep it, and a pan turns it off", async () => {
  await storeSave();
  await openRegion("/fixture-land?x=0&y=0&res=0.25");
  await expect.element(follow()).toHaveAttribute("aria-pressed", "false");
  await follow().click();
  await expect
    .poll(() => [param("x"), param("y")], FOLLOWED)
    .toEqual([String(PLAYER.x), String(PLAYER.y)]);
  expect(localStorage.getItem("atlas.followPlayer")).toBe("true");
  // Zoomed in already: Follow only centres.
  expect(param("res")).toBe("0.25");
  const label = () => {
    const style = marker()?.getStyle();
    return style instanceof Style ? style.getText() : undefined;
  };
  expect(label()?.getText()).toBe(en.save.playerMarker);
  expect(label()?.getDeclutterMode()).toBe("obstacle");
  const across = label()?.getOffsetX();
  expect(Math.abs(across!)).toBeLessThanOrEqual(0.5);
  // Below the arrow at any heading (tests/saves/player-label.browser.test.ts measures the gap).
  const below = label()?.getOffsetY();
  expect(below).toBeGreaterThan(0);
  // A zoom about the centre leaves the player in the middle.
  zoomBy(regionMap().getView(), 1);
  await expect.poll(() => param("res"), FOLLOWED).not.toBe("0.25");
  await quiet();
  await expect.element(follow()).toHaveAttribute("aria-pressed", "true");
  expect(label()?.getOffsetX()).toBe(across);
  expect(label()?.getOffsetY()).toBe(below);
  // A drag moves the centre off the player.
  regionMap()
    .getView()
    .setCenter([PLAYER.x + 60, PLAYER.y]);
  await expect.element(follow()).toHaveAttribute("aria-pressed", "false");
  expect(localStorage.getItem("atlas.followPlayer")).toBe("false");
});

test("the first follow from the whole region zooms in to a middle level, never to the closest", async () => {
  await storeSave();
  await openRegion("/fixture-land");
  const view = regionMap().getView();
  expect(view.getZoom()).toBe(0);
  await follow().click();
  await expect
    .poll(() => [param("x"), param("y")], FOLLOWED)
    .toEqual([String(PLAYER.x), String(PLAYER.y)]);
  await quiet();
  expect(view.getZoom()).toBe(2);
  expect(view.getZoom()).toBeLessThan(view.getMaxZoom());
  // A later snapshot keeps the user's zoom, even zoomed back out.
  zoomBy(view, -1);
  await quiet();
  await storeSave(saveSource({ syncedAt: 2 }));
  await quiet();
  expect(view.getZoom()).toBe(1);
  await expect.element(follow()).toHaveAttribute("aria-pressed", "true");
});

test("a new snapshot moves a following map, and a selection stops it", async () => {
  localStorage.setItem("atlas.followPlayer", "true");
  await storeSave();
  await openRegion("/fixture-land?x=0&y=0&res=1");
  await expect.poll(() => param("x"), FOLLOWED).toBe(String(PLAYER.x));
  await storeSave(saveSource({ syncedAt: 2, player: { ...saveSource().player, x: -60, y: 10 } }));
  await expect.poll(() => [param("x"), param("y")], FOLLOWED).toEqual(["-60", "10"]);
  await expect.element(follow()).toHaveAttribute("aria-pressed", "true");
  const url = new URL(location.href);
  url.searchParams.set("sel", "fixture-land/RoadSign/fixture_crossing");
  history.pushState(history.state, "", url);
  dispatchEvent(new PopStateEvent("popstate", { state: history.state }));
  await expect.element(follow()).toHaveAttribute("aria-pressed", "false");
});

test("a following map switches to the region the player is in", async () => {
  localStorage.setItem("atlas.followPlayer", "true");
  await storeSave(
    saveSource({
      player: { ...saveSource().player, region: Schema.decodeSync(RegionId)("other-land") },
    }),
  );
  const before = historyIndex();
  await openApp("/fixture-land?x=0&y=0&res=1");
  await expect.poll(() => location.pathname, FOLLOWED).toBe("/other-land");
  // The switch replaces the entry: Back doesn't return to a region Follow left.
  expect(historyIndex()).toBe(before);
  await expect
    .poll(() => [param("x"), param("y")], FOLLOWED)
    .toEqual([String(PLAYER.x), String(PLAYER.y)]);
  await expect
    .poll(() => marker()?.getGeometry()?.getCoordinates(), FOLLOWED)
    .toEqual([PLAYER.x, PLAYER.y]);
  await expect.element(follow()).toHaveAttribute("aria-pressed", "true");
});

// Counts the moveend events that arrive with no animation running: where Follow checks the centre.
const restingMoveEnds = () => {
  const map = regionMap();
  const count = { value: 0 };
  map.on("moveend", () => {
    if (!map.getView().getAnimating()) count.value += 1;
  });
  return count;
};
const playerPixel = (x = PLAYER.x, y = PLAYER.y) =>
  regionMap().getPixelFromCoordinate([x, y]) ?? [Infinity, 0];
const overMap = () => regionMap().getTargetElement()?.getBoundingClientRect() ?? new DOMRect();

test("on a phone Follow puts the player in the map above the sheet, not under it", async () => {
  localStorage.setItem("atlas.followPlayer", "true");
  await page.viewport(390, 844);
  await storeSave();
  await openRegion("/fixture-land?x=0&y=0&res=1");
  const handle = page.getByRole("button", { name: en.layout.handle });
  await handle.click();
  await expect.poll(() => handle.element().getAttribute("data-snap-point")).toBe("0.5");
  // Follow reads where the sheet covers the map when the snapshot arrives, so the sheet must have settled.
  await atRest(handle.element().closest('[role="dialog"]')!);
  // A new snapshot places the player again, now beside the raised sheet.
  const ends = restingMoveEnds();
  await storeSave(saveSource({ syncedAt: 2 }));
  // The raised sheet covers the lower half; the window's middle is at its top edge.
  await expect.poll(() => playerPixel()[1], FOLLOWED).toBeLessThan(innerHeight / 2 - 100);
  await expect.poll(() => ends.value, FOLLOWED).toBeGreaterThan(0);
  expect(playerPixel()[1]).toBeGreaterThan(0);
  expect(localStorage.getItem("atlas.followPlayer")).toBe("true");
});

test("in a landscape phone Follow stays on and puts the player clear of the controls over the map", async () => {
  await page.viewport(844, 390);
  await storeSave();
  await openRegion("/fixture-land?x=0&y=0&res=1");
  await quiet();
  // Turned on once the page has settled: the side layout resizes the map while it opens.
  const ends = restingMoveEnds();
  await follow().click();
  await expect.poll(() => ends.value, FOLLOWED).toBeGreaterThan(0);
  await expect.element(follow()).toHaveAttribute("aria-pressed", "true");
  const box = overMap();
  const [x = 0, y = 0] = playerPixel();
  const at = { x: box.left + x, y: box.top + y };
  // The side panel lies beside the map, so only the controls over it can hide the player.
  const covered = [...document.querySelectorAll("[data-map-cover]")].some((cover) => {
    const rect = cover.getBoundingClientRect();
    return rect.left <= at.x && at.x <= rect.right && rect.top <= at.y && at.y <= rect.bottom;
  });
  expect(covered).toBe(false);
  expect(localStorage.getItem("atlas.followPlayer")).toBe("true");
});

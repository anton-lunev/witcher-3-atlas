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
import { quiet, serve } from "../browser.ts";
import { openApp, restoreUrl } from "../open-app.ts";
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

const lastMap = () => added.mock.contexts.at(-1) as OlMap;
const playerLayer = () =>
  lastMap()
    .getLayers()
    .getArray()
    .find((layer) => layer.get("overlay") === PLAYER_OVERLAY) as
    | VectorLayer<VectorSource<Feature<Point>>>
    | undefined;
const marker = () => playerLayer()?.getSource()?.getFeatures()[0];
const follow = () => page.getByRole("checkbox", { name: en.save.followPlayer });

test("the marker sits on the player, turned by the save's yaw as the game's map turns it", async () => {
  await storeSave();
  await openRegion("/fixture-land?x=0&y=0&res=1");
  await expect.poll(() => marker()?.getGeometry()?.getCoordinates()).toEqual([PLAYER.x, PLAYER.y]);
  const style = marker()?.getStyle();
  const image = style instanceof Style ? style.getImage() : undefined;
  // A yaw of 90 faces west: the game draws its pin at -yaw, clockwise.
  expect(image?.getRotation()).toBeCloseTo(-Math.PI / 2);
  expect(markerRotation(90)).toBeCloseTo(-Math.PI / 2);
  expect(markerRotation(-45)).toBeCloseTo(Math.PI / 4);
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
  await openRegion("/fixture-land?x=0&y=0&res=1");
  await expect.element(follow()).not.toBeChecked();
  await follow().click();
  await expect.poll(() => [param("x"), param("y")]).toEqual([String(PLAYER.x), String(PLAYER.y)]);
  expect(localStorage.getItem("atlas.followPlayer")).toBe("true");
  // A zoom about the centre leaves the player in the middle.
  zoomBy(lastMap().getView(), 1);
  await expect.poll(() => param("res")).not.toBe("1");
  await quiet();
  await expect.element(follow()).toBeChecked();
  // A drag moves the centre off the player.
  lastMap()
    .getView()
    .setCenter([PLAYER.x + 60, PLAYER.y]);
  await expect.element(follow()).not.toBeChecked();
  expect(localStorage.getItem("atlas.followPlayer")).toBe("false");
});

test("a new snapshot moves a following map, and a selection stops it", async () => {
  localStorage.setItem("atlas.followPlayer", "true");
  await storeSave();
  await openRegion("/fixture-land?x=0&y=0&res=1");
  await expect.poll(() => param("x")).toBe(String(PLAYER.x));
  await storeSave(saveSource({ syncedAt: 2, player: { ...saveSource().player, x: -60, y: 10 } }));
  await expect.poll(() => [param("x"), param("y")]).toEqual(["-60", "10"]);
  await expect.element(follow()).toBeChecked();
  const url = new URL(location.href);
  url.searchParams.set("sel", "fixture-land/RoadSign/fixture_crossing");
  history.pushState(history.state, "", url);
  dispatchEvent(new PopStateEvent("popstate", { state: history.state }));
  await expect.element(follow()).not.toBeChecked();
});

test("a following map switches to the region the player is in", async () => {
  localStorage.setItem("atlas.followPlayer", "true");
  await storeSave(
    saveSource({
      player: { ...saveSource().player, region: Schema.decodeSync(RegionId)("other-land") },
    }),
  );
  await openApp("/fixture-land?x=0&y=0&res=1");
  await expect.poll(() => location.pathname).toBe("/other-land");
  await expect.poll(() => [param("x"), param("y")]).toEqual([String(PLAYER.x), String(PLAYER.y)]);
  await expect.poll(() => marker()?.getGeometry()?.getCoordinates()).toEqual([PLAYER.x, PLAYER.y]);
  await expect.element(follow()).toBeChecked();
});

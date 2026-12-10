// The fixture region with places, floor plans, quests and merchants together, for the agent and contrast tests.
import { Schema } from "effect";
import { expect } from "vitest";
import { page } from "vitest/browser";
import { MerchantsFile, QuestIndex, StringsFile } from "../../src/data/schema.ts";
import { layerOf, manifestOf, quiet, recordImages, serve } from "../browser.ts";
import { featureJson, FIXTURE_INTERIORS } from "../builders.ts";
import { openApp, saveUrl, showing } from "../open-app.ts";
import { merchantStrings, merchants } from "../merchants/data.ts";
import { index, strings } from "../quests/data.ts";

export const DOOR = "fixture-land/Entrance/fixture_house_door";
export const CROSSING = "fixture-land/RoadSign/fixture_crossing";

const manifest = manifestOf("fixture-land", [
  { ...layerOf("regional"), resolutions: [1, 0.5] },
  { ...layerOf("outdoor"), resolutions: [1, 0.5] },
]);

export const PLACES = [
  featureJson("fixture_crossing", "RoadSign", 100, 50, { nameStringId: "9000001" }),
  featureJson("fixture_cave_mouth", "Entrance", -108, -100),
  featureJson("fixture_house_door", "Entrance", -100, -152, { z: 21 }),
];

const worldArt = (stem: string) =>
  [1, 2, 3].map((ratio) => `data/ui/${stem}.${String(ratio).repeat(16)}.svg`);

export const FILES: Readonly<Record<string, unknown>> = {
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
    worldView: "data/world-view.ffffffffffffffff.json",
  },
  "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json": {
    ...manifest,
    files: {
      ...manifest.files,
      interiors: "interiors.9999999999999999.json",
      quests: "quests.0123456789abcdef.json",
      merchants: "merchants.fedcba9876543210.json",
    },
  },
  "/data/regions/fixture-land/features.0000000000000000.json": {
    region: "fixture-land",
    features: PLACES,
  },
  "/data/regions/fixture-land/interiors.9999999999999999.json": {
    region: "fixture-land",
    interiors: FIXTURE_INTERIORS,
  },
  "/data/regions/fixture-land/quests.0123456789abcdef.json": Schema.encodeSync(QuestIndex)(index),
  "/data/regions/fixture-land/merchants.fedcba9876543210.json":
    Schema.encodeSync(MerchantsFile)(merchants),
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
  "/data/world-view.ffffffffffffffff.json": {
    source: {
      bundle: "startup.bundle",
      depotPath: "gameplay/gui_new/swf/worldmap/panel_worldmap.redswf",
      recordIndex: 0,
      contentHash: "0123456789abcdef",
    },
    view: [-100, -50, 200, 100],
    backdrop: { files: worldArt("world-backdrop"), box: [-400, -300, 800, 600] },
    edge: { files: worldArt("world-edge"), box: [-400, -300, 800, 600] },
    hubs: [
      {
        hub: "fixture_land",
        region: "fixture-land",
        nameStringId: "9000000",
        rest: { files: worldArt("world-fixture_land-rest"), box: [-100, -50, 200, 100] },
        hover: { files: worldArt("world-fixture_land-hover"), box: [-100, -50, 200, 100] },
        label: { box: [100, -20, 300, 40], align: "left", size: 26 },
      },
    ],
  },
  "/data/strings/en.cccccccccccccccc.json": {
    locale: "en",
    strings: {
      "9000000": "Fixture Land",
      "9000001": "Fixture Crossing",
      "9000200": "Entrance",
      "9000201": "Signpost",
      ...Schema.encodeSync(StringsFile)(strings).strings,
      ...Schema.encodeSync(StringsFile)(merchantStrings).strings,
    },
  },
};

/** Serves the fixture at 1920 × 1080, the game's screen; call from `beforeEach`. */
export const prepare = async (): Promise<void> => {
  saveUrl();
  localStorage.clear();
  // A floor in the URL opens its plan in the dialog while indoor maps are off.
  localStorage.setItem("atlas.interiorsOnMap", "false");
  await page.viewport(1920, 1080);
  serve(FILES);
  recordImages();
};

/** Opens the region at `url` and waits until the pins are counted and the map has settled. */
export const openRegion = async (url: string): Promise<void> => {
  await openApp(url);
  await expect.element(showing(3, 3)).toBeVisible();
  await quiet();
};

export const param = (name: string): string | null =>
  new URLSearchParams(location.search).get(name);

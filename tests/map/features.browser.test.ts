import { Schema } from "effect";
import type { FeatureLike } from "ol/Feature";
import OlMap from "ol/Map";
import { unByKey } from "ol/Observable";
import View from "ol/View";
import VectorLayer from "ol/layer/Vector";
import Point from "ol/geom/Point";
import { Projection } from "ol/proj";
import { Style } from "ol/style";
import type Cluster from "ol/source/Cluster";
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { page } from "vitest/browser";
import { FeatureId, FloorId, InteriorId, QuestId, WorldPosition } from "../../src/data/schema.ts";
import { indoorAt } from "../../src/interiors/plans.ts";
import {
  clusterMembers,
  createFeatureLayer,
  drawnClusters,
  pinInkBox,
  pinsNear,
  pinsNearExtent,
  placeRanks,
  refreshLayerTokens,
  setLayerArt,
  setLayerFeatures,
  setLayerFilters,
  setLayerGrouping,
  setLayerHover,
  setLayerIndoor,
  setLayerLabels,
  setLayerProgress,
  setLayerRegionPins,
  setLayerSelection,
  setLayerSplitResolution,
  splitResolution,
} from "../../src/map/features.ts";
import { GLIDE_MS } from "../../src/map/pin-motion.ts";
import { createPlaceLabels } from "../../src/map/place-labels.ts";
import { shownLevelsOf, updateShownLevels, watchShownLevels } from "../../src/map/shown-levels.ts";
import type { Marker } from "../../src/quests/model.ts";
import {
  createObjectiveLayer,
  glidingStarts,
  groupPointsNear,
  nudgeStart,
  restingMark,
  setObjectiveMarkers,
} from "../../src/quests/objective-layer.ts";
import { createPlayerLayer, setPlayer } from "../../src/saves/player-layer.ts";
import { pinAt, startAt } from "../../src/map/selection.ts";
import type { Feature as AtlasFeature } from "../../src/data/schema.ts";
import type { PinArtSet } from "../../src/map/pin-art.ts";
import type { Filters } from "../../src/state/preferences.ts";
import { EMPTY_ALIASES } from "../../src/state/feature-progress.ts";
import { EMPTY_PROGRESS, featureProgressKey, setFound } from "../../src/state/progress-model.ts";
import "../../src/index.css";
import { pinArtSet } from "../browser.ts";
import { feature, FIXTURE_INTERIORS, index } from "../builders.ts";

const FEATURES = [
  feature("a", "NoticeBoard", 0, 0),
  feature("b", "NoticeBoard", 24, 0),
  feature("c", "Whetstone", 100, 100),
  feature("d", "NoticeBoard", 102, 100),
  feature("e", "Rift", -100, 100),
  feature("f", "Entrance", -100, -100, { expansion: "hearts-of-stone" }),
];

// Entrance has no symbol here: it is drawn as a badge of one
const ART: PinArtSet = await pinArtSet(["NoticeBoard", "Whetstone", "Rift"], [310, 300]);
const DEFAULT: Filters = { hiddenCategories: ["hidden"], hiddenExpansions: [] };

const mounted: Array<{ map: OlMap; target: HTMLElement }> = [];
// The desktop's place-name size; phone widths draw names smaller (docs/ui.md section 7.6).
beforeEach(async () => {
  await page.viewport(1280, 800);
});
afterEach(async () => {
  await page.viewport(414, 896);
  for (const { map, target } of mounted.splice(0)) {
    map.setTarget(undefined);
    target.remove();
  }
  document.documentElement.style.removeProperty("--w3-row");
});
const settled = (map: OlMap): Promise<void> =>
  new Promise((resolve) => map.once("rendercomplete", () => resolve()));
const mount = async (
  filters: Filters = DEFAULT,
  features: ReadonlyArray<AtlasFeature> = FEATURES,
  separateLabels = false,
) => {
  const target = document.createElement("div");
  target.style.cssText = "width:400px;height:400px;position:absolute;left:0;top:0";
  document.body.append(target);
  const layer = createFeatureLayer(features, filters, ART, false, separateLabels);
  const view = new View({
    projection: new Projection({ code: "atlas:test", units: "m", extent: [-256, -256, 256, 256] }),
    center: [0, 0],
    resolution: 1,
    ...(separateLabels ? { constrainOnlyCenter: true, maxResolution: 8 } : {}),
  });
  const map = new OlMap({ target, view, controls: [], layers: [layer] });
  mounted.push({ map, target });
  await settled(map);
  const redraw = async (change: () => void): Promise<void> => {
    change();
    await settled(map);
  };
  /** The colour, with alpha, drawn `right` CSS pixels to the right of a world position. */
  const colourAt = (x: number, y: number, right: number): Array<number> => {
    const canvas = target.querySelector("canvas")!;
    const ratio = canvas.width / 400;
    const [px, py] = map.getPixelFromCoordinate([x, y]);
    return [
      ...canvas
        .getContext("2d")!
        .getImageData(Math.round((px! + right) * ratio), Math.round(py! * ratio), 1, 1).data,
    ];
  };
  /** The drawn pixels in a box of CSS px relative to a world position. */
  const inkIn = (
    x: number,
    y: number,
    left: number,
    top: number,
    right: number,
    bottom: number,
  ) => {
    const canvas = target.querySelector("canvas")!;
    const ratio = canvas.width / 400;
    const [px, py] = map.getPixelFromCoordinate([x, y]);
    const { data } = canvas
      .getContext("2d")!
      .getImageData(
        Math.round((px! + left) * ratio),
        Math.round((py! + top) * ratio),
        Math.round((right - left) * ratio),
        Math.round((bottom - top) * ratio),
      );
    return data.filter((_, index) => index % 4 === 3 && data[index]! > 0).length;
  };
  return { map, layer, redraw, colourAt, inkIn };
};
/** The clusters as strings of their members' tags, such as "ab". */
const groups = (layer: VectorLayer<Cluster>): Array<string> =>
  layer
    .getSource()!
    .getFeatures()
    .map((cluster) =>
      clusterMembers(cluster)
        .map((id) => id.split("/").at(-1))
        .join(""),
    )
    .sort();
const ORANGE = [255, 153, 0, 255];
const BADGE = [0, 0, 0, 191];

function drawPlaceNames(
  map: OlMap,
  layer: VectorLayer<Cluster>,
  labels: ReadonlyMap<FeatureId, string>,
) {
  setLayerArt(layer, undefined);
  setLayerGrouping(layer, false);
  setLayerLabels(layer, labels);
  const names = createPlaceLabels(layer);
  // Each drawn name's centre in CSS px from its pin.
  const placed = () =>
    new Promise<ReadonlyMap<string, readonly [number, number]>>((resolve) => {
      map.once("postrender", ({ frameState }) => {
        const ratio = frameState?.pixelRatio ?? 1;
        const boxes = frameState?.declutter?.["place-names"]?.all() ?? [];
        resolve(
          new Map(
            boxes.flatMap(({ minX, minY, maxX, maxY, value }) => {
              const [id] = clusterMembers(value);
              const geometry = value.getGeometry();
              if (id === undefined || !(geometry instanceof Point)) return [];
              const coordinate = geometry.getCoordinates();
              const [x = 0, y = 0] = map.getPixelFromCoordinate(coordinate);
              const centre = [
                (minX + maxX) / 2 / ratio - x,
                (minY + maxY) / 2 / ratio - y,
              ] as const;
              return [[id.split("/").at(-1) ?? id, centre] as const];
            }),
          ),
        );
      });
      map.render();
    });
  const drawn = () =>
    new Promise<ReadonlyArray<FeatureId>>((resolve) => {
      map.once("postrender", ({ frameState }) => {
        resolve(
          frameState?.declutter?.["place-names"]
            ?.all()
            .flatMap(({ value }) => clusterMembers(value)) ?? [],
        );
      });
      map.render();
    });
  map.addLayer(names.group);
  return { drawn, placed, names };
}

test("fast-travel names reach the farthest zoom and active places can show beyond the close tier", async () => {
  const travel = feature("west", "RoadSign", -18, 0);
  const town = feature("east", "RescuingTown", 18, 0);
  const { map, layer } = await mount(DEFAULT, [town, travel], true);
  const { drawn, names } = drawPlaceNames(
    map,
    layer,
    new Map([
      [travel.id, "Fixture Crossing"],
      [town.id, "Fixture Market"],
    ]),
  );
  expect(await drawn()).toEqual([travel.id]);
  const far = map.getView().getMaxResolution();
  map.getView().setResolution(far);
  expect(await drawn()).toEqual([travel.id]);
  setLayerFilters(layer, { ...DEFAULT, hiddenCategories: ["general"] });
  map.getView().setResolution(1.01);
  expect(await drawn()).toEqual([]);
  map.getView().setResolution(1);
  expect(await drawn()).toEqual([town.id]);
  map.getView().setResolution(far);
  expect(await drawn()).toEqual([]);
  setLayerSelection(layer, town.id);
  names.restyle();
  expect(await drawn()).toEqual([town.id]);
  setLayerSelection(layer, undefined);
  setLayerHover(layer, layer.getSource()?.getFeatures()[0]);
  names.restyle();
  expect(await drawn()).toEqual([town.id]);
});

test("a signpost keeps a fast-travel name its harbour and notice board repeat within 500 m", async () => {
  const travel = feature("sign", "RoadSign", 0, 150);
  const harbour = feature("harbour", "Harbor", 0, 10);
  const board = feature("board", "NoticeBoard", 120, 80);
  const west = feature("west", "Whetstone", -120, -100);
  const east = feature("east", "Whetstone", 100, -100);
  const { map, layer } = await mount(DEFAULT, [board, harbour, west, east, travel], true);
  const { drawn, names } = drawPlaceNames(
    map,
    layer,
    new Map([
      [travel.id, "Alder Port"],
      [harbour.id, "Alder Port"],
      [board.id, "The ALDER Port!"],
      [west.id, "Grindstone"],
      [east.id, "Grindstone"],
    ]),
  );
  expect([...(await drawn())].sort()).toEqual([travel.id, west.id, east.id].sort());
  setLayerSelection(layer, board.id);
  names.restyle();
  expect([...(await drawn())].sort()).toEqual([travel.id, west.id, east.id].sort());
  setLayerSelection(layer, undefined);
  setLayerFilters(layer, { ...DEFAULT, pinTypeOverrides: { RoadSign: false } });
  expect([...(await drawn())].sort()).toEqual([harbour.id, west.id, east.id].sort());
});

test("other equal names merge only within one building", async () => {
  const one = feature("one", "Whetstone", 0, 6);
  const same = feature("same", "Whetstone", 0, -6);
  const next = feature("next", "Whetstone", 0, -26);
  const { map, layer } = await mount(DEFAULT, [one, same, next], true);
  map.getView().setResolution(0.1);
  const { drawn } = drawPlaceNames(
    map,
    layer,
    new Map([
      [one.id, "Grindstone"],
      [same.id, "Grindstone"],
      [next.id, "Grindstone"],
    ]),
  );
  expect([...(await drawn())].sort()).toEqual([one.id, next.id].sort());
});

test("a settlement wins a duplicate name shared with another point of interest", async () => {
  const town = feature("town", "RescuingTown", 0, 6);
  const poi = feature("poi", "Entrance", 0, -6);
  const { map, layer } = await mount(DEFAULT, [poi, town], true);
  map.getView().setResolution(0.1);
  const { drawn } = drawPlaceNames(
    map,
    layer,
    new Map([
      [poi.id, "The Alder — Market"],
      [town.id, "Alder Market"],
    ]),
  );
  expect(await drawn()).toEqual([town.id]);
});

test("an ordinary name takes the first side clear of every pin, and none when no side is", async () => {
  const town = feature("town", "RescuingTown", 0, 0);
  const below = feature("below", "NoticeBoard", 0, -40);
  const { map, layer } = await mount(DEFAULT, [town, below], true);
  const { drawn, placed } = drawPlaceNames(map, layer, new Map([[town.id, "Fixture Market"]]));
  const [right = 0, down = 0] = (await placed()).get("town") ?? [];
  expect(right).toBeGreaterThan(40);
  expect(Math.abs(down)).toBeLessThan(4);
  // Pins on every side: pins come first, so the name waits for a closer zoom.
  setLayerFeatures(layer, [
    town,
    below,
    feature("right", "NoticeBoard", 60, 0),
    feature("left", "NoticeBoard", -60, 0),
    feature("above", "NoticeBoard", 0, 40),
  ]);
  expect(await drawn()).toEqual([]);
});

test("no name runs over a quest mark, an ordinary name either", async () => {
  const sign = feature("sign", "RoadSign", 0, 0);
  const town = feature("town", "RescuingTown", 0, 120);
  const mark = (y: number): Marker => ({
    quest: Schema.decodeSync(QuestId)("A0000000-00000000-00000000-00000001"),
    source: "start",
    kind: "point",
    position: Schema.decodeSync(WorldPosition)({ x: 0, y, z: 0 }),
    radius: 0,
    conditional: false,
    floorId: undefined,
    featureId: undefined,
  });
  const { map, layer } = await mount(DEFAULT, [sign, town], true);
  map.addLayer(createObjectiveLayer([mark(-40), mark(80)]));
  const { placed } = drawPlaceNames(
    map,
    layer,
    new Map([
      [sign.id, "Fixture Crossing"],
      [town.id, "Fixture Market"],
    ]),
  );
  // A quest mark lies under each name's first side, below its pin: both take the next, right.
  const sides = await placed();
  for (const id of ["sign", "town"]) {
    const [right = 0, down = 0] = sides.get(id) ?? [];
    expect(right).toBeGreaterThan(40);
    expect(Math.abs(down)).toBeLessThan(4);
  }
});

test("a hub's name goes under quest marks as the last resort, drawn below them; no other name does", async () => {
  // Of four signposts the top quarter is the hub alone; the boards that rank it lie far off.
  const hub = feature("hub", "RoadSign", 0, 0);
  const quiet = feature("quiet", "RoadSign", -100, -120);
  const far = [
    [600, 600],
    [-600, 600],
  ].map(([x = 0, y = 0], step) => feature(`far${step}`, "RoadSign", x, y));
  const boards = [0, 1, 2].map((step) => feature(`board${step}`, "NoticeBoard", 150 - step, 150));
  const mark = (x: number, y: number): Marker => ({
    quest: Schema.decodeSync(QuestId)("A0000000-00000000-00000000-00000001"),
    source: "start",
    kind: "point",
    position: Schema.decodeSync(WorldPosition)({ x, y, z: 0 }),
    radius: 0,
    conditional: false,
    floorId: undefined,
    featureId: undefined,
  });
  // A quest mark on every side of both names.
  const around = (x: number, y: number) => [
    mark(x, y - 40),
    mark(x + 60, y),
    mark(x - 60, y),
    mark(x, y + 40),
  ];
  const { map, layer } = await mount(DEFAULT, [hub, quiet, ...far, ...boards], true);
  const marks = createObjectiveLayer([...around(0, 0), ...around(-100, -120)]);
  map.addLayer(marks);
  const { names, drawn, placed } = drawPlaceNames(
    map,
    layer,
    new Map([
      [hub.id, "Fixture Market"],
      [quiet.id, "Fixture Crossing"],
    ]),
  );
  await drawn();
  // The hub takes its first side, under the mark below; the quiet name waits.
  const sides = await placed();
  const [, hubDown = 0] = sides.get("hub") ?? [];
  expect(hubDown).toBeGreaterThan(20);
  expect(sides.has("quiet")).toBe(false);
  // The marks are painted over the hub's name.
  const cluster = layer
    .getSource()
    ?.getFeatures()
    .find((each) => clusterMembers(each)[0] === hub.id);
  if (cluster === undefined) throw new Error("no cluster for the hub");
  const zIndexes = names.group
    .getLayers()
    .getArray()
    .flatMap((names) =>
      names instanceof VectorLayer && names.getStyleFunction()?.(cluster, 1) !== undefined
        ? [names.getZIndex() ?? 0]
        : [],
    );
  expect(zIndexes).toHaveLength(1);
  expect(Math.max(...zIndexes)).toBeLessThan(marks.getZIndex() ?? 0);
});

test("a hovered name is drawn over the quest marks, the other fast-travel names under them", async () => {
  const sign = feature("sign", "RoadSign", 0, 0);
  const { map, layer } = await mount(DEFAULT, [sign], true);
  const { names } = drawPlaceNames(map, layer, new Map([[sign.id, "Fixture Crossing"]]));
  const marks = createObjectiveLayer([]).getZIndex() ?? 0;
  const cluster = layer
    .getSource()
    ?.getFeatures()
    .find((each) => clusterMembers(each)[0] === sign.id);
  if (cluster === undefined) throw new Error("no cluster for the signpost");
  // The layers that draw the name, by z, resting and then hovered.
  const drawing = () =>
    names.group
      .getLayers()
      .getArray()
      .flatMap((names) =>
        names instanceof VectorLayer && names.getStyleFunction()?.(cluster, 1) !== undefined
          ? [names.getZIndex() ?? 0]
          : [],
      );
  const [resting = Infinity] = drawing();
  expect(resting).toBeLessThan(marks);
  const scan = vi.spyOn(layer.getSource()!, "getFeatures");
  setLayerHover(layer, cluster);
  names.restyle();
  const [hovered = -Infinity] = drawing();
  expect(hovered).toBeGreaterThan(marks);
  expect(scan).not.toHaveBeenCalled();
});

test("a fast-travel name keeps clear of the save's player arrow and its name (docs/ui.md 6.26)", async () => {
  const sign = feature("sign", "RoadSign", 0, 0);
  const { map, layer } = await mount(DEFAULT, [sign], true);
  const { drawn, placed } = drawPlaceNames(map, layer, new Map([[sign.id, "Fixture Crossing"]]));
  await drawn();
  const [, alone = 0] = (await placed()).get("sign") ?? [];
  expect(alone).toBeGreaterThan(0);
  // A player who fast travelled stands on the signpost: the name leaves the side below.
  const player = createPlayerLayer();
  map.addLayer(player);
  setPlayer(player, { x: 0, y: 0, yaw: 0 }, undefined, "Player");
  await drawn();
  const [x = 0, y = 0] = (await placed()).get("sign") ?? [];
  expect(Math.abs(x) > 20 || y < 0).toBe(true);
  player.setVisible(false);
  await drawn();
  expect((await placed()).get("sign")?.[1]).toBe(alone);
});

test("hovering an ordinary name keeps it clear of the player", async () => {
  const town = feature("town", "RescuingTown", 0, 0);
  const { map, layer } = await mount(DEFAULT, [town], true);
  const player = createPlayerLayer();
  map.addLayer(player);
  setPlayer(player, { x: 0, y: -36, yaw: 0 }, undefined, "Player");
  const { placed, names } = drawPlaceNames(map, layer, new Map([[town.id, "Fixture Market"]]));
  const resting = (await placed()).get("town");
  expect(resting?.[0]).toBeGreaterThan(40);
  setLayerHover(layer, layer.getSource()?.getFeatures()[0]);
  names.restyle();
  expect((await placed()).get("town")).toEqual(resting);
});

test("a name takes a side inside the map's edges", async () => {
  // 30 px from the right edge: below and right would run past it.
  const sign = feature("sign", "RoadSign", 170, 0);
  const { map, layer } = await mount(DEFAULT, [sign], true);
  const { drawn, placed } = drawPlaceNames(map, layer, new Map([[sign.id, "Fixture Crossing"]]));
  // The first frame at rest reads the edges; the next draws by them.
  await drawn();
  const [right = 0] = (await placed()).get("sign") ?? [];
  expect(right).toBeLessThan(-40);
});

test("panning to another town replaces the old name before the gesture ends", async () => {
  const near = feature("near", "RescuingTown", 0, 0);
  const far = feature("far", "RescuingTown", 200, 0);
  const { map, layer, redraw } = await mount(DEFAULT, [near, far], true);
  await redraw(() => map.getView().setResolution(0.25));
  const measure = vi.spyOn(CanvasRenderingContext2D.prototype, "measureText");
  onTestFinished(() => measure.mockRestore());
  const { drawn } = drawPlaceNames(
    map,
    layer,
    new Map([
      [near.id, "Nearby Town"],
      [far.id, "Distant Town"],
    ]),
  );
  await drawn();
  expect(await drawn()).toContain(near.id);
  expect(measure).not.toHaveBeenCalledWith("Distant Town");
  map.getView().beginInteraction();
  map.getView().setResolution(0.125);
  map.getView().setCenter([200, 0]);
  expect(await drawn()).toEqual([far.id]);
  map.getView().endInteraction();
  await drawn();
  expect(await drawn()).toEqual([far.id]);
  expect(measure.mock.calls.filter(([text]) => text === "Distant Town")).toHaveLength(1);
  map.getView().setResolution(0.25);
  map.getView().setCenter([0, 200]);
  await drawn();
  expect(await drawn()).toEqual([]);
  // A stale placement in an empty view used to keep requesting frames indefinitely.
  const frame = vi.fn();
  map.once("postrender", frame);
  await new Promise(requestAnimationFrame);
  expect(frame).not.toHaveBeenCalled();
});

test("a pinch shows ordinary names on the first eligible frame even with a fast-travel plan", async () => {
  const sign = feature("sign", "RoadSign", -120, 100);
  const town = feature("town", "RescuingTown", 40, 0);
  const { map, layer, redraw } = await mount(DEFAULT, [sign, town], true);
  const view = map.getView();
  await redraw(() => view.setResolution(1.1));
  const { drawn } = drawPlaceNames(
    map,
    layer,
    new Map([
      [sign.id, "Signpost"],
      [town.id, "Town"],
    ]),
  );
  await drawn();
  expect(await drawn()).toEqual([sign.id]);
  view.beginInteraction();
  view.setResolution(0.95);
  expect(await drawn()).toContain(town.id);
  view.endInteraction();
});

test("a name beyond the map's edge is placed too, so a pan brings it in before the view rests", async () => {
  const near = feature("near", "RoadSign", 0, 0);
  // 130 px past the right edge: every side of its name lies wholly outside the map.
  const far = feature("far", "RoadSign", 330, 0);
  const { map, layer } = await mount(DEFAULT, [near, far], true);
  const { drawn } = drawPlaceNames(
    map,
    layer,
    new Map([
      [near.id, "Fixture Crossing"],
      [far.id, "Fixture Ford"],
    ]),
  );
  await drawn();
  await drawn();
  // OpenLayers' animation reads Date.now(): a held clock stops the pan at 450 of its 600 ms.
  let now = Date.now();
  const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
  try {
    const view = map.getView();
    view.animate({ center: [160, 0], duration: 600 });
    now += 450;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(view.getCenter()![0]!).toBeGreaterThan(120);
    expect(view.getAnimating()).toBe(true);
    expect(await drawn()).toContain(far.id);
  } finally {
    clock.mockRestore();
  }
});

test("no name runs under a panel over the map, a fast-travel name either", async () => {
  const east = feature("east", "RoadSign", 60, 0);
  const west = feature("west", "RoadSign", -100, 0);
  const shop = feature("shop", "RescuingTown", 60, 100);
  const { map, layer } = await mount(DEFAULT, [east, west, shop], true);
  const { drawn } = drawPlaceNames(
    map,
    layer,
    new Map([
      [east.id, "Fixture Crossing"],
      [west.id, "Fixture Ford"],
      [shop.id, "Fixture Market"],
    ]),
  );
  expect([...(await drawn())].sort()).toEqual([east.id, west.id, shop.id].sort());
  // The right half of the 400 px map, as the open journal covers it.
  const panel = document.createElement("div");
  panel.dataset["mapCover"] = "right";
  panel.style.cssText = "position:absolute;left:200px;top:0;width:200px;height:400px";
  document.body.append(panel);
  try {
    // The first frame at rest reads the panels; the next draws by them.
    await drawn();
    expect(await drawn()).toEqual([west.id]);
  } finally {
    panel.remove();
  }
});

test("a fast-travel name takes the first side clear of pins, and waits for a closer zoom when none is", async () => {
  const travel = feature("sign", "RoadSign", 0, 0);
  const below = feature("below", "NoticeBoard", 0, -40);
  const { map, layer } = await mount(DEFAULT, [travel, below], true);
  const { placed, drawn, names } = drawPlaceNames(
    map,
    layer,
    new Map([[travel.id, "Fixture Crossing"]]),
  );
  const [right = 0, down = 0] = (await placed()).get("sign") ?? [];
  expect(right).toBeGreaterThan(40);
  expect(Math.abs(down)).toBeLessThan(4);
  // Pins on every side: pins come first, so the name is not drawn over one.
  setLayerFeatures(layer, [
    travel,
    below,
    feature("right", "NoticeBoard", 60, 0),
    feature("left", "NoticeBoard", -60, 0),
    feature("above", "NoticeBoard", 0, 40),
  ]);
  expect(await drawn()).toEqual([]);
  // Hovered, it shows anyway, over the pins.
  setLayerHover(
    layer,
    layer
      .getSource()
      ?.getFeatures()
      .find((cluster) => clusterMembers(cluster)[0] === travel.id),
  );
  names.restyle();
  expect(await drawn()).toEqual([travel.id]);
});

test("a signpost with more pins within 250 m places its name before a quieter one beside it", async () => {
  // z sorts after a by id, but three boards lie within 250 m of z and just beyond it from a.
  const quiet = feature("a", "RoadSign", 0, 0);
  const hub = feature("z", "RoadSign", 8, 0);
  const boards = [0, 1, 2].map((step) => feature(`board${step}`, "NoticeBoard", 181 - step, 173));
  const { map, layer } = await mount(DEFAULT, [quiet, hub, ...boards], true);
  map.getView().setResolution(2);
  const { placed } = drawPlaceNames(
    map,
    layer,
    new Map([
      [quiet.id, "Fixture Crossing"],
      [hub.id, "Fixture Market"],
    ]),
  );
  // The hub claims the default side below; the quiet name takes another or waits.
  const [, hubDown = 0] = (await placed()).get("z") ?? [];
  expect(hubDown).toBeGreaterThan(20);
});

test("a harbour with more pins within 250 m places its name before a pinless signpost beside it", async () => {
  // The signpost has the lower ID and the lower priority number, but no pin within 250 m of it.
  const quiet = feature("a", "RoadSign", 0, 0);
  const hub = feature("z", "Harbor", 8, 0);
  const boards = [0, 1, 2].map((step) => feature(`board${step}`, "NoticeBoard", 181 - step, 173));
  const { map, layer } = await mount(DEFAULT, [quiet, hub, ...boards], true);
  map.getView().setResolution(2);
  const { placed } = drawPlaceNames(
    map,
    layer,
    new Map([
      [quiet.id, "Fixture Crossing"],
      [hub.id, "Fixture Harbour"],
    ]),
  );
  const [, hubDown = 0] = (await placed()).get("z") ?? [];
  expect(hubDown).toBeGreaterThan(20);
});

const pause = () => new Promise((resolve) => setTimeout(resolve, 60));
const coverPanel = (): HTMLElement => {
  // The right half of the 400 px map.
  const panel = document.createElement("div");
  panel.dataset["labelCover"] = "";
  panel.style.cssText = "position:absolute;left:200px;top:0;width:200px;height:400px";
  return panel;
};

test("names respect a panel that opened while they were hidden", async () => {
  const east = feature("east", "RoadSign", 60, 0);
  const { map, layer } = await mount(DEFAULT, [east], true);
  const { drawn, names } = drawPlaceNames(map, layer, new Map([[east.id, "Fixture Crossing"]]));
  expect(await drawn()).toEqual([east.id]);
  names.group.setVisible(false);
  const wrapper = document.createElement("div");
  wrapper.append(coverPanel());
  document.body.append(wrapper);
  try {
    await drawn();
    names.group.setVisible(true);
    await drawn();
    expect(await drawn()).toEqual([]);
  } finally {
    wrapper.remove();
  }
});

test("a name follows a panel that moves without resizing and reuses its bounds on hover", async () => {
  const east = feature("east", "RoadSign", 100, 0);
  const { map, layer } = await mount(DEFAULT, [east], true);
  const { drawn, names } = drawPlaceNames(map, layer, new Map([[east.id, "Fixture Crossing"]]));
  const wrapper = document.createElement("div");
  const panel = coverPanel();
  wrapper.append(panel);
  expect(await drawn()).toEqual([east.id]);
  document.body.append(wrapper);
  try {
    await pause();
    await drawn();
    expect(await drawn()).toEqual([]);
    panel.style.left = "0px";
    await pause();
    await drawn();
    expect(await drawn()).toEqual([east.id]);
    const bounds = vi.spyOn(panel, "getBoundingClientRect");
    setLayerHover(layer, layer.getSource()!.getFeatures()[0]);
    names.restyle();
    expect(await drawn()).toEqual([east.id]);
    expect(bounds).not.toHaveBeenCalled();
  } finally {
    wrapper.remove();
  }
});

test("a place's rank is the same before and after the merchant list loads, and with a merchant type hidden", async () => {
  const sign = feature("sign", "RoadSign", 0, 0);
  const board = feature("board", "NoticeBoard", 0, 50);
  const player = feature("player", "GwentPlayer", 50, 0);
  const merchant = feature("merchant", "Shopkeeper", 50, 0);
  const region = [sign, board, player];
  const { layer } = await mount(DEFAULT, region, true);
  setLayerRegionPins(layer, region);
  const before = placeRanks(layer).scores.get(sign.id);
  // Loaded, the merchant's pin stands in for its Gwent player's.
  setLayerFeatures(layer, [sign, board, merchant]);
  const loaded = placeRanks(layer).scores.get(sign.id);
  // With the merchant's type hidden, the Gwent player's pin is back beside it.
  setLayerFeatures(layer, [sign, board, player, merchant]);
  setLayerFilters(layer, { ...DEFAULT, pinTypeOverrides: { Shopkeeper: false } });
  const hidden = placeRanks(layer).scores.get(sign.id);
  expect([before, loaded, hidden]).toEqual([2, 2, 2]);
});

test("a top-ranked signpost name may cover low-value pins, never a pin a player clicks", async () => {
  const hub = feature("hub", "RoadSign", 0, 0);
  // Pins within 250 m that rank the hub first, far from its name.
  const boards = [0, 1, 2].map((step) => feature(`board${step}`, "NoticeBoard", 150 - step, 150));
  const quiet = feature("quiet", "RoadSign", -200, -150);
  const around = (tag: string, kind: string, x: number, y: number) => [
    feature(`${tag}below`, kind, x, y - 40),
    feature(`${tag}right`, kind, x + 60, y),
    feature(`${tag}left`, kind, x - 60, y),
    feature(`${tag}above`, kind, x, y + 40),
  ];
  const trees = [...around("h", "HollowTree", 0, 0), ...around("q", "HollowTree", -200, -150)];
  const { map, layer } = await mount(DEFAULT, [hub, quiet, ...boards, ...trees], true);
  const { placed, drawn } = drawPlaceNames(
    map,
    layer,
    new Map([
      [hub.id, "Fixture Market"],
      [quiet.id, "Fixture Crossing"],
    ]),
  );
  // The hub takes its first side over a hollow tree; the quiet name, not top-ranked, waits.
  const sides = await placed();
  const [, hubDown = 0] = sides.get("hub") ?? [];
  expect(hubDown).toBeGreaterThan(20);
  expect(sides.has("quiet")).toBe(false);
  // Notice boards on every side: the hub waits too.
  setLayerFeatures(layer, [hub, quiet, ...boards, ...around("h", "NoticeBoard", 0, 0)]);
  expect(await drawn()).not.toContain(hub.id);
});

test("a signpost's name may cover its own harbour's pin, which draws no name of its own", async () => {
  const sign = feature("sign", "RoadSign", 0, 0);
  const harbour = feature("harbour", "Harbor", 0, -40);
  const { map, layer } = await mount(DEFAULT, [sign, harbour], true);
  const { placed } = drawPlaceNames(
    map,
    layer,
    new Map([
      [sign.id, "Fixture Harbour"],
      [harbour.id, "Fixture Harbour"],
    ]),
  );
  // One destination, one name: the signpost's, on its default side below, over the harbour's pin.
  const sides = await placed();
  expect([...sides.keys()]).toEqual(["sign"]);
  const [, down = 0] = sides.get("sign") ?? [];
  expect(down).toBeGreaterThan(20);
});

test("a top-ranked name covers a lower-ranked signpost's pin, but never a higher-ranked one's", async () => {
  // Both rank in the top quarter of five; three boards within 250 m of the hub only put it first.
  const hub = feature("hub", "RoadSign", 0, 0);
  const lesser = feature("lesser", "RoadSign", 0, -40);
  const far = [
    [-240, 240],
    [240, -240],
    [-240, -240],
  ].map(([x = 0, y = 0], step) => feature(`far${step}`, "RoadSign", x, y));
  const extra = [0, 1, 2].map((step) => feature(`extra${step}`, "NoticeBoard", 180 - step, 170));
  // Boards on every other side of both, so each has one side left: the one over the other's pin.
  const boards = [
    [90, 0],
    [-90, 0],
    [0, 40],
    [90, -40],
    [-90, -40],
    [0, -80],
  ].map(([x = 0, y = 0], step) => feature(`board${step}`, "NoticeBoard", x, y));
  const all = [hub, lesser, ...far, ...extra, ...boards];
  const first = await mount(DEFAULT, all, true);
  const hubName = drawPlaceNames(first.map, first.layer, new Map([[hub.id, "Fixture Market"]]));
  // The hub's name takes its side below, over the lesser signpost's pin.
  const [, hubDown = 0] = (await hubName.placed()).get("hub") ?? [];
  expect(hubDown).toBeGreaterThan(20);
  // The lesser signpost's pin is the last resort: a hollow tree on the right is covered first.
  const tree = feature("tree", "HollowTree", 90, 0);
  setLayerFeatures(first.layer, [...all.filter((pin) => pin !== boards[0]), tree]);
  const [hubRight = 0, hubLevel = 0] = (await hubName.placed()).get("hub") ?? [];
  expect(hubRight).toBeGreaterThan(40);
  expect(Math.abs(hubLevel)).toBeLessThan(4);
  // Named alone, the lesser signpost's one side left lies over the hub's pin, so it waits.
  const second = await mount(DEFAULT, all, true);
  const lesserName = drawPlaceNames(
    second.map,
    second.layer,
    new Map([[lesser.id, "Fixture Crossing"]]),
  );
  expect(await lesserName.drawn()).toEqual([]);
});

test("a hub's name covers a lesser signpost's pin before a lesser hub's", async () => {
  // Of eight signposts the top quarter is the hub and the second; boards rank them, the minor third.
  const hub = feature("hub", "RoadSign", 0, 0);
  const second = feature("second", "RoadSign", 0, -40);
  const minor = feature("minor", "RoadSign", 90, 0);
  const far = [
    [600, 600],
    [-600, 600],
    [600, -600],
    [-600, -600],
    [0, 600],
  ].map(([x = 0, y = 0], step) => feature(`far${step}`, "RoadSign", x, y));
  const blocking = [feature("left", "NoticeBoard", -90, 0), feature("above", "NoticeBoard", 0, 40)];
  const hubOnly = [0, 1, 2].map((step) => feature(`hub${step}`, "NoticeBoard", -180 + step, 170));
  const secondOnly = feature("secondOnly", "NoticeBoard", 0, -285);
  const { map, layer } = await mount(
    DEFAULT,
    [hub, second, minor, ...far, ...blocking, ...hubOnly, secondOnly],
    true,
  );
  const { placed } = drawPlaceNames(map, layer, new Map([[hub.id, "Fixture Market"]]));
  // Below lies the second hub's pin, to the right the minor signpost's: the name goes right.
  const [right = 0, down = 0] = (await placed()).get("hub") ?? [];
  expect(right).toBeGreaterThan(40);
  expect(Math.abs(down)).toBeLessThan(4);
});

test("a top-ranked signpost name may cover a group's badge", async () => {
  const hub = feature("hub", "RoadSign", 0, 0);
  const boards = [0, 1, 2].map((step) => feature(`board${step}`, "NoticeBoard", 150 - step, 150));
  // Two boards a pixel apart on each side: grouped, each pair is one badge.
  const pairs = [
    [0, -80],
    [120, 0],
    [-120, 0],
    [0, 80],
  ].flatMap(([x = 0, y = 0], step) => [
    feature(`pair${step}a`, "NoticeBoard", x, y),
    feature(`pair${step}b`, "NoticeBoard", x + 2, y),
  ]);
  const { map, layer } = await mount(DEFAULT, [hub, ...boards, ...pairs], true);
  map.getView().setResolution(2);
  const { placed, names } = drawPlaceNames(map, layer, new Map([[hub.id, "Fixture Market"]]));
  setLayerGrouping(layer, true);
  names.restyle();
  expect(groups(layer)).toContain("pair0apair0b");
  expect((await placed()).has("hub")).toBe(true);
});

test("in a pile of signposts only the names with a side clear of the pins and names show", async () => {
  // 2 m apart, at 2 m per px.
  const signs = ["a", "b", "c", "d", "e"].map((tag, step) => feature(tag, "RoadSign", 2 * step, 0));
  const { map, layer } = await mount(DEFAULT, signs, true);
  map.getView().setResolution(2);
  const { placed, names } = drawPlaceNames(
    map,
    layer,
    new Map(signs.map(({ id }, step) => [id, `Fixture Crossing ${"IVX"[step % 3]}${step}`])),
  );
  const sides = await placed();
  // a takes below; b's right and left touch the other pins, so it takes above; e, last in the row,
  // has its right clear. c and d find every side on a pin or a name, so they wait.
  const [, aDown = 0] = sides.get("a") ?? [];
  const [, bDown = 0] = sides.get("b") ?? [];
  const [eRight = 0] = sides.get("e") ?? [];
  expect([aDown > 20, bDown < -20, eRight > 40]).toEqual([true, true, true]);
  expect(["c", "d"].filter((tag) => sides.has(tag))).toEqual([]);
  // Hovered, it shows anyway.
  setLayerHover(
    layer,
    layer
      .getSource()
      ?.getFeatures()
      .find((cluster) => clusterMembers(cluster)[0] === signs[3]?.id),
  );
  names.restyle();
  expect((await placed()).has("d")).toBe(true);
});

test("signposts and harbours never join a group, and a hidden one stays hidden", async () => {
  const { layer, redraw } = await mount(DEFAULT, [
    feature("s", "RoadSign", 0, 0),
    feature("m", "NoticeBoard", 4, 0),
    feature("n", "NoticeBoard", 8, 0),
    feature("h", "Harbor", 12, 0),
  ]);
  expect(groups(layer).sort()).toEqual(["h", "mn", "s"]);
  await redraw(() => setLayerFilters(layer, { ...DEFAULT, pinTypeOverrides: { RoadSign: false } }));
  expect(groups(layer).sort()).toEqual(["h", "mn"]);
  await redraw(() =>
    setLayerSelection(layer, Schema.decodeSync(FeatureId)("fixture-land/Harbor/h")),
  );
  expect(groups(layer).sort()).toEqual(["h", "mn"]);
});

test("filters are applied before clustering", async () => {
  const { layer, redraw } = await mount();
  expect(groups(layer)).toEqual(["ab", "cd", "f"]);
  await redraw(() =>
    setLayerFilters(layer, { hiddenCategories: ["hidden", "general"], hiddenExpansions: [] }),
  );
  expect(groups(layer)).toEqual(["c", "f"]);
  await redraw(() =>
    setLayerFilters(layer, { hiddenCategories: ["hidden"], hiddenExpansions: ["hearts-of-stone"] }),
  );
  expect(groups(layer)).toEqual(["ab", "cd"]);
  await redraw(() => setLayerFilters(layer, { hiddenCategories: [], hiddenExpansions: [] }));
  expect(groups(layer)).toEqual(["ab", "cd", "e", "f"]);
});

test("hide found removes members before clustering and keeps a selected pin until deselection", async () => {
  const { layer, redraw } = await mount();
  const selected = FEATURES[0]?.id;
  await redraw(() => setLayerSelection(layer, selected));
  expect(groups(layer)).toEqual(["a", "b", "cd", "f"]);

  const progress = setFound(
    setFound(EMPTY_PROGRESS, featureProgressKey(FEATURES[0]!.id), true),
    featureProgressKey(FEATURES[2]!.id),
    true,
  );
  await redraw(() => setLayerProgress(layer, progress, EMPTY_ALIASES, true));
  expect(groups(layer)).toEqual(["a", "b", "d", "f"]);
  await redraw(() => setLayerSelection(layer, undefined));
  expect(groups(layer)).toEqual(["b", "d", "f"]);
  await redraw(() => setLayerProgress(layer, progress, EMPTY_ALIASES, false));
  expect(groups(layer)).toEqual(["ab", "cd", "f"]);
});

test("a pin is its symbol at the map scale; a cluster of one type shows that symbol, a mixed cluster the badge", async () => {
  const { layer, redraw, colourAt } = await mount({
    hiddenCategories: ["hidden", "buffs"],
    hiddenExpansions: [],
  });
  expect(groups(layer)).toEqual(["ab", "d", "f"]);
  // the ring spans 40 to 100 twips from the centre: 3.97 to 9.92 CSS px at 1.984
  expect([colourAt(102, 100, 0), colourAt(102, 100, 7)]).toEqual([[0, 0, 0, 0], ORANGE]);
  expect(colourAt(12, 0, 7)).toEqual(ORANGE);
  await redraw(() => setLayerFilters(layer, DEFAULT));
  expect(colourAt(101, 100, 10)).toEqual(BADGE);
});

test("a pin type without a symbol is a badge of one", async () => {
  const { colourAt } = await mount();
  expect(colourAt(-100, -100, 10)).toEqual(BADGE);
});

test("the selected feature stays drawn when its category is hidden, over the game's glow", async () => {
  const { layer, redraw, colourAt } = await mount();
  expect(colourAt(-100, 100, 7)).toEqual([0, 0, 0, 0]);
  await redraw(() => setLayerSelection(layer, Schema.decodeSync(FeatureId)("fixture-land/Rift/e")));
  expect(groups(layer)).toEqual(["ab", "cd", "e", "f"]);
  expect([colourAt(-100, 100, 7), colourAt(-100, 100, 0)]).toEqual([ORANGE, [18, 52, 86, 255]]);
  await redraw(() => setLayerSelection(layer, undefined));
  expect(groups(layer)).toEqual(["ab", "cd", "f"]);
});

test("a selected pin leaves its cluster: it is drawn alone over the glow, and the other is a plain pin", async () => {
  const { layer, redraw, colourAt } = await mount();
  const source = layer.getSource()!;
  const untouched = source
    .getFeatures()
    .find((cluster) => clusterMembers(cluster).includes(FEATURES[2]!.id));
  const sourcePins = source.getSource()!.getFeatures();
  expect(groups(layer)).toEqual(["ab", "cd", "f"]);
  await redraw(() =>
    setLayerSelection(layer, Schema.decodeSync(FeatureId)("fixture-land/NoticeBoard/a")),
  );
  expect(groups(layer)).toEqual(["a", "b", "cd", "f"]);
  expect(source.getFeatures()).toContain(untouched);
  expect(source.getSource()!.getFeatures()).toEqual(sourcePins);
  // a: the glow at its centre and its ring 7 px out
  expect([colourAt(0, 0, 0), colourAt(0, 0, 7)]).toEqual([[18, 52, 86, 255], ORANGE]);
  // b, 24 px away: its ring, and no glow of its own 16 px right of it, past a's glow (30.75 px)
  expect([colourAt(24, 0, 7), colourAt(24, 0, 16)]).toEqual([ORANGE, [0, 0, 0, 0]]);
  await redraw(() => setLayerSelection(layer, undefined));
  expect(groups(layer)).toEqual(["ab", "cd", "f"]);
});

test("catalogue pins follow the drawn floor, with a selection visible on another floor", async () => {
  const lower = Schema.decodeSync(FloorId)("house.1");
  const upper = Schema.decodeSync(FloorId)("house.2");
  const plans = index(FIXTURE_INTERIORS);
  const catalogue = [
    { ...feature("a", "Container", -120, 0, { floorId: upper }), kind: "catalog" },
    { ...feature("b", "Herb", 0, 0, { floorId: upper }), kind: "catalog" },
    { ...feature("c", "Blacksmith", 120, 0, { floorId: lower }), kind: "catalog" },
  ];
  const { layer, redraw } = await mount(DEFAULT, catalogue);
  const plan = indoorAt(plans, upper)!.plan;
  const at = (pin: AtlasFeature) => indoorAt(plans, pin.floorId);
  await redraw(() => setLayerIndoor(layer, { levelOf: at, shown: new Map([[plan, 0]]) }));
  expect(groups(layer)).toEqual(["c"]);
  await redraw(() => setLayerSelection(layer, catalogue[0]!.id));
  expect(groups(layer)).toEqual(["a", "c"]);
  await redraw(() => {
    setLayerSelection(layer, undefined);
    setLayerIndoor(layer, { levelOf: at, shown: new Map([[plan, 1]]) });
  });
  expect(groups(layer)).toEqual(["a", "b"]);
  await redraw(() =>
    setLayerIndoor(layer, { levelOf: at, shown: new Map([[plan, 1]]), allLevels: true }),
  );
  expect(groups(layer)).toEqual(["a", "b", "c"]);
});

test("after a token change the layer redraws its badges with the new colour; pictures keep the game's", async () => {
  const { layer, redraw, colourAt } = await mount({
    hiddenCategories: ["hidden", "buffs"],
    hiddenExpansions: [],
  });
  const ring = colourAt(102, 100, 7);
  document.documentElement.style.setProperty("--w3-row", "#00ff00");
  await redraw(() => refreshLayerTokens(layer));
  // f is a badge of one, 15 px round: 10 px right of its centre is its fill.
  expect([colourAt(-100, -100, 10), colourAt(102, 100, 7)]).toEqual([[0, 255, 0, 255], ring]);
});

test("a label set on the layer is drawn under its pin, and stays drawn when the art changes", async () => {
  const { layer, redraw, inkIn } = await mount();
  // f is a badge of one, 15 px round; its label starts 16 px below the pin
  const labelInk = () => inkIn(-100, -100, -40, 18, 40, 44);
  expect(labelInk()).toBe(0);
  await redraw(() =>
    setLayerLabels(
      layer,
      new Map([[Schema.decodeSync(FeatureId)("fixture-land/Entrance/f"), "Novigrad"]]),
    ),
  );
  expect(labelInk()).toBeGreaterThan(0);
  await redraw(() => setLayerArt(layer, undefined));
  expect(labelInk()).toBeGreaterThan(0);
});

test("dense layers group across a wider cell than ordinary pins on desktop and phone", async () => {
  const pins = [
    feature("a", "NoticeBoard", 0, 0),
    feature("b", "NoticeBoard", 28, 0),
    feature("c", "NoticeBoard", 29, 0),
    feature("d", "NoticeBoard", 39, 0),
    feature("e", "NoticeBoard", 40, 0),
  ];
  for (const width of [1280, 390]) {
    await page.viewport(width, 844);
    const { map, layer, redraw } = await mount(DEFAULT, pins);
    const dense = createFeatureLayer(pins, DEFAULT, ART, true);
    await redraw(() => map.addLayer(dense));
    expect(groups(layer)).toEqual(["ab", "cde"]);
    expect(groups(dense)).toEqual(["abcd", "e"]);
  }
});

// g lies on a: the two are at one spot.
const WITH_STACK = [...FEATURES, feature("g", "NoticeBoard", 0, 0)];

test("from the split resolution down, clusters split and only pins at about one spot stay together", async () => {
  const { layer, redraw } = await mount(DEFAULT, WITH_STACK);
  expect(groups(layer)).toEqual(["abg", "cd", "f"]);
  // the view is at 1 m per pixel: above a split at 0.5 nothing changes
  await redraw(() => setLayerSplitResolution(layer, 0.5));
  expect(groups(layer)).toEqual(["abg", "cd", "f"]);
  await redraw(() => setLayerSplitResolution(layer, 1));
  // c and d, 2 px apart, within STACK_DISTANCE
  expect(groups(layer)).toEqual(["ag", "b", "cd", "f"]);
  expect(splitResolution(0.25)).toBe(0.5);
});

test("a resolution the URL rounded to three digits just above the split still splits", async () => {
  const { layer, redraw } = await mount(DEFAULT, WITH_STACK);
  // The view's 1 m per pixel is 0.3% above a split at 0.997, as a URL's "1" would be.
  await redraw(() => setLayerSplitResolution(layer, 0.997));
  expect(groups(layer)).toEqual(["ag", "b", "cd", "f"]);
});

test("with grouping off, every pin is drawn at its own spot at every zoom, overlapping ones too", async () => {
  const { map, layer, redraw } = await mount(DEFAULT, WITH_STACK);
  await redraw(() => setLayerGrouping(layer, false));
  const view = map.getView();
  // From farther out than the place-name zoom to four times closer; c and d lie 2 m apart.
  for (const resolution of [2, 1, 0.5, 0.25]) {
    await redraw(() => {
      view.setCenter([100, 100]);
      view.setResolution(resolution);
    });
    expect(groups(layer)).toEqual(["a", "b", "c", "d", "f", "g"]);
    for (const cluster of layer.getSource()!.getFeatures()) {
      const [id] = clusterMembers(cluster);
      const { position } = WITH_STACK.find((pin) => pin.id === id)!;
      const geometry = cluster.getGeometry();
      if (!(geometry instanceof Point)) throw new Error("Expected a pin");
      const [x, y] = map.getPixelFromCoordinate(geometry.getCoordinates());
      const [ownX, ownY] = map.getPixelFromCoordinate([position.x, position.y]);
      expect(Math.hypot(x! - ownX!, y! - ownY!), `${id} at ${resolution} m per px`).toBeLessThan(
        0.5,
      );
    }
  }
  await redraw(() => {
    view.setResolution(1);
    setLayerSelection(layer, FEATURES[0]!.id);
  });
  expect(groups(layer)).toEqual(["a", "b", "c", "d", "f", "g"]);
  await redraw(() => setLayerGrouping(layer, true));
  expect(groups(layer)).toEqual(["a", "bg", "cd", "f"]);
});

test("a hovered cluster of one type draws its count, and a hovered pin its label, above other pins", async () => {
  const { layer } = await mount();
  const zIndices = (cluster: FeatureLike): Array<number | undefined> =>
    [layer.getStyleFunction()!(cluster, 1)]
      .flat()
      .filter((style) => style instanceof Style)
      .map((style) => style.getZIndex());
  const clusterOf = (id: string) =>
    layer
      .getSource()!
      .getFeatures()
      .find((cluster) => clusterMembers(cluster).some((member) => member.endsWith(`/${id}`)))!;
  const ab = clusterOf("a");
  expect(clusterMembers(ab)).toHaveLength(2);
  setLayerHover(layer, ab);
  // glow, symbol and count box together
  expect(zIndices(ab)).toEqual([1, 1, 1]);
  setLayerLabels(
    layer,
    new Map([[Schema.decodeSync(FeatureId)("fixture-land/Entrance/f"), "Cave"]]),
  );
  const f = clusterOf("f");
  setLayerHover(layer, f);
  expect(zIndices(f).length).toBeGreaterThan(1);
  expect(zIndices(f).every((z) => z === 1)).toBe(true);
});

const HOUSE_AT = { plan: "house", building: true, unpictured: false, levelNumbers: [1, 2] };

test("an indoor pin shows only on its plan's drawn level, and with its floor badge while the plan is not drawn and it is off the ground", async () => {
  const indoorFeatures = [
    feature("a", "NoticeBoard", 0, 0),
    feature("u", "NoticeBoard", 100, 100, { floorId: "house.2" }),
    feature("l", "NoticeBoard", -100, 100, { floorId: "house.1" }),
  ];
  const { layer, redraw, inkIn } = await mount(DEFAULT, indoorFeatures);
  const levels = new Map([
    [indoorFeatures[1]!.id, { ...HOUSE_AT, level: 1, number: 2, place: "above" as const }],
    [indoorFeatures[2]!.id, { ...HOUSE_AT, level: 0, number: 1, place: "ground" as const }],
  ]);
  const levelOf = (pin: AtlasFeature) => levels.get(pin.id);
  // The level box sits right of the symbol, across its bottom edge.
  const box = (x: number, y: number) => inkIn(x, y, 12, 0, 30, 14);
  expect(groups(layer)).toEqual(["a", "l", "u"]);
  const plain = box(0, 0);

  await redraw(() => setLayerIndoor(layer, { levelOf, shown: new Map() }));
  expect(groups(layer)).toEqual(["a", "l", "u"]);
  expect(box(100, 100)).toBeGreaterThan(plain + 20);
  // the ground floor is what the surface shows: no badge
  expect(box(-100, 100)).toBe(plain);
  expect(box(0, 0)).toBe(plain);

  await redraw(() => setLayerIndoor(layer, { levelOf, shown: new Map([["house", 1]]) }));
  expect(groups(layer)).toEqual(["a", "u"]);
  expect(box(100, 100)).toBe(plain);

  // The selected pin stays on another level, with its badge, so an open card never loses its pin.
  await redraw(() => setLayerSelection(layer, indoorFeatures[2]!.id));
  expect(groups(layer)).toEqual(["a", "l", "u"]);
  const styles = () => {
    const pin = layer
      .getSource()!
      .getFeatures()
      .find((cluster) => clusterMembers(cluster).some((id) => id.endsWith("/l")))!;
    return [layer.getStyleFunction()!(pin, 1)].flat().length;
  };
  const badged = styles();
  await redraw(() => setLayerIndoor(layer, { levelOf, shown: new Map([["house", 0]]) }));
  expect(badged).toBe(styles() + 1);
});

test.each([
  ["set at once", false],
  ["animated", true],
])(
  "a landing that changes the levels drawn regroups the pins once, and its frame draws the new levels (%s)",
  async (_, animated) => {
    const indoorFeatures = [
      feature("a", "NoticeBoard", 0, 0),
      feature("u", "NoticeBoard", 60, 60, { floorId: "house.2" }),
      feature("l", "NoticeBoard", -60, 60, { floorId: "house.1" }),
    ];
    const { map, layer } = await mount(DEFAULT, indoorFeatures);
    const levels = new Map([
      [indoorFeatures[1]!.id, { ...HOUSE_AT, level: 1, number: 2, place: "above" as const }],
      [indoorFeatures[2]!.id, { ...HOUSE_AT, level: 0, number: 1, place: "ground" as const }],
    ]);
    setLayerIndoor(layer, { levelOf: (pin) => levels.get(pin.id), shown: new Map() });
    const marks = createObjectiveLayer([]);
    const lower = Schema.decodeSync(FloorId)("house.1");
    setObjectiveMarkers(marks, [{ ...questStart(-60, -60), floorId: lower }], {
      levelOf: (floor) => (floor === lower ? levels.get(indoorFeatures[2]!.id) : undefined),
      quest: undefined,
    });
    map.addLayer(marks);
    // As indoor maps do: the house draws its upper level once the view is zoomed in to 0.5.
    const house = Schema.decodeSync(InteriorId)("house");
    const drawnAt = (resolution: number) => new Map(resolution <= 0.5 ? [[house, 1]] : []);
    const heard: Array<ReadonlyMap<InteriorId, number>> = [];
    onTestFinished(watchShownLevels(map, drawnAt, (shown) => heard.push(shown)));
    await settled(map);
    expect([groups(layer), marks.getSource()!.getFeatures().length]).toEqual([["a", "l", "u"], 1]);
    const source = layer.getSource()!;
    const refresh = vi.spyOn(source, "refresh");
    const frames: Array<{
      resolution: number;
      pins: Array<string>;
      marks: number;
      regroups: number;
    }> = [];
    const record = map.on("postrender", ({ frameState }) => {
      frames.push({
        resolution: frameState!.viewState.resolution,
        pins: groups(layer),
        marks: marks.getSource()!.getFeatures().length,
        regroups: refresh.mock.calls.length,
      });
    });
    onTestFinished(() => unByKey(record));
    if (animated) map.getView().animate({ resolution: 0.5, duration: 120 });
    else map.getView().setResolution(0.5);
    await vi.waitUntil(() => frames.some(({ resolution }) => resolution === 0.5));
    // A level change after the landing would draw in a later frame.
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));

    const landed = frames.filter(({ resolution }) => resolution === 0.5);
    expect(landed.length).toBeGreaterThan(0);
    // Every frame at the new zoom draws the new levels: the lower pin and its quest mark hide.
    expect(landed.map(({ pins, marks: count }) => [pins, count])).toEqual(
      landed.map(() => [["a", "u"], 0]),
    );
    const before = frames.filter(({ resolution }) => resolution > 0.5);
    expect(before.map(({ pins, marks: count }) => [pins.length, count])).toEqual(
      before.map(() => [3, 1]),
    );
    // The landing's step change and its new levels group the pins together.
    expect(landed.at(-1)!.regroups - (before.at(-1)?.regroups ?? 0)).toBe(1);
    expect(heard).toEqual([new Map([[house, 1]])]);
  },
);

test("an indoor update during a pinch cannot leave the wrong level when it returns to its start", async () => {
  const { map, layer } = await mount(DEFAULT, [feature("u", "NoticeBoard", 0, 0)]);
  const house = Schema.decodeSync(InteriorId)("house");
  const view = map.getView();
  const original = view.getResolution()!;
  setLayerIndoor(layer, {
    levelOf: () => ({ ...HOUSE_AT, level: 1, number: 2, place: "above" }),
    shown: new Map(),
  });
  const changed = vi.fn();
  onTestFinished(
    watchShownLevels(
      map,
      (resolution) => new Map(resolution < original ? [[house, 0]] : []),
      changed,
    ),
  );
  map.renderSync();
  view.beginInteraction();
  view.setResolution(original / 2);
  updateShownLevels(map);
  map.renderSync();
  view.setResolution(original);
  view.endInteraction(0);
  map.renderSync();
  expect(shownLevelsOf(map).size).toBe(0);
  expect(groups(layer)).toEqual(["u"]);
  expect(changed).toHaveBeenLastCalledWith(new Map());
});

test("changing the pin list updates group membership and order", async () => {
  const { layer, redraw } = await mount(DEFAULT, WITH_STACK);
  const tagged = (tag: string) => WITH_STACK.find(({ id }) => id.endsWith(`/${tag}`))!;
  const h = feature("h", "NoticeBoard", 100, 102);
  // copies, as a herb toggle builds them anew: the ids decide; g moves to the front
  const next = ["g", "a", "b", "c", "e", "f"].map((tag) => ({ ...tagged(tag) }));
  await redraw(() => setLayerFeatures(layer, [...next, h]));
  expect(groups(layer)).toEqual(["ch", "f", "gab"]);
  await redraw(() => setLayerFeatures(layer, [h]));
  expect(groups(layer)).toEqual(["h"]);
});

test("pins group and stack in data order, whatever order the source was filled in", async () => {
  const { layer, redraw } = await mount(DEFAULT, FEATURES);
  await redraw(() => setLayerGrouping(layer, false));
  const order = () => drawnClusters(layer).flatMap((cluster) => clusterMembers(cluster));
  const before = order();
  // e is a hidden category
  expect(before).toEqual(FEATURES.map(({ id }) => id).filter((id) => !id.endsWith("/e")));
  const source = layer.getSource()!.getSource()!;
  const pins = source.getFeatures();
  await redraw(() => {
    source.clear(true);
    for (const pin of pins.toReversed()) source.addFeature(pin);
  });
  expect(source.getFeatures()).not.toEqual(pins);
  expect(order()).toEqual(before);
});

test("a drag styles pins ahead once and skips pins behind until the direction reverses", async () => {
  const behind = feature("behind", "NoticeBoard", -500, 0);
  const ahead = feature("ahead", "NoticeBoard", 500, 0);
  const centre = feature("centre", "NoticeBoard", 0, 0);
  const { layer, map } = await mount(DEFAULT, [behind, centre, ahead], true);
  const style = vi.fn(layer.getStyleFunction()!);
  layer.setStyle(style);
  const styled = () => style.mock.calls.flatMap(([pin]) => clusterMembers(pin)).sort();
  const view = map.getView();
  view.beginInteraction();
  for (let x = 1; x <= 32; x++) {
    view.setCenter([x, 0]);
    map.renderSync();
  }
  expect(styled()).toEqual([ahead.id, centre.id]);
  view.setCenter([-100, 0]);
  map.renderSync();
  expect(styled()).toContain(behind.id);
  // All three notice boards can share one style, even when the pan buffer changes.
  expect(new Set(style.mock.results.map(({ value }) => value)).size).toBe(1);
  view.endInteraction();
});

test.each(["filters", "data", "language", "floor", "selection", "hover", "found", "hide found"])(
  "a warm pan replay draws the new pins and names immediately after a change to %s",
  async (change) => {
    const pin = feature("town", "NoticeBoard", 0, 0, { floorId: "house.2" });
    const { map, layer } = await mount(DEFAULT, [pin], true);
    setLayerLabels(layer, new Map([[pin.id, "Town"]]));
    const names = createPlaceLabels(layer);
    layer.on("change", names.restyle);
    map.addLayer(names.group);
    const view = map.getView();
    map.renderSync();
    view.beginInteraction();
    view.setCenter([10, 0]);
    map.renderSync();
    const pixels = () => {
      map.renderSync();
      return [...map.getViewport()!.querySelectorAll("canvas")].map((canvas) => canvas.toDataURL());
    };
    const before = pixels();
    switch (change) {
      case "filters":
        setLayerFilters(layer, { ...DEFAULT, hiddenCategories: ["general"] });
        break;
      case "data":
        setLayerFeatures(layer, [feature("town", "NoticeBoard", 80, 0)]);
        break;
      case "language":
        setLayerLabels(layer, new Map([[pin.id, "Город"]]));
        break;
      case "floor":
        setLayerIndoor(layer, {
          levelOf: () => ({ ...HOUSE_AT, level: 1, number: 2, place: "above" }),
          shown: new Map([["house", 0]]),
        });
        break;
      case "selection":
        setLayerSelection(layer, pin.id);
        break;
      case "hover":
        setLayerHover(layer, layer.getSource()!.getFeatures()[0]);
        break;
      default:
        setLayerProgress(
          layer,
          setFound(EMPTY_PROGRESS, featureProgressKey(pin.id), true),
          EMPTY_ALIASES,
          change === "hide found",
        );
    }
    const first = pixels();
    expect(first).not.toEqual(before);
    layer.changed();
    for (const name of names.group.getLayers().getArray()) name.changed();
    expect(pixels()).toEqual(first);
    view.endInteraction();
  },
);

test("ordinary names entering together draw on the first pan frame and yield to a new declutter obstacle", async () => {
  const first = feature("first", "RescuingTown", 200, 0);
  const second = feature("second", "RescuingTown", 212, 0);
  const { map, layer, redraw } = await mount(DEFAULT, [first, second], true);
  await redraw(() => map.getView().setResolution(0.25));
  const { drawn, placed } = drawPlaceNames(
    map,
    layer,
    new Map([
      [first.id, "First settlement"],
      [second.id, "Second settlement"],
    ]),
  );
  const player = createPlayerLayer();
  map.addLayer(player);
  expect(await drawn()).toEqual([]);
  const view = map.getView();
  view.beginInteraction();
  view.setCenter([200, 0]);
  expect(await drawn()).toEqual([first.id]);
  const [x, y] = (await placed()).get("first")!;
  setPlayer(player, { x: 200 + x * 0.25, y: -y * 0.25, yaw: 0 }, undefined, "Player");
  expect(await drawn()).not.toContain(first.id);
  player.setVisible(false);
  expect(await drawn()).toEqual([first.id]);
  view.endInteraction();
});

test("moving between groups and rapidly selecting pins leaves only the last selection lit", async () => {
  const { layer, map, colourAt } = await mount();
  const view = map.getView();
  view.beginInteraction();
  view.setCenter([10, 0]);
  setLayerSelection(layer, FEATURES[0]!.id);
  map.renderSync();
  expect(groups(layer)).toEqual(["a", "b", "cd", "f"]);
  // Each change makes the name layers walk the entire pin list.
  const changes = vi.fn();
  layer.getSource()!.on("change", changes);
  setLayerSelection(layer, FEATURES[2]!.id);
  map.renderSync();
  expect(changes).toHaveBeenCalledTimes(1);
  expect(groups(layer)).toEqual(["ab", "c", "d", "f"]);
  for (const index of [0, 1, 2, 0, 1]) setLayerSelection(layer, FEATURES[index]!.id);
  map.renderSync();
  expect(groups(layer)).toEqual(["a", "b", "cd", "f"]);
  expect(colourAt(24, 0, 20)).toEqual([18, 52, 86, 255]);
  expect(colourAt(0, 0, -20)).toEqual([0, 0, 0, 0]);
  setLayerSelection(layer, undefined);
  map.renderSync();
  expect(groups(layer)).toEqual(["ab", "cd", "f"]);
  expect(colourAt(24, 0, 20)).toEqual([0, 0, 0, 0]);
  view.endInteraction();
});

test("the grouped layer keeps its clusters within an eighth of an octave of a step, and clusters each level at its own resolution", async () => {
  const pins = [
    feature("p", "NoticeBoard", 0, 0),
    feature("q", "NoticeBoard", 32, 0),
    feature("r", "NoticeBoard", 0, 120),
    feature("s", "NoticeBoard", 35, 120),
  ];
  const { layer, redraw, map } = await mount(DEFAULT, pins);
  const view = map.getView();
  // levels at 0.6 m per pixel times a power of two: 1.2 is one, and off the 2^(n/2) grid
  await redraw(() => setLayerSplitResolution(layer, 0.6));
  await redraw(() => view.setResolution(1.2));
  // 32 / 1.2 = 26.7 px apart, within CLUSTER_DISTANCE; 35 / 1.2 = 29.2 px, not
  expect(groups(layer)).toEqual(["pq", "r", "s"]);
  // within an eighth of an octave the clusters stay, though 35 / 1.3 = 26.9 px
  const revision = layer.getSource()!.getRevision();
  await redraw(() => view.setResolution(1.3));
  expect(layer.getSource()!.getRevision()).toBe(revision);
  expect(groups(layer)).toEqual(["pq", "r", "s"]);
  // past it they are made at the next quarter-octave step, 1.2 × 2^¼, where 35 m is 24.5 px
  await redraw(() => view.setResolution(1.4));
  expect(groups(layer)).toEqual(["pq", "rs"]);
});

test("just above the split the grouped layer clusters by its distance, not the split's stack distance", async () => {
  const { layer, redraw, map } = await mount(DEFAULT, [
    feature("p", "NoticeBoard", 0, 0),
    feature("q", "NoticeBoard", 15, 0),
  ]);
  await redraw(() => setLayerSplitResolution(layer, 0.6));
  // 0.65 rounds to the split's step but is no stack zoom; 15 / 0.65 = 23.1 px, past the 8 px stacks
  await redraw(() => map.getView().setResolution(0.65));
  expect(groups(layer)).toEqual(["pq"]);
});

test("a name placed while its pin is hovered draws again after the pointer leaves", async () => {
  const board = feature("board", "NoticeBoard", 0, 0);
  const { layer, map, redraw } = await mount(DEFAULT, [board]);
  const labels = () => new Map([[board.id, "Fixture Board"]]);
  setLayerLabels(layer, labels());
  const names = createPlaceLabels(layer);
  map.addLayer(names.group);
  const restyle = () => names.restyle();
  layer.on("change", restyle);
  await settled(map);
  const [under] = names.group.getLayers().getArray();
  if (!(under instanceof VectorLayer)) throw new Error("no name layer");
  const pin = layer.getSource()!.getFeatures()[0]!;
  await redraw(() => setLayerHover(layer, pin));
  // Names are placed again while the pin is hovered, as a data change, a panel opening or a pan
  // ending over it does.
  await redraw(() => setLayerLabels(layer, labels()));
  await redraw(() => setLayerHover(layer, undefined));
  expect(under.getSource()!.getFeatures()).toEqual([pin]);
  expect(under.getStyleFunction()!(pin, 1)).toBeInstanceOf(Style);
  layer.un("change", restyle);
});

test("a quest start over a group is drawn beside it, clear of the group's count, and found there", async () => {
  const { map, layer } = await mount();
  expect(groups(layer)).toContain("ab");
  const start = (x: number, y: number): Marker => ({
    quest: Schema.decodeSync(QuestId)("A0000000-00000000-00000000-00000001"),
    source: "start",
    kind: "point",
    position: Schema.decodeSync(WorldPosition)({ x, y, z: 0 }),
    radius: 0,
    conditional: false,
    floorId: undefined,
    featureId: undefined,
    pin: "QuestAvailable",
  });
  const marks = createObjectiveLayer(
    [start(12, 0), start(200, -200)],
    await pinArtSet(["QuestAvailable"]),
  );
  map.addLayer(marks);
  await settled(map);
  const [onGroup, alone] = ["12", "200"].map((x) =>
    marks
      .getSource()!
      .getFeatures()
      .find((each) => String(each.get("geometry").getCoordinates()[0]) === x)!,
  );
  expect(nudgeStart(marks, alone!, 1)).toBeUndefined();
  const [x = 0, y = 0] = nudgeStart(marks, onGroup!, 1) ?? [];
  expect(y).toBe(0);
  // The start's right edge lies 2 px left of the group's ink, which holds its count.
  const group = layer
    .getSource()!
    .getFeatures()
    .find((each) => clusterMembers(each).length === 2)!;
  const [groupX = 0] = (group.getGeometry() as Point).getCoordinates();
  const mark = restingMark(marks, onGroup!, 1)!;
  expect(mark.at).toEqual([x, y]);
  expect(x + mark.box[2]).toBeCloseTo(groupX + pinInkBox(layer, group)[0] - 2, 1);
  const hit = startAt(map, map.getPixelFromCoordinate([x, y]));
  expect(hit?.start).toBe(onGroup);
});

const questStart = (x: number, y: number): Marker => ({
  quest: Schema.decodeSync(QuestId)("A0000000-00000000-00000000-00000001"),
  source: "start",
  kind: "point",
  position: Schema.decodeSync(WorldPosition)({ x, y, z: 0 }),
  radius: 0,
  conditional: false,
  floorId: undefined,
  featureId: undefined,
  pin: "QuestAvailable",
});
const startAtX = (marks: ReturnType<typeof createObjectiveLayer>, x: number) =>
  marks
    .getSource()!
    .getFeatures()
    .find((each) => each.get("geometry").getCoordinates()[0] === x)!;
// The left and right edges of a drawn mark in world units at resolution 1.
const markEdges = (marks: ReturnType<typeof createObjectiveLayer>, x: number) => {
  const { at, box } = restingMark(marks, startAtX(marks, x), 1)!;
  return [at[0]! + box[0], at[0]! + box[2]] as const;
};

test("the starts' grid of groups finds exactly the groups the pin index finds", async () => {
  // A fixed sequence, so a failure repeats.
  let seed = 7;
  const next = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const pins = Array.from({ length: 400 }, (_, at) =>
    feature(
      `p${at}`,
      "NoticeBoard",
      Math.round(next() * 480 - 240),
      Math.round(next() * 480 - 240),
    ),
  );
  const { map, layer } = await mount(DEFAULT, pins);
  const marks = createObjectiveLayer([questStart(0, 0)], await pinArtSet(["QuestAvailable"]));
  map.addLayer(marks);
  const view = map.getView();
  const sorted = (points: ReadonlyArray<ReadonlyArray<number>>) =>
    points.map((point) => point.join(",")).toSorted();
  let compared = 0;
  for (const rotation of [0, 0.5]) {
    for (const resolution of [0.5, 1, 2]) {
      view.setRotation(rotation);
      view.setResolution(resolution);
      map.renderSync();
      const multi = layer
        .getSource()!
        .getFeatures()
        .filter((group) => clusterMembers(group).length >= 2);
      expect(multi.length).toBeGreaterThan(10);
      // Random spots, the groups' own points and spots on the grid's cell lines.
      const spots = [
        ...Array.from({ length: 200 }, () => [next() * 520 - 260, next() * 520 - 260]),
        ...multi.map((group) => (group.getGeometry() as Point).getCoordinates()),
        ...[-2, -1, 0, 1, 2].map((k) => [128 * resolution * k, 128 * resolution * k]),
      ];
      for (const reach of [0, 9.5, 30]) {
        // Spots that put a group's point on each edge of the box searched round them.
        const [left = 0, bottom = 0, right = 0, top = 0] = pinsNearExtent(
          layer,
          [0, 0],
          resolution,
          rotation,
          reach,
        )!;
        const edges = multi.flatMap((group) => {
          const [x = 0, y = 0] = (group.getGeometry() as Point).getCoordinates();
          return [
            [x - left, y],
            [x - right, y],
            [x, y - bottom],
            [x, y - top],
          ];
        });
        for (const at of [...spots, ...edges]) {
          const expected = pinsNear(layer, at, resolution, rotation, reach)
            .filter((group) => clusterMembers(group).length >= 2)
            .map((group) => (group.getGeometry() as Point).getCoordinates());
          expect(sorted(groupPointsNear(marks, at, resolution, reach))).toEqual(sorted(expected));
          compared += expected.length;
        }
      }
    }
  }
  expect(compared).toBeGreaterThan(1000);
});

test("the nudge grid follows an empty step, new groups and a layer toggled back on", async () => {
  const { map, layer } = await mount(DEFAULT, []);
  const marks = createObjectiveLayer([questStart(-128, 0)], await pinArtSet(["QuestAvailable"]));
  map.addLayer(marks);
  const at = [-128, 0];
  const pins = ["a", "b"].map((id) => feature(id, "NoticeBoard", -128, 0));
  const check = (grouped: boolean) => {
    map.renderSync();
    expect(groupPointsNear(marks, at, 1, 30)).toEqual(grouped ? [at] : []);
    const spot = nudgeStart(marks, startAtX(marks, -128), 1);
    if (grouped) expect(spot?.[0]).toBeLessThan(-128);
    else expect(spot).toBeUndefined();
  };
  check(false);
  setLayerFeatures(layer, pins);
  check(true);
  layer.setVisible(false);
  check(false);
  layer.setVisible(true);
  check(true);
  setLayerFeatures(layer, pins.slice(0, 1));
  check(false);
  setLayerFeatures(layer, pins);
  check(true);
});

test("a pinch reuses a quest start within a step and lands exactly like a fresh draw", async () => {
  const { map, layer } = await mount(DEFAULT, [
    feature("a", "NoticeBoard", 8, 0),
    feature("b", "NoticeBoard", 16, 0),
  ]);
  setLayerSplitResolution(layer, 0.5);
  const marks = createObjectiveLayer([questStart(12, 0)], await pinArtSet(["QuestAvailable"]));
  map.addLayer(marks);
  await settled(map);
  const view = map.getView();
  const start = startAtX(marks, 12);
  const spot = () => nudgeStart(marks, start, view.getResolution()!);
  const initial = spot();
  expect(initial).toBeDefined();
  view.beginInteraction();
  view.setResolution(0.95);
  map.renderSync();
  expect(spot()).toBe(initial);
  view.setResolution(0.9);
  map.renderSync();
  const moving = spot();
  expect(moving).toBeDefined();
  expect(moving).not.toEqual(initial);
  // Finish the step's glide before release so a pending redraw cannot hide a stale landing.
  let now = Date.now() + GLIDE_MS;
  const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
  try {
    map.renderSync();
    view.endInteraction(0);
    map.renderSync();
    expect(glidingStarts(marks)?.get(start)).toEqual(moving);
    const pixels = () => map.getViewport()!.querySelector("canvas")!.toDataURL();
    const released = pixels();
    marks.changed();
    map.renderSync();
    expect(pixels() === released).toBe(true);
    now += GLIDE_MS;
    map.renderSync();
    const landed = pixels();
    expect(landed === released).toBe(false);
    marks.changed();
    map.renderSync();
    expect(pixels() === landed).toBe(true);
  } finally {
    clock.mockRestore();
  }
  expect(spot()).not.toEqual(moving);
  expect(startAt(map, map.getPixelFromCoordinate(spot()!))?.start).toBe(start);
});

test("quest nudges follow the visible groups across layer swaps, selection, filters and floors", async () => {
  const { map, layer } = await mount();
  const other = createFeatureLayer([feature("g", "NoticeBoard", 160, 0)], DEFAULT, ART);
  const marks = createObjectiveLayer([questStart(12, 0)], await pinArtSet(["QuestAvailable"]));
  other.setVisible(false);
  map.addLayer(other);
  map.addLayer(marks);
  const spot = () => {
    map.renderSync();
    return nudgeStart(marks, startAtX(marks, 12), 1);
  };
  const initial = spot();
  expect(initial).toBeDefined();
  layer.setVisible(false);
  other.setVisible(true);
  expect(spot()).toBeUndefined();
  other.setVisible(false);
  layer.setVisible(true);
  expect(spot()).toEqual(initial);
  setLayerArt(layer, undefined);
  expect(spot()).not.toEqual(initial);
  setLayerArt(layer, ART);
  expect(spot()).toEqual(initial);
  setLayerSelection(layer, FEATURES[0]!.id);
  expect(spot()).toBeUndefined();
  setLayerSelection(layer, undefined);
  expect(spot()).toEqual(initial);
  setLayerFilters(layer, { ...DEFAULT, pinTypeOverrides: { NoticeBoard: false } });
  expect(spot()).toBeUndefined();
  setLayerFilters(layer, DEFAULT);
  expect(spot()).toEqual(initial);
  const levelOf = () => ({ ...HOUSE_AT, level: 1, number: 2, place: "above" as const });
  setLayerIndoor(layer, { levelOf, shown: new Map([["house", 0]]) });
  expect(spot()).toBeUndefined();
  setLayerIndoor(layer, { levelOf, shown: new Map([["house", 1]]) });
  expect(spot()).toEqual(initial);
});

test("the player marker leaves both pins and quest starts clickable", async () => {
  const { map, layer, colourAt } = await mount(DEFAULT, [feature("a", "NoticeBoard", 0, 0)]);
  const marks = createObjectiveLayer([questStart(100, 0)], await pinArtSet(["QuestAvailable"]));
  map.addLayer(marks);
  const player = createPlayerLayer();
  map.addLayer(player);
  await settled(map);
  expect(colourAt(100, 0, 5)).toEqual(ORANGE);
  setPlayer(player, { x: 0, y: 0, yaw: 0 }, undefined, "Player");
  await settled(map);
  expect(pinAt(map, map.getPixelFromCoordinate([0, 0]))?.layer).toBe(layer);
  expect(colourAt(0, 0, 5)).not.toEqual(ORANGE);
  setPlayer(player, { x: 100, y: 0, yaw: 0 }, undefined, "Player");
  await settled(map);
  expect(startAt(map, map.getPixelFromCoordinate([100, 0]))?.layer).toBe(marks);
  expect(colourAt(100, 0, 5)).toEqual(ORANGE);
});

test("a quest start moved off a group passes another start it would land on", async () => {
  const { map } = await mount();
  const art = await pinArtSet(["QuestAvailable"]);
  const alone = createObjectiveLayer([questStart(12, 0)], art);
  map.addLayer(alone);
  await settled(map);
  const [spot = 0] = nudgeStart(alone, startAtX(alone, 12), 1) ?? [];
  map.removeLayer(alone);
  // A second start where the first would go: it covers no group, so it stays.
  const marks = createObjectiveLayer([questStart(12, 0), questStart(spot, 0)], art);
  map.addLayer(marks);
  await settled(map);
  expect(nudgeStart(marks, startAtX(marks, spot), 1)).toBeUndefined();
  const [, movedRight] = markEdges(marks, 12);
  const [standingLeft] = markEdges(marks, spot);
  expect(movedRight).toBeCloseTo(standingLeft - 2, 1);
  expect(restingMark(marks, startAtX(marks, 12), 1)!.at).toEqual(
    nudgeStart(marks, startAtX(marks, 12), 1),
  );
});

test("a quest start moved off a group passes a second group it would land on", async () => {
  const { map, layer } = await mount(DEFAULT, [
    ...FEATURES,
    feature("g", "NoticeBoard", -44, 0),
    feature("h", "NoticeBoard", -36, 0),
  ]);
  expect(groups(layer)).toEqual(expect.arrayContaining(["ab", "gh"]));
  const marks = createObjectiveLayer([questStart(12, 0)], await pinArtSet(["QuestAvailable"]));
  map.addLayer(marks);
  await settled(map);
  const second = layer
    .getSource()!
    .getFeatures()
    .find((each) => clusterMembers(each).join().endsWith("g,fixture-land/NoticeBoard/h"))!;
  const [secondX = 0] = (second.getGeometry() as Point).getCoordinates();
  const [, movedRight] = markEdges(marks, 12);
  expect(movedRight).toBeCloseTo(secondX + pinInkBox(layer, second)[0] - 2, 1);
  const hit = startAt(
    map,
    map.getPixelFromCoordinate(restingMark(marks, startAtX(marks, 12), 1)!.at),
  );
  expect(hit?.start).toBe(startAtX(marks, 12));
});

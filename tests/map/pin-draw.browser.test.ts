import Point from "ol/geom/Point";
import type BaseLayer from "ol/layer/Base";
import OlMap from "ol/Map";
import { Projection } from "ol/proj";
import type Cluster from "ol/source/Cluster";
import View from "ol/View";
import { afterEach, expect, test, vi } from "vitest";
import type { Feature as AtlasFeature } from "../../src/data/schema.ts";
import {
  clusterMembers,
  createFeatureLayer,
  drawOrder,
  layerDataVersion,
  setLayerFeatures,
  setLayerGrouping,
  setLayerIndoor,
} from "../../src/map/features.ts";
import type { PinArtSet } from "../../src/map/pin-art.ts";
import { pinAt } from "../../src/map/selection.ts";
import type { Filters } from "../../src/state/preferences.ts";
import "../../src/index.css";
import { pinArtSet } from "../browser.ts";
import { feature } from "../builders.ts";

const DEFAULT: Filters = { hiddenCategories: ["hidden"], hiddenExpansions: [] };
const SIZE = 300;

const targets: Array<{ readonly map: OlMap; readonly target: HTMLElement }> = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const { map, target } of targets.splice(0)) {
    map.setTarget(undefined);
    target.remove();
  }
});

const mountMap = (layers: ReadonlyArray<BaseLayer>, center: readonly [number, number] = [0, 0]) => {
  const target = document.createElement("div");
  target.style.cssText = `width:${SIZE}px;height:${SIZE}px;position:absolute;left:0;top:0`;
  document.body.append(target);
  const map = new OlMap({
    target,
    pixelRatio: 1,
    controls: [],
    interactions: [],
    layers: [...layers],
    view: new View({
      projection: new Projection({
        code: "atlas:test",
        units: "m",
        extent: [-512, -512, 512, 512],
      }),
      center: [...center],
      resolution: 1,
    }),
  });
  targets.push({ map, target });
  map.renderSync();
  return { map, target };
};

const square = async (colour: string, width: number, height: number): Promise<HTMLImageElement> => {
  const image = new Image();
  image.src = `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="${colour}"/></svg>`,
  )}`;
  await image.decode();
  return image;
};

// Two symbols in solid colours, so the one drawn on top shows at their shared spot.
const colouredArt = async (): Promise<PinArtSet> => {
  const art = await pinArtSet(["NoticeBoard", "Whetstone"]);
  const { width, height } = art.symbols.get("NoticeBoard")!.map;
  return {
    ...art,
    images: new Map([
      ["NoticeBoard", await square("#ff0000", width, height)],
      ["Whetstone", await square("#0000ff", width, height)],
    ]),
  };
};

test("pins keep their draw and click order when a recluster keeps some pins' clusters and remakes others", async () => {
  const art = await colouredArt();
  const red = feature("a", "NoticeBoard", 0, 0);
  const blue = feature("b", "Whetstone", 0, 0);
  const layer = createFeatureLayer([red, blue], DEFAULT, art);
  setLayerGrouping(layer, false);
  const { map, target } = mountMap([layer]);
  const top = () => {
    const canvas = target.querySelector("canvas")!;
    const [r = 0, , b = 0] = canvas.getContext("2d")!.getImageData(SIZE / 2, SIZE / 2, 1, 1).data;
    const hit = pinAt(map, [SIZE / 2, SIZE / 2]);
    return {
      colour: r > b ? "red" : "blue",
      hit: hit === undefined ? [] : clusterMembers(hit.pin),
    };
  };
  const first = top();
  expect(first.hit).toEqual([first.colour === "red" ? red.id : blue.id]);
  // A new copy of one pin's data remakes its cluster; the other pin's cluster is kept, and its
  // creation, OpenLayers' default order, is now the older one.
  for (const remade of [red, blue]) {
    const next = [red, blue].map((pin) => (pin === remade ? { ...pin } : pin));
    setLayerFeatures(layer, next);
    map.renderSync();
    expect(top(), `${remade.id} remade`).toEqual(first);
  }
});

test("an indoor change reclusters only when a pin is hidden or shown, and restyles a badge alone", async () => {
  const pins: ReadonlyArray<AtlasFeature> = [
    feature("a", "NoticeBoard", 0, 0),
    feature("u", "NoticeBoard", 100, 100, { floorId: "house.2" }),
    feature("l", "NoticeBoard", -100, 100, { floorId: "house.1" }),
  ];
  const art = await pinArtSet(["NoticeBoard"]);
  const layer = createFeatureLayer(pins, DEFAULT, art);
  mountMap([layer]);
  const cluster = layer.getSource() as Cluster;
  const refresh = vi.spyOn(cluster, "refresh");
  const house = { plan: "house", building: true, unpictured: false, levelNumbers: [1, 2] };
  const levels = new Map([
    [pins[1]!.id, { ...house, level: 1, number: 2, place: "above" as const }],
    [pins[2]!.id, { ...house, level: 0, number: 1, place: "ground" as const }],
  ]);
  const levelOf = (pin: AtlasFeature) => levels.get(pin.id);
  const change = (shown: ReadonlyMap<string, number>) => {
    const version = layerDataVersion(layer);
    setLayerIndoor(layer, { levelOf, shown });
    return {
      reclustered: refresh.mock.calls.length > 0,
      restyled: layerDataVersion(layer) > version,
    };
  };
  // Nothing drawn: the upstairs pin gains its badge, every pin still shows.
  expect(change(new Map())).toEqual({ reclustered: false, restyled: true });
  refresh.mockClear();
  // The house's upper level drawn: the ground-floor pin hides.
  expect(change(new Map([["house", 1]]))).toMatchObject({ reclustered: true });
  refresh.mockClear();
  // The same levels in a new map change nothing.
  expect(change(new Map([["house", 1]]))).toEqual({ reclustered: false, restyled: false });
  // Another plan drawn: the house is not, and its ground-floor pin shows again.
  expect(change(new Map([["cave", 0]]))).toMatchObject({ reclustered: true });
  expect(
    cluster
      .getFeatures()
      .flatMap((one) => clusterMembers(one))
      .toSorted(),
  ).toEqual(pins.map((pin) => pin.id).toSorted());
});

test("dense clusters are made, and so drawn, column by column of their grid", async () => {
  // In pin order a, b, c; a and c share a grid column (40 m cells at 1 m per px), b is in another.
  const pins = [
    feature("a", "NoticeBoard", 50, -50),
    feature("b", "NoticeBoard", -50, -50),
    feature("c", "NoticeBoard", 50, 50),
  ];
  const layer = createFeatureLayer(pins, DEFAULT, await pinArtSet(["NoticeBoard"]), true);
  mountMap([layer]);
  const drawn = (layer.getSource() as Cluster)
    .getFeatures()
    .toSorted((one, other) => drawOrder(one) - drawOrder(other))
    .flatMap((cluster) => clusterMembers(cluster));
  expect(drawn).toEqual([pins[0]!.id, pins[2]!.id, pins[1]!.id]);
});

test("a changed source moves and removes cached singletons without listeners on immutable clusters", async () => {
  const pin = feature("a", "NoticeBoard", 0, 0);
  const layer = createFeatureLayer([pin], DEFAULT, await colouredArt());
  setLayerGrouping(layer, false);
  const { map } = mountMap([layer]);
  const clusters = layer.getSource()!;
  const source = clusters.getSource()!;
  const singleton = clusters.getFeatures()[0]!;
  expect(singleton.hasListener("change")).toBe(false);
  expect(singleton.hasListener("propertychange")).toBe(false);
  map.getView().setResolution(0.5);
  map.renderSync();
  expect(clusters.getFeatures()[0]).toBe(singleton);
  const raw = source.getFeatures()[0]!;
  raw.setGeometry(new Point([25, 0]));
  map.renderSync();
  expect(pinAt(map, [150, 150])).toBeUndefined();
  expect(pinAt(map, [200, 150])?.pin).toBe(clusters.getFeatures()[0]);
  source.removeFeature(raw);
  expect(clusters.getFeatures()).toHaveLength(0);
});

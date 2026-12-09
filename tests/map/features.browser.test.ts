import { Schema } from "effect";
import OlMap from "ol/Map";
import View from "ol/View";
import type VectorLayer from "ol/layer/Vector";
import { Projection } from "ol/proj";
import type Cluster from "ol/source/Cluster";
import { afterEach, expect, test, vi } from "vitest";
import { FeatureId } from "../../src/data/schema.ts";
import {
  CLUSTER_DISTANCE,
  PIN_OVERLAY,
  clusterExtent,
  clusterMembers,
  createFeatureLayer,
  refreshLayerTokens,
  setLayerArt,
  setLayerFilters,
  setLayerLabels,
  setLayerSelection,
} from "../../src/map/features.ts";
import type { PinArtSet } from "../../src/map/pin-art.ts";
import { refreshWhenMapTokensReady } from "../../src/map/tokens.ts";
import type { Filters } from "../../src/state/preferences.ts";
import "../../src/index.css";
import { pinArtSet } from "../browser.ts";
import { feature } from "../builders.ts";

const FEATURES = [
  feature("a", "RoadSign", 0, 0),
  feature("b", "RoadSign", 30, 0),
  feature("c", "Whetstone", 100, 100),
  feature("d", "RoadSign", 102, 100),
  feature("e", "Rift", -100, 100),
  feature("f", "Entrance", -100, -100, { expansion: "hearts-of-stone" }),
];

// Entrance has no symbol here: it is drawn as a badge of one
const ART: PinArtSet = await pinArtSet(["RoadSign", "Whetstone", "Rift"], [310, 300]);
const DEFAULT: Filters = { hiddenCategories: ["hidden"], hiddenExpansions: [] };

const mounted: Array<{ map: OlMap; target: HTMLElement }> = [];
afterEach(() => {
  for (const { map, target } of mounted.splice(0)) {
    map.setTarget(undefined);
    target.remove();
  }
  document.documentElement.style.removeProperty("--w3-row");
});
const settled = (map: OlMap): Promise<void> =>
  new Promise((resolve) => map.once("rendercomplete", () => resolve()));
const mount = async (filters: Filters = DEFAULT) => {
  const target = document.createElement("div");
  target.style.cssText = "width:400px;height:400px;position:absolute;left:0;top:0";
  document.body.append(target);
  const layer = createFeatureLayer(FEATURES, filters, ART);
  const view = new View({
    projection: new Projection({ code: "atlas:test", units: "m", extent: [-256, -256, 256, 256] }),
    center: [0, 0],
    resolution: 1,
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
  return { layer, redraw, colourAt, inkIn };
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

test("a pin is its symbol at the map scale; a cluster of one type shows that symbol, a mixed cluster the badge", async () => {
  const { layer, redraw, colourAt } = await mount({
    hiddenCategories: ["hidden", "buffs"],
    hiddenExpansions: [],
  });
  expect(groups(layer)).toEqual(["ab", "d", "f"]);
  // the ring spans 40 to 100 twips from the centre: 3.97 to 9.92 CSS px at 1.984
  expect([colourAt(102, 100, 0), colourAt(102, 100, 7)]).toEqual([[0, 0, 0, 0], ORANGE]);
  expect(colourAt(15, 0, 7)).toEqual(ORANGE);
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
  expect(groups(layer)).toEqual(["ab", "cd", "f"]);
  await redraw(() =>
    setLayerSelection(layer, Schema.decodeSync(FeatureId)("fixture-land/RoadSign/a")),
  );
  expect(groups(layer)).toEqual(["a", "b", "cd", "f"]);
  // a: the glow at its centre and its ring 7 px out
  expect([colourAt(0, 0, 0), colourAt(0, 0, 7)]).toEqual([[18, 52, 86, 255], ORANGE]);
  // b, 30 px away: its ring, and no glow inside the ring past the reach of a's glow (30.75 px)
  expect([colourAt(30, 0, 7), colourAt(30, 0, 2)]).toEqual([ORANGE, [0, 0, 0, 0]]);
  await redraw(() => setLayerSelection(layer, undefined));
  expect(groups(layer)).toEqual(["ab", "cd", "f"]);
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

test("the layer is marked as the pin overlay and a cluster knows its members and their extent", async () => {
  const { layer } = await mount();
  expect([layer.get("overlay"), PIN_OVERLAY, CLUSTER_DISTANCE]).toEqual(["pins", "pins", 40]);
  const pair = layer
    .getSource()!
    .getFeatures()
    .find((cluster) => clusterMembers(cluster).some((id) => id.endsWith("/a")));
  expect(clusterMembers(pair!)).toEqual(["fixture-land/RoadSign/a", "fixture-land/RoadSign/b"]);
  expect(clusterExtent(pair!)).toEqual([0, 0, 30, 0]);
});

// The browser cannot hold a real font pending without a server that never answers, so the test
// holds `document.fonts.ready` itself: the layer is made while a font is still loading. The
// refresh is FeatureLayer's, which cancels it when the layer leaves the map.
test.each([
  ["draws its styles again once the fonts are ready", false],
  ["keeps its styles after the refresh is cancelled", true],
])("a layer made while a font loads %s", async (_, cancelled) => {
  let fontsLoaded = (): void => undefined;
  const pending = new Promise<FontFaceSet>((resolve) => {
    fontsLoaded = () => resolve(document.fonts);
  });
  const ready = vi.spyOn(document.fonts, "ready", "get").mockReturnValue(pending);
  try {
    const { layer } = await mount();
    const cancel = refreshWhenMapTokensReady(() => refreshLayerTokens(layer));
    const pair = layer
      .getSource()!
      .getFeatures()
      .find((cluster) => clusterMembers(cluster).length === 2)!;
    const style = () => layer.getStyleFunction()!(pair, 1);
    const before = style();
    await Promise.resolve();
    expect(style()).toBe(before);
    if (cancelled) cancel();
    fontsLoaded();
    await pending;
    await Promise.resolve();
    expect(style() === before).toBe(cancelled);
  } finally {
    ready.mockRestore();
  }
});

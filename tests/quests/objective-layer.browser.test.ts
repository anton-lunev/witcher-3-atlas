import { Schema } from "effect";
import OlMap from "ol/Map";
import View from "ol/View";
import type VectorLayer from "ol/layer/Vector";
import type VectorSource from "ol/source/Vector";
import Point from "ol/geom/Point";
import CircleStyle from "ol/style/Circle";
import Icon from "ol/style/Icon";
import Style from "ol/style/Style";
import { afterEach, expect, test, vi } from "vitest";
import { FloorId, ObjectiveId, QuestId, WorldPosition } from "../../src/data/schema.ts";
import type { PinArtSet } from "../../src/map/pin-art.ts";
import { FOUND_OPACITY } from "../../src/map/pin-symbols.ts";
import { HOVER_GLOW_OPACITY } from "../../src/map/symbols.ts";
import type { Marker } from "../../src/quests/model.ts";
import {
  createObjectiveLayer,
  MARKER_FADE_MS,
  refreshObjectiveTokens,
  setObjectiveArt,
  setObjectiveMarkers,
  setStartFocus,
  startPinStyle,
} from "../../src/quests/objective-layer.ts";
import { pinArtSet } from "../browser.ts";
import "../../src/index.css";

const QUEST = Schema.decodeSync(QuestId)("A0000000-00000000-00000000-00000001");
const KINDS = ["area", "point", "mobile"] as const;

const marker = (kind: Marker["kind"], conditional: boolean, x: number): Marker => ({
  quest: QUEST,
  source: "start",
  kind,
  position: Schema.decodeSync(WorldPosition)({ x, y: 0, z: 0 }),
  radius: kind === "area" ? 25 : 0,
  conditional,
  floorId: undefined,
  featureId: undefined,
});

/** One marker per kind, plain then conditional. */
const MARKERS = KINDS.flatMap((kind, at) => [
  marker(kind, false, at * 100),
  marker(kind, true, at * 100 + 50),
]);

/** What the layer's style function draws for each feature, in the source's order. */
const drawnStyles = (layer: VectorLayer<VectorSource>) => {
  const style = layer.getStyleFunction();
  return layer
    .getSource()!
    .getFeatures()
    .map((feature) => {
      const drawn = style?.(feature, 1);
      if (!(drawn instanceof Style)) return `${String(feature.get("kind"))}: no style`;
      const image = drawn.getImage();
      const circle = image instanceof CircleStyle ? image : undefined;
      const stroke = drawn.getStroke() ?? circle?.getStroke() ?? null;
      const fill = drawn.getFill() ?? circle?.getFill() ?? null;
      return {
        kind: feature.get("kind"),
        conditional: feature.get("conditional"),
        image: circle === undefined ? "none" : "circle",
        fill: fill?.getColor() ?? "none",
        stroke: stroke?.getColor() ?? "none",
        lineDash: stroke?.getLineDash() ?? "none",
      };
    });
};

/** `getFeatures()` promises no order, so both sides are sorted. */
const sorted = (rows: ReadonlyArray<unknown>): ReadonlyArray<unknown> =>
  rows.toSorted((one, other) => (JSON.stringify(one) < JSON.stringify(other) ? -1 : 1));

afterEach(() => {
  vi.restoreAllMocks();
  document.documentElement.style.removeProperty("--w3-quest");
});

test("each kind is drawn by its own style, and a conditional marker's line is dashed", () => {
  const layer = createObjectiveLayer(MARKERS);
  const quest = "rgb(255, 204, 0)";
  const outline = "rgb(55, 53, 53)";
  const translucent = [255, 204, 0, 0.298];
  const row = (
    kind: Marker["kind"],
    conditional: boolean,
    image: string,
    fill: unknown,
    stroke: string,
  ) => ({ kind, conditional, image, fill, stroke, lineDash: conditional ? [6, 4] : "none" });
  expect(sorted(drawnStyles(layer))).toEqual(
    sorted([
      row("area", false, "none", translucent, quest),
      row("area", true, "none", translucent, quest),
      row("point", false, "circle", quest, outline),
      row("point", true, "circle", quest, outline),
      row("mobile", false, "circle", "none", quest),
      row("mobile", true, "circle", "none", quest),
    ]),
  );
});

test("refreshing the tokens draws with the page's new quest colour", () => {
  const layer = createObjectiveLayer([marker("point", false, 0)]);
  const fillOf = () => {
    const [feature] = layer.getSource()!.getFeatures();
    const drawn = feature === undefined ? undefined : layer.getStyleFunction()?.(feature, 1);
    const image = drawn instanceof Style ? drawn.getImage() : null;
    return image instanceof CircleStyle ? image.getFill()?.getColor() : undefined;
  };
  expect(fillOf()).toBe("rgb(255, 204, 0)");
  document.documentElement.style.setProperty("--w3-quest", "#00ff00");
  expect(fillOf()).toBe("rgb(255, 204, 0)");
  refreshObjectiveTokens(layer);
  expect(fillOf()).toBe("rgb(0, 255, 0)");
});

test("a start is drawn as its pin, faded once found; an area start draws it at its circle's centre", async () => {
  const image = new Image();
  image.src = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="60"/>')}`;
  await image.decode();
  const picture = { files: { "1": "pin.svg" }, width: 20, height: 30, anchor: [10, 30] };
  const art = {
    symbols: new Map([["QuestAvailableHoS", { map: picture }]]),
    images: new Map([["QuestAvailableHoS", image]]),
    glow: undefined,
  } as unknown as PinArtSet;
  const start = (kind: Marker["kind"], x: number, found: boolean): Marker => ({
    ...marker(kind, false, x),
    pin: "QuestAvailableHoS",
    found,
  });
  const layer = createObjectiveLayer([
    start("point", 0, false),
    start("mobile", 100, true),
    start("area", 200, false),
  ]);
  const drawn = () =>
    layer
      .getSource()!
      .getFeatures()
      .map((feature) => {
        const styles = [layer.getStyleFunction()?.(feature, 1) ?? []].flat();
        return [
          feature.get("kind"),
          ...styles.map((style) => {
            const icon = style.getImage();
            if (!(icon instanceof Icon)) return style.getFill() === null ? "dot" : "circle";
            const at = style.getGeometryFunction()(feature);
            const point = at instanceof Point ? ` at ${at.getCoordinates().join(",")}` : "";
            return `pin ${icon.getAnchor()?.join(",")} ${icon.getScaleArray()[0] ?? 0} ${icon.getOpacity()}${point}`;
          }),
        ];
      })
      .toSorted((one, other) => String(one[0]).localeCompare(String(other[0])));
  expect(drawn()).toEqual([
    ["area", "circle"],
    ["mobile", "dot"],
    ["point", "dot"],
  ]);
  setObjectiveArt(layer, art);
  expect(drawn()).toEqual([
    ["area", "circle", "pin 20,60 0.5 1 at 200,0"],
    ["mobile", `pin 20,60 0.5 ${FOUND_OPACITY} at 100,0`],
    ["point", "pin 20,60 0.5 1 at 0,0"],
  ]);
});

test("a chosen quest's starts take the full glow, a hovered start the hover glow, over the rest", async () => {
  const art = await pinArtSet(["QuestAvailable"], [360, 360]);
  const other = Schema.decodeSync(QuestId)("A0000000-00000000-00000000-00000002");
  const start = (quest: QuestId, kind: Marker["kind"], x: number): Marker => ({
    ...marker(kind, false, x),
    quest,
    pin: "QuestAvailable",
  });
  const layer = createObjectiveLayer(
    [start(QUEST, "point", 0), start(QUEST, "area", 100), start(other, "point", 200)],
    art,
  );
  const byX = layer
    .getSource()!
    .getFeatures()
    .toSorted(
      (one, two) =>
        (one.getGeometry()?.getExtent()[0] ?? 0) - (two.getGeometry()?.getExtent()[0] ?? 0),
    );
  const looks = () =>
    byX.map((feature) =>
      [layer.getStyleFunction()?.(feature, 1) ?? []]
        .flat()
        .filter((style) => style.getImage() instanceof Icon)
        .map((style) => `${style.getImage()?.getOpacity()}@${style.getZIndex() ?? 0}`),
    );
  expect(looks()).toEqual([["1@0"], ["1@0"], ["1@0"]]);
  setStartFocus(layer, { chosen: QUEST });
  expect(looks()).toEqual([["1@1", "1@1"], ["1@1", "1@1"], ["1@0"]]);
  setStartFocus(layer, { hovered: byX[2] });
  expect(looks()).toEqual([
    ["1@1", "1@1"],
    ["1@1", "1@1"],
    [`${HOVER_GLOW_OPACITY}@1`, "1@1"],
  ]);
  // A hit reads the resting pin only, never the glow round it.
  expect(byX.map((feature) => startPinStyle(layer, feature)?.getZIndex())).toEqual([0, 0, 0]);
});

test("a marker on a floor not drawn carries the level badge, an area's at its centre", () => {
  const badged = (kind: Marker["kind"]) => ({
    ...marker(kind, false, 0),
    level: { number: 2, direction: "up" as const },
  });
  const layer = createObjectiveLayer([badged("point"), badged("area"), marker("point", false, 50)]);
  const style = layer.getStyleFunction()!;
  const drawn = layer
    .getSource()!
    .getFeatures()
    .map((feature) => [style(feature, 1)].flat());
  expect(drawn.map((styles) => styles.length)).toEqual([2, 2, 1]);
  const badges = drawn.flatMap((styles) => (styles.length === 2 ? [styles[1]] : []));
  expect(badges.map((badge) => badge instanceof Style && badge.getImage() instanceof Icon)).toEqual(
    [true, true],
  );
  const area = layer.getSource()!.getFeatures()[1]!;
  const badge = badges[1];
  const centre = badge instanceof Style ? badge.getGeometryFunction()(area) : undefined;
  expect(centre instanceof Point ? centre.getCoordinates() : centre).toEqual([0, 0]);
});

test("the objective chosen in the journal takes the selection glow, the others rest", async () => {
  const art = await pinArtSet(["QuestAvailable"], [360, 360]);
  const objective = (source: string, x: number): Marker => ({
    ...marker("point", false, x),
    source: Schema.decodeSync(ObjectiveId)(source),
  });
  const layer = createObjectiveLayer([objective("one", 0), objective("two", 100)], art);
  const byX = layer
    .getSource()!
    .getFeatures()
    .toSorted(
      (one, two) =>
        (one.getGeometry()?.getExtent()[0] ?? 0) - (two.getGeometry()?.getExtent()[0] ?? 0),
    );
  const glows = () =>
    byX.map(
      (feature) =>
        [layer.getStyleFunction()?.(feature, 1) ?? []]
          .flat()
          .filter((style) => style.getImage() instanceof Icon).length,
    );
  expect(glows()).toEqual([0, 0]);
  setStartFocus(layer, { objectives: ["two"] });
  expect(glows()).toEqual([0, 1]);
  setStartFocus(layer, { objectives: [] });
  expect(glows()).toEqual([0, 0]);
});

test("a start carries its quest type's letter from the first zoom step in, not at the whole view", async () => {
  const art = await pinArtSet(["QuestAvailable"], [360, 360]);
  const layer = createObjectiveLayer(
    [{ ...marker("point", false, 0), pin: "QuestAvailable", questType: "contract" }],
    art,
  );
  const feature = layer.getSource()!.getFeatures()[0]!;
  const icons = (resolution: number) =>
    [layer.getStyleFunction()?.(feature, resolution) ?? []]
      .flat()
      .filter((style) => style.getImage() instanceof Icon).length;
  // The whole view is the view's zoom-out limit, whatever the region and screen.
  for (const whole of [11.8, 3.09, 0.98]) {
    const map = new OlMap({ layers: [layer], view: new View({ resolutions: [whole, whole / 2] }) });
    expect(icons(whole)).toBe(1);
    expect(icons(whole / 2)).toBe(2);
    map.setLayers([]);
  }
});

test("a marker a level change shows fades in, and the map draws until it is whole", async () => {
  const art = await pinArtSet(["QuestAvailable"], [360, 360]);
  const outdoor = {
    ...marker("point", false, 0),
    pin: "QuestAvailable" as const,
    questType: "main" as const,
  };
  const indoor = {
    ...marker("point", false, 50),
    floorId: Schema.decodeSync(FloorId)("floor"),
    pin: "QuestAvailable" as const,
    questType: "contract" as const,
  };
  const layer = createObjectiveLayer([], art);
  const target = document.createElement("div");
  target.style.cssText = "width:200px;height:200px";
  document.body.append(target);
  const map = new OlMap({
    target,
    layers: [layer],
    view: new View({ center: [25, 0], resolutions: [4, 2, 1], resolution: 1 }),
  });
  const images = (x: number) => {
    const feature = layer
      .getSource()!
      .getFeatures()
      .find((one) => (one.getGeometry() as Point).getCoordinates()[0] === x)!;
    return [layer.getStyleFunction()?.(feature, 1) ?? []].flat().map((style) => style.getImage());
  };
  const opacities = (x: number) => images(x).map((image) => image?.getOpacity());
  // Where and how big an icon draws, which a faded copy keeps.
  const placed = (x: number) =>
    images(x).map((image) =>
      image instanceof Icon
        ? [image.getAnchor(), image.getSize(), image.getScale(), image.getDisplacement()]
        : undefined,
    );
  // The first markers a page shows stand at once.
  setObjectiveMarkers(layer, [outdoor]);
  expect(opacities(0)).toEqual([1, 1]);
  setObjectiveMarkers(layer, [outdoor, indoor]);
  expect(opacities(0)).toEqual([1, 1]);
  const first = opacities(50);
  expect(first).toHaveLength(2);
  expect(first.every((opacity) => opacity !== undefined && opacity < 0.5)).toBe(true);
  const fading = placed(50);
  const revision = layer.getRevision();
  // Another level change during the fade makes new features; the fade goes on, not over again.
  await new Promise((resolve) => setTimeout(resolve, MARKER_FADE_MS / 2));
  setObjectiveMarkers(layer, [
    outdoor,
    indoor,
    { ...indoor, position: marker("point", false, 80).position },
  ]);
  const half = opacities(50);
  expect(half.every((opacity) => opacity !== undefined && opacity > 0.25 && opacity < 1)).toBe(
    true,
  );
  expect(opacities(80).every((opacity) => opacity !== undefined && opacity < 0.5)).toBe(true);
  await new Promise((resolve) => setTimeout(resolve, MARKER_FADE_MS + 60));
  expect(opacities(50)).toEqual([1, 1]);
  expect(fading).toEqual(placed(50));
  // Drawn on every frame of the fade, then once more whole.
  expect(layer.getRevision() - revision).toBeGreaterThan(3);
  const settled = layer.getRevision();
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(layer.getRevision()).toBe(settled);
  map.setTarget(undefined);
  target.remove();
});

test("initial indoor markers, progress and badge changes stay visible and new markers honour reduced motion", () => {
  let now = Date.now();
  vi.spyOn(Date, "now").mockImplementation(() => now);
  const indoor = { ...marker("point", false, 0), floorId: Schema.decodeSync(FloorId)("floor") };
  const layer = createObjectiveLayer([]);
  const opacity = () => {
    const feature = layer.getSource()!.getFeatures()[0]!;
    return [layer.getStyleFunction()?.(feature, 1) ?? []].flat()[0]!.getImage()!.getOpacity();
  };
  setObjectiveMarkers(layer, [indoor]);
  expect(opacity()).toBe(1);
  setObjectiveMarkers(layer, [{ ...indoor, level: { number: 1, direction: "up" } }]);
  expect(opacity()).toBe(1);
  setObjectiveMarkers(layer, []);
  setObjectiveMarkers(layer, [indoor]);
  expect(opacity()).toBeLessThan(0.25);
  now += MARKER_FADE_MS / 2;
  setObjectiveMarkers(layer, [{ ...indoor, found: true }]);
  expect(opacity()).toBe(0.5);
  setObjectiveMarkers(layer, []);
  vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as MediaQueryList);
  setObjectiveMarkers(layer, [indoor]);
  expect(opacity()).toBe(1);
});

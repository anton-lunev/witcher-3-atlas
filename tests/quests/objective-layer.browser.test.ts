import { Schema } from "effect";
import OlMap from "ol/Map";
import View from "ol/View";
import Point from "ol/geom/Point";
import Icon from "ol/style/Icon";
import Style from "ol/style/Style";
import { expect, test } from "vitest";
import { FloorId, ObjectiveId, QuestId, WorldPosition } from "../../src/data/schema.ts";
import type { PinArtSet } from "../../src/map/pin-art.ts";
import type { Marker } from "../../src/quests/model.ts";
import {
  createObjectiveLayer,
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

test("the layer draws each marker kind and preserves its conditional flag", () => {
  const layer = createObjectiveLayer(MARKERS);
  const features = layer.getSource()!.getFeatures();
  expect(features).toHaveLength(MARKERS.length);
  for (const { kind, conditional } of MARKERS) {
    const feature = features.find(
      (entry) => entry.get("kind") === kind && entry.get("conditional") === conditional,
    );
    expect(feature).toBeDefined();
    expect(layer.getStyleFunction()?.(feature!, 1)).toBeInstanceOf(Style);
  }
});

test("refreshing map tokens requests a redraw", () => {
  const layer = createObjectiveLayer(MARKERS);
  const before = layer.getRevision();
  refreshObjectiveTokens(layer);
  expect(layer.getRevision()).toBeGreaterThan(before);
});

test("a start uses its pin once loaded, including found starts and the centre of an area", async () => {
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
            return `pin${point}`;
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
    ["area", "circle", "pin at 200,0"],
    ["mobile", "pin at 100,0"],
    ["point", "pin at 0,0"],
  ]);
});

test("chosen and hovered starts draw an extra icon without changing the hit target", async () => {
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
  const icons = () =>
    byX.map(
      (feature) =>
        [layer.getStyleFunction()?.(feature, 1) ?? []]
          .flat()
          .filter((style) => style.getImage() instanceof Icon).length,
    );
  const targets = () =>
    byX.map((feature) => startPinStyle(layer, feature)?.getImage()?.getImage(1));
  const resting = targets();
  expect(resting).toEqual(Array(3).fill(art.images.get("QuestAvailable")));
  expect(icons()).toEqual([1, 1, 1]);
  setStartFocus(layer, { chosen: QUEST });
  expect(icons()).toEqual([2, 2, 1]);
  setStartFocus(layer, { hovered: byX[2] });
  expect(icons()).toEqual([2, 2, 2]);
  expect(targets()).toEqual(resting);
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

test("changing levels redraws the layer and adds the indoor start without dropping the outdoor one", async () => {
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
  setObjectiveMarkers(layer, [outdoor]);
  const before = layer.getRevision();
  setObjectiveMarkers(layer, [outdoor, indoor]);
  expect(layer.getRevision()).toBeGreaterThan(before);
  expect(layer.getSource()!.getFeatures()).toHaveLength(2);
  setObjectiveMarkers(layer, [outdoor]);
  expect(layer.getSource()!.getFeatures()).toHaveLength(1);
});

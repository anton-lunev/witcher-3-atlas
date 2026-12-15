import Feature, { type FeatureLike } from "ol/Feature";
import Point from "ol/geom/Point";
import type BaseLayer from "ol/layer/Base";
import LayerGroup from "ol/layer/Group";
import VectorLayer from "ol/layer/Vector";
import OlMap from "ol/Map";
import { Projection } from "ol/proj";
import CanvasVectorLayerRenderer from "ol/renderer/canvas/VectorLayer";
import VectorSource from "ol/source/Vector";
import { Fill, Icon, Style, Text } from "ol/style";
import View from "ol/View";
import ViewHint from "ol/ViewHint";
import { afterEach, expect, test, vi } from "vitest";
import { FastPinRenderer } from "../../src/map/fast-pin-renderer.ts";
import { ZoomFrozenLayer } from "../../src/map/zoom-frozen-layer.ts";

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

const pixelsOf = (target: HTMLElement): Array<Array<number>> =>
  [...target.querySelectorAll("canvas")].map((canvas) => [
    ...(canvas.getContext("2d")?.getImageData(0, 0, canvas.width, canvas.height).data ?? []),
  ]);

const square = async (colour: string, width: number, height: number): Promise<HTMLImageElement> => {
  const image = new Image();
  image.src = `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="${colour}"/></svg>`,
  )}`;
  await image.decode();
  return image;
};

// A mix of what the pin layers draw: pictures at their CSS size from a larger raster, dimmed found
// pins, raised selected ones and fractional anchors.
const pinFeatures = async () => {
  const colours = ["#ff0000", "#00aa00", "#0000ff", "#aa00aa"];
  const images = await Promise.all(colours.map((colour) => square(colour, 24, 30)));
  const features = Array.from({ length: 80 }, (_, at) => {
    const angle = at * 2.39996;
    const radius = 4 + at * 1.7;
    return new Feature({
      geometry: new Point([Math.cos(angle) * radius + 0.37, Math.sin(angle) * radius - 0.21]),
      at,
    });
  });
  const styles = images.map((img, kind) =>
    [1, 0.45].map(
      (opacity) =>
        new Style({
          zIndex: kind === 3 ? 2 : 0,
          image: new Icon({
            img,
            size: [24, 30],
            anchor: [11.3, 13.7],
            anchorXUnits: "pixels",
            anchorYUnits: "pixels",
            scale: kind === 2 ? 0.5 : 1,
            opacity,
          }),
        }),
    ),
  );
  const style = (feature: FeatureLike) => {
    const at = Number(feature.get("at"));
    return styles[at % 4]![at % 3 === 0 ? 1 : 0]!;
  };
  return { features, style };
};

test("the fast pin renderer draws what OpenLayers draws: at rest, moving, dimmed and beside decluttered names", async () => {
  const { features, style } = await pinFeatures();
  const renderWorlds = vi.spyOn(CanvasVectorLayerRenderer.prototype, "renderWorlds");
  const names = () =>
    new VectorLayer({
      declutter: true,
      zIndex: 5,
      source: new VectorSource({ features: [new Feature(new Point([30, 30]))] }),
      style: new Style({ text: new Text({ text: "Name", fill: new Fill({ color: "#ffffff" }) }) }),
    });
  for (const declutter of [false, true]) {
    const fast = new ZoomFrozenLayer({ source: new VectorSource({ features }), style });
    const plain = new VectorLayer({ source: new VectorSource({ features }), style });
    const a = mountMap(declutter ? [fast, names()] : [fast], [0.3, -0.4]);
    const b = mountMap(declutter ? [plain, names()] : [plain], [0.3, -0.4]);
    expect(fast.getRenderer()).toBeInstanceOf(FastPinRenderer);
    const same = (label: string) => {
      a.map.renderSync();
      b.map.renderSync();
      expect(pixelsOf(a.target), label).toEqual(pixelsOf(b.target));
    };
    same(`at rest, declutter ${declutter}`);
    // Mid-gesture OpenLayers does not snap to whole pixels.
    for (const { map } of [a, b]) {
      map.getView().setHint(ViewHint.INTERACTING, 1);
      map.getView().setCenter([3.37, -2.71]);
    }
    same(`moving, declutter ${declutter}`);
    for (const { map } of [a, b]) map.getView().setHint(ViewHint.INTERACTING, -1);
    fast.setOpacity(0.3);
    plain.setOpacity(0.3);
    same(`dimmed, declutter ${declutter}`);
  }
  // The fast layer never went through OpenLayers' executor.
  expect(renderWorlds.mock.contexts.some((context) => context instanceof FastPinRenderer)).toBe(
    false,
  );
});

test("decluttered names preserve the parent group's clip on the pin layer", async () => {
  const img = await square("red", 24, 30);
  const pin = new Feature(new Point([0, 0]));
  const options = {
    source: new VectorSource({ features: [pin] }),
    style: new Style({ image: new Icon({ img }) }),
  };
  const clipped = (layer: BaseLayer) =>
    mountMap([
      new LayerGroup({ layers: [layer], extent: [-50, -50, 0, 50] }),
      new VectorLayer({ declutter: true, source: new VectorSource() }),
    ]);
  const fast = clipped(new ZoomFrozenLayer(options));
  const plain = clipped(new VectorLayer(options));
  const alpha = (target: HTMLElement) =>
    [145, 155].map(
      (x) => target.querySelector("canvas")!.getContext("2d")!.getImageData(x, 150, 1, 1).data[3],
    );
  expect(alpha(plain.target)).toEqual([255, 0]);
  expect(alpha(fast.target)).toEqual(alpha(plain.target));
});

test("late icons, changed pixel ratios, text and rotation keep OpenLayers pixels and hit targets", async () => {
  const pin = new Feature(new Point([0, 0]));
  const image = new Icon({ src: (await square("#ffcc00", 32, 16)).src });
  const style = new Style({ image });
  const source = new VectorSource({ features: [pin] });
  const fast = new ZoomFrozenLayer({ source, style });
  const plain = new VectorLayer({ source, style });
  const a = mountMap([fast]);
  const b = mountMap([plain]);
  const compare = () => {
    for (const { map } of [a, b]) map.renderSync();
    const bitmap = (target: HTMLElement) => target.querySelector("canvas")!.toDataURL();
    expect(bitmap(a.target) === bitmap(b.target)).toBe(true);
    const hits = (map: OlMap) =>
      [
        [150, 150],
        [163, 150],
        [150, 163],
        [180, 180],
      ].map((pixel) => map.getFeaturesAtPixel(pixel).includes(pin));
    expect(hits(a.map)).toEqual(hits(b.map));
    return hits(a.map);
  };
  expect(compare()).toEqual([false, false, false, false]);
  await image.ready();
  expect(compare()).toEqual([true, true, false, false]);
  for (const { map } of [a, b]) map.setPixelRatio(1.5);
  expect(compare()).toEqual([true, true, false, false]);
  const fallback = vi.spyOn(CanvasVectorLayerRenderer.prototype, "renderWorlds");
  for (const kind of ["rotated", "labelled", "upright"]) {
    fallback.mockClear();
    image.setRotation(kind === "rotated" ? Math.PI / 2 : 0);
    style.setText(kind === "labelled" ? new Text({ text: "Name" }) : null);
    fast.changed();
    plain.changed();
    const hits = compare();
    expect(fallback.mock.contexts.includes(fast.getRenderer()!)).toBe(kind !== "upright");
    if (kind === "rotated") expect(hits).toEqual([true, false, true, false]);
  }
});

test("the first frame past either lookahead edge already draws and hits the entering pin", async () => {
  const img = await square("red", 24, 30);
  const positions = [0, -400, 400];
  const pins = positions.map((x) => new Feature(new Point([x, 0])));
  const layer = new ZoomFrozenLayer({
    source: new VectorSource({ features: pins }),
    updateWhileInteracting: true,
    style: new Style({ image: new Icon({ img }) }),
  });
  const { map, target } = mountMap([layer]);
  const view = map.getView();
  view.setResolution(0.25);
  map.renderSync();
  view.beginInteraction();
  for (const x of [400, -400, 0, 400]) {
    view.setCenter([x, 0]);
    map.renderSync();
    expect(map.getFeaturesAtPixel([150, 150])[0]).toBe(pins[positions.indexOf(x)]);
    const canvas = target.querySelector("canvas")!;
    expect(canvas.getContext("2d")!.getImageData(150, 150, 1, 1).data[3]).toBe(255);
  }
  view.endInteraction();
});

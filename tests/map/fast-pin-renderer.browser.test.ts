import Feature, { type FeatureLike } from "ol/Feature";
import Point from "ol/geom/Point";
import type BaseLayer from "ol/layer/Base";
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

/// <reference types="@vitest/browser-playwright" />
import Feature from "ol/Feature";
import OlMap from "ol/Map";
import View from "ol/View";
import Point from "ol/geom/Point";
import VectorLayer from "ol/layer/Vector";
import { Projection } from "ol/proj";
import { getVectorContext } from "ol/render";
import type RenderEvent from "ol/render/Event";
import VectorSource from "ol/source/Vector";
import CircleStyle from "ol/style/Circle";
import Fill from "ol/style/Fill";
import Icon from "ol/style/Icon";
import Style from "ol/style/Style";
import { afterEach, expect, test, vi } from "vitest";
import { drawGlides, type PinMotion } from "../../src/map/pin-motion.ts";

const targets: Array<HTMLElement> = [];
afterEach(() => {
  for (const target of targets.splice(0)) target.remove();
});

const dot = (color: string, zIndex: number) =>
  new Style({ zIndex, image: new CircleStyle({ radius: 6, fill: new Fill({ color }) }) });

test("gliding pins reuse their styles across frames and draw the higher symbol on top", async () => {
  const target = document.createElement("div");
  target.style.cssText = "width:200px;height:200px;position:absolute;left:0;top:0";
  document.body.append(target);
  targets.push(target);
  const layer = new VectorLayer({ source: new VectorSource() });
  const map = new OlMap({
    target,
    controls: [],
    interactions: [],
    layers: [layer],
    view: new View({
      projection: new Projection({
        code: "atlas:test",
        units: "m",
        extent: [-100, -100, 100, 100],
      }),
      center: [0, 0],
      resolution: 1,
    }),
  });
  const pins = Array.from({ length: 3 }, (_, at) => new Feature(new Point([at * 20, 0])));
  const motion: PinMotion = {
    planned: 0,
    start: Date.now(),
    glides: pins.map((feature, at) => ({ feature, from: [0, 0], to: [at * 20, 0] })),
    hidden: new Set(),
  };
  // A red dot over a blue one: drawn in z order, the red one shows.
  const under = dot("blue", 1);
  const over = dot("red", 2);
  const styleOf = vi.fn(() => [over, under]);
  let frames = 0;
  const done = new Promise<RenderEvent>((resolve) => {
    layer.on("postrender", (event) => {
      frames += 1;
      if (drawGlides(event, motion, styleOf, 0)) resolve(event);
      else event.frameState!.animate = true;
    });
  });
  map.render();
  const last = await done;
  expect(frames).toBeGreaterThan(2);
  expect(styleOf).toHaveBeenCalledTimes(pins.length);
  const context = last.context as CanvasRenderingContext2D;
  const ratio = context.canvas.width / 200;
  const [red, green, blue] = context.getImageData(100 * ratio, 100 * ratio, 1, 1).data;
  expect([red, green, blue]).toEqual([255, 0, 0]);
  map.setTarget(undefined);
});

test("a gliding picture is drawn where and as OpenLayers' immediate renderer draws it", async () => {
  const raster = document.createElement("canvas");
  raster.width = 48;
  raster.height = 60;
  const paint = raster.getContext("2d")!;
  paint.fillStyle = "#336699";
  paint.fillRect(0, 0, 48, 60);
  paint.fillStyle = "#ffcc00";
  paint.fillRect(10, 12, 20, 30);
  const styles = [
    new Style({
      zIndex: 0,
      image: new Icon({
        img: raster,
        size: [48, 60],
        anchor: [22.6, 27.4],
        anchorXUnits: "pixels",
        anchorYUnits: "pixels",
        scale: 0.5,
        opacity: 0.45,
      }),
    }),
  ];
  const at = [3.37, -5.71];
  const drawn = (draw: (event: RenderEvent) => void) =>
    new Promise<Array<number>>((resolve) => {
      const target = document.createElement("div");
      target.style.cssText = "width:200px;height:200px;position:absolute;left:0;top:0";
      document.body.append(target);
      targets.push(target);
      const layer = new VectorLayer({ source: new VectorSource() });
      const map = new OlMap({
        target,
        pixelRatio: 1.5,
        controls: [],
        interactions: [],
        layers: [layer],
        view: new View({
          projection: new Projection({
            code: "atlas:test",
            units: "m",
            extent: [-100, -100, 100, 100],
          }),
          center: [0.4, -0.2],
          resolution: 1,
        }),
      });
      layer.once("postrender", (event) => {
        draw(event);
        const context = event.context as CanvasRenderingContext2D;
        resolve([...context.getImageData(0, 0, context.canvas.width, context.canvas.height).data]);
        map.setTarget(undefined);
      });
      map.render();
    });
  const feature = new Feature(new Point(at));
  const motion: PinMotion = {
    planned: 0,
    start: Date.now(),
    glides: [{ feature, from: at, to: at }],
    hidden: new Set(),
  };
  const fast = await drawn((event) => drawGlides(event, motion, () => styles, 0));
  const immediate = await drawn((event) => {
    const context = getVectorContext(event);
    context.setStyle(styles[0]!);
    context.drawGeometry(new Point(at));
  });
  expect(fast.some((channel) => channel > 0)).toBe(true);
  expect(fast).toEqual(immediate);
});

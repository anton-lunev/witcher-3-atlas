/// <reference types="@vitest/browser-playwright" />
import Feature from "ol/Feature";
import type { FeatureLike } from "ol/Feature";
import OlMap from "ol/Map";
import View from "ol/View";
import Point from "ol/geom/Point";
import VectorLayer from "ol/layer/Vector";
import { Projection } from "ol/proj";
import type RenderEvent from "ol/render/Event";
import VectorSource from "ol/source/Vector";
import CircleStyle from "ol/style/Circle";
import Fill from "ol/style/Fill";
import Style from "ol/style/Style";
import { afterEach, expect, test } from "vitest";
import { drawGlides, GLIDE_MS, type PinMotion } from "../../src/map/pin-motion.ts";

const targets: Array<HTMLElement> = [];
afterEach(() => {
  for (const target of targets.splice(0)) target.remove();
});

const dot = (color: string, zIndex: number) =>
  new Style({ zIndex, image: new CircleStyle({ radius: 6, fill: new Fill({ color }) }) });

test("a glide asks for each pin's style once and draws it lowest z first on every frame", async () => {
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
  const asked: Array<FeatureLike> = [];
  const styleOf = (feature: FeatureLike) => {
    asked.push(feature);
    return [over, under];
  };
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
  expect(asked).toHaveLength(3);
  expect(new Set(asked)).toEqual(new Set(pins));
  const context = last.context as CanvasRenderingContext2D;
  const ratio = context.canvas.width / 200;
  const [red, green, blue] = context.getImageData(100 * ratio, 100 * ratio, 1, 1).data;
  expect([red, green, blue]).toEqual([255, 0, 0]);
  expect(GLIDE_MS).toBeGreaterThan(0);
});

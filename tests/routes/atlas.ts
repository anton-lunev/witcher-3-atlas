import OlMap, { type FrameState } from "ol/Map";
import { clusterMembers } from "../../src/map/features.ts";
import { glPinsLayer } from "../../src/map/gl/attach.ts";
import { pinsInExtent, startsInExtent } from "../../src/map/selection.ts";
import { onTestFinished, vi } from "vitest";
import { map } from "../open-app.ts";

export const ATLAS = {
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
};

// The map fills one viewport. Give the browser room to scroll during the test.
export const allowPageScroll = () => {
  const { minHeight } = document.body.style;
  document.body.style.minHeight = "200vh";
  onTestFinished(() => {
    document.body.style.minHeight = minHeight;
  });
};

// The overview may add its layers last. Match the map that owns the application's canvas.
export const watchRegionMap = () => {
  const added = vi.spyOn(OlMap.prototype, "addLayer");
  return () => {
    const target = map().element();
    const region = (added.mock.contexts as OlMap[]).find(
      (instance) => instance.getTargetElement() === target,
    );
    if (!region) throw new Error("No region map for the current viewport");
    return region;
  };
};

// What N steps through: the quest starts and pins drawn in the view. A key pressed before they are
// drawn finds nothing to step to.
export const drawnStops = (olMap: OlMap): Array<string> => {
  const extent = olMap.getView().calculateExtent(olMap.getSize());
  return [
    ...startsInExtent(olMap, extent).map(({ quest }) => quest),
    ...pinsInExtent(olMap, extent).map(({ id }) => id),
  ].toSorted();
};

// OpenLayers' declutter tree includes only the names left on canvas.
export const drawnNames = (olMap: OlMap, frameState: FrameState | undefined): Array<string> => [
  ...(frameState?.declutter?.["place-names"]?.all().flatMap(({ value }) => clusterMembers(value)) ??
    []),
  ...(glPinsLayer(olMap)
    ?.names()
    .shown()
    .map(({ id }) => id) ?? []),
];

// The map's canvases composed as the page shows them, read in the frame that drew them: a WebGL
// canvas is cleared once the page composites it.
export const composedMap = (olMap: OlMap): Promise<OffscreenCanvasRenderingContext2D> =>
  new Promise((resolve) => {
    olMap.once("postrender", () => {
      const element = map().element();
      const { width, height } = element.getBoundingClientRect();
      const scale = window.devicePixelRatio;
      const out = new OffscreenCanvas(Math.round(width * scale), Math.round(height * scale));
      const context = out.getContext("2d", { willReadFrequently: true })!;
      for (const canvas of element.querySelectorAll("canvas"))
        if (canvas.width > 0) context.drawImage(canvas, 0, 0, out.width, out.height);
      resolve(context);
    });
    olMap.render();
  });

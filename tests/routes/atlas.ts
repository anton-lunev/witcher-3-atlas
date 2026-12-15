import OlMap, { type FrameState } from "ol/Map";
import { clusterMembers } from "../../src/map/features.ts";
import { glPinsLayer } from "../../src/map/gl/attach.ts";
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

// The pins whose names a frame draws: OpenLayers' declutter tree holds the names on its canvas
// (all of them on the canvas path, the hovered or selected one beside the GL layer), and the GL
// layer lists the ordinary and fast-travel names it shows.
export const drawnNames = (olMap: OlMap, frameState: FrameState | undefined): Array<string> => [
  ...(frameState?.declutter?.["place-names"]?.all().flatMap(({ value }) => clusterMembers(value)) ??
    []),
  ...(glPinsLayer(olMap)
    ?.names()
    .shown()
    .map(({ id }) => id) ?? []),
];

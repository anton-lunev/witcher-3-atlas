import type { FeatureLike } from "ol/Feature";
import OlMap from "ol/Map";
import View from "ol/View";
import VectorLayer from "ol/layer/Vector";
import { Projection } from "ol/proj";
import { afterEach, expect, test, vi } from "vitest";
import { render } from "vitest-browser-react";
import { NO_INDOOR, clusterMembers } from "../../src/map/features.ts";
import { FeatureLayer } from "../../src/map/FeatureLayer.tsx";
import { MapContext } from "../../src/map/MapContext.ts";
import "../../src/index.css";
import { pinArtSet } from "../browser.ts";
import { feature } from "../builders.ts";

const FEATURES = [feature("a", "RoadSign", 0, 0), feature("b", "RoadSign", 30, 0)];
const ART = await pinArtSet(["RoadSign"]);

const targets: Array<HTMLElement> = [];
afterEach(() => {
  for (const target of targets.splice(0)) target.remove();
});

// The browser cannot hold a real font pending without a server that never answers, so the test
// holds `document.fonts.ready` itself: the layer mounts while a font is still loading.
test.each([
  ["draws its styles again once the fonts are ready", false],
  ["keeps its styles when it left the map first", true],
])("a pin layer mounted while a font loads %s", async (_, unmounted) => {
  let fontsLoaded = (): void => undefined;
  const pending = new Promise<FontFaceSet>((resolve) => {
    fontsLoaded = () => resolve(document.fonts);
  });
  const ready = vi.spyOn(document.fonts, "ready", "get").mockReturnValue(pending);
  try {
    const target = document.createElement("div");
    target.style.cssText = "width:400px;height:400px;position:absolute;left:0;top:0";
    document.body.append(target);
    targets.push(target);
    const map = new OlMap({
      target,
      controls: [],
      view: new View({
        projection: new Projection({
          code: "atlas:test",
          units: "m",
          extent: [-256, -256, 256, 256],
        }),
        center: [0, 0],
        resolution: 1,
      }),
    });
    const screen = await render(
      <MapContext.Provider value={map}>
        <FeatureLayer
          features={FEATURES}
          filters={{ hiddenCategories: [], hiddenExpansions: [] }}
          selected={undefined}
          art={ART}
          labels={new Map()}
          indoor={NO_INDOOR}
        />
      </MapContext.Provider>,
    );
    await new Promise((resolve) => map.once("rendercomplete", resolve));
    const layer = map.getLayers().item(0);
    if (!(layer instanceof VectorLayer)) throw new Error("FeatureLayer added no vector layer");
    const pair = layer
      .getSource()!
      .getFeatures()
      .find((cluster: FeatureLike) => clusterMembers(cluster).length === 2)!;
    const style = () => layer.getStyleFunction()!(pair, 1);
    const before = style();
    await Promise.resolve();
    expect(style()).toBe(before);
    if (unmounted) {
      await screen.unmount();
      expect(map.getLayers().getLength()).toBe(0);
    }
    fontsLoaded();
    await pending;
    await Promise.resolve();
    expect(style() === before).toBe(unmounted);
    map.setTarget(undefined);
  } finally {
    ready.mockRestore();
  }
});

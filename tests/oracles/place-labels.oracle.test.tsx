// At rest, a selected name with a free side stays readable outside panels (docs/ui.md §7.6).
// Either half leaves 200 px for a short name. Only the four-pixel shadow may cross the edge.
import fc from "fast-check";
import { expect, test } from "vitest";
import { createFeatureLayer, setLayerLabels, setLayerSelection } from "../../src/map/features.ts";
import { createPlaceLabels } from "../../src/map/place-labels.ts";
import { feature } from "../builders.ts";
import { scene, scenes } from "./map-scene.ts";

for (const kind of ["NoticeBoard", "RoadSign"]) {
  test(`a selected ${kind} name takes a clear side when a panel meets its pin`, () => {
    for (const { left, gap, control } of scenes(
      fc.record({
        left: fc.boolean(),
        gap: fc.integer({ min: 1, max: 70 }),
        control: fc.boolean(),
      }),
    )) {
      const panel = document.createElement("div");
      panel.setAttribute(control ? "data-label-cover" : "data-map-cover", left ? "left" : "right");
      panel.style.cssText = `position:absolute;left:${left ? 0 : 200}px;top:0;width:200px;height:400px`;
      document.body.append(panel);
      const pin = feature("one", kind, left ? gap : -gap, 0);
      const pins = createFeatureLayer(
        [pin],
        { hiddenCategories: [], hiddenExpansions: [] },
        undefined,
        false,
        true,
      );
      setLayerLabels(pins, new Map([[pin.id, "Fixture"]]));
      setLayerSelection(pins, pin.id);
      const labels = createPlaceLabels(pins);
      const { map, dispose } = scene([pins, labels.group]);
      try {
        let edges: number[] = [];
        map.once("postrender", ({ frameState }) => {
          edges =
            frameState?.declutter?.["place-names"]
              ?.all()
              .map(({ minX, maxX }) => (left ? minX + 4 : 400 - maxX + 4)) ?? [];
        });
        map.renderSync();
        expect(edges).toHaveLength(1);
        expect(edges[0], JSON.stringify({ left, gap, control })).toBeGreaterThanOrEqual(200);
      } finally {
        labels.dispose();
        dispose();
        panel.remove();
      }
    }
  });
}

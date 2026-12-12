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
    for (const { left, gap, control, edge } of scenes(
      fc.record({
        left: fc.boolean(),
        gap: fc.integer({ min: 1, max: 70 }),
        control: fc.boolean(),
        edge: fc.boolean(),
      }),
    )) {
      const panel = document.createElement("div");
      panel.setAttribute(control ? "data-label-cover" : "data-map-cover", left ? "left" : "right");
      panel.style.cssText = `position:absolute;left:${left ? 0 : 200}px;top:0;width:200px;height:400px`;
      document.body.append(panel);
      const sign = left ? 1 : -1;
      const pin = feature("one", kind, sign * (edge ? 198 : gap), 0);
      // Only the inward side fits at the edge. An active name may cover the neighbouring pin.
      const other = feature("two", "NoticeBoard", sign * 145, 0);
      const pins = createFeatureLayer(
        edge ? [pin, other] : [pin],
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
              .map(({ minX, maxX }) =>
                Math.min(minX + 4 - (left ? 200 : 0), (left ? 400 : 200) - maxX + 4),
              ) ?? [];
        });
        map.renderSync();
        const context = JSON.stringify({ left, gap, control, edge });
        expect(edges, context).toHaveLength(1);
        expect(edges[0], context).toBeGreaterThanOrEqual(0);
      } finally {
        labels.dispose();
        dispose();
        panel.remove();
      }
    }
  });
}

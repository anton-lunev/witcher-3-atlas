import { oracleFixedSeed, oracleRoute, oracleRouteOf } from "@tanstack/oracles/route";
import fc from "fast-check";
import OlMap from "ol/Map";
import View from "ol/View";
import type BaseLayer from "ol/layer/Base";

// The Oracles runner needs Node. Register deterministic histories through its browser entry.
export function scenes<T>(arbitrary: fc.Arbitrary<T>, numRuns = 32) {
  const options = oracleFixedSeed(5303, { numRuns });
  oracleRoute(oracleRouteOf(options));
  return fc.sample(arbitrary, options);
}

export function scene(layers: Array<BaseLayer>, resolution = 1) {
  const target = document.createElement("div");
  target.style.cssText = "position:absolute;left:0;top:0;width:400px;height:400px";
  document.body.append(target);
  const view = new View({ center: [0, 0], resolution, enableRotation: false });
  const map = new OlMap({ view, target, controls: [], interactions: [], layers, pixelRatio: 1 });
  map.renderSync();
  return {
    map,
    view,
    dispose: () => {
      map.dispose();
      target.remove();
    },
  };
}

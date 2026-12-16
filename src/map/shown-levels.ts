import type OlMap from "ol/Map";
import type { InteriorId } from "../data/schema.ts";
import { unByKey } from "ol/Observable";
import { setObjectiveShownLevels } from "../quests/objective-layer.ts";
import { setLayerShownLevels } from "./features.ts";
import { OBJECTIVE_OVERLAY, PIN_OVERLAY } from "./layer-order.ts";

export type ShownLevels = ReadonlyMap<InteriorId, number>;

const NONE: ShownLevels = new Map();

interface Watch {
  readonly compute: (resolution: number) => ShownLevels;
  readonly changed: (shown: ShownLevels) => void;
}

interface State {
  shown: ShownLevels;
  watch: Watch | undefined;
  resolution: number | undefined;
}

const states = new WeakMap<OlMap, State>();

function stateOf(map: OlMap): State {
  let state = states.get(map);
  if (state === undefined) {
    state = { shown: NONE, watch: undefined, resolution: undefined };
    states.set(map, state);
  }
  return state;
}

export const shownLevelsOf = (map: OlMap): ShownLevels => states.get(map)?.shown ?? NONE;

const sameLevels = (one: ShownLevels, other: ShownLevels): boolean =>
  one.size === other.size && Array.from(one).every(([plan, level]) => other.get(plan) === level);

function apply(map: OlMap, next: ShownLevels): void {
  const state = stateOf(map);
  if (sameLevels(state.shown, next)) return;
  state.shown = next;
  for (const layer of map.getAllLayers()) {
    const overlay: unknown = layer.get("overlay");
    if (overlay === PIN_OVERLAY) setLayerShownLevels(layer, next);
    else if (overlay === OBJECTIVE_OVERLAY) setObjectiveShownLevels(layer, next);
  }
  state.watch?.changed(next);
}

// OpenLayers fires moveend after drawing. Precompose lets the landing regroup just once.
export function watchShownLevels(
  map: OlMap,
  compute: Watch["compute"],
  changed: (shown: ShownLevels) => void,
): () => void {
  const state = stateOf(map);
  state.watch = { compute, changed };
  state.resolution = undefined;
  const key = map.on("precompose", (event) => {
    const frame = event.frameState;
    if (frame === null || frame === undefined) return;
    const [animating = 0, interacting = 0] = frame.viewHints;
    if (animating > 0 || interacting > 0) return;
    const { resolution } = frame.viewState;
    if (resolution === state.resolution) return;
    state.resolution = resolution;
    apply(map, compute(resolution));
  });
  return () => {
    unByKey(key);
    apply(map, NONE);
    if (state.watch?.compute === compute) state.watch = undefined;
  };
}

export function updateShownLevels(map: OlMap): void {
  const state = stateOf(map);
  if (state.watch === undefined) return;
  // A mid-gesture change can sample a different zoom and land back at the last resting view.
  state.resolution = map.getView().getResolution();
  apply(map, state.watch.compute(state.resolution ?? Infinity));
  map.render();
}

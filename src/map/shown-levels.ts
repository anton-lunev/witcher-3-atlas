import type OlMap from "ol/Map";
import type { InteriorId } from "../data/schema.ts";
import { unByKey } from "ol/Observable";
import { setObjectiveShownLevels } from "../quests/objective-layer.ts";
import { setLayerShownLevels } from "./features.ts";
import { OBJECTIVE_OVERLAY, PIN_OVERLAY } from "./layer-order.ts";

// The level drawn of each indoor plan the map draws. They are set as a frame at rest starts, before
// its layers draw, so the frame a zoom lands in shows the new levels with the new zoom, and the pins
// group once in it. The region page does not render again for them.
export type ShownLevels = ReadonlyMap<InteriorId, number>;

const NONE: ShownLevels = new Map();

interface Watch {
  readonly compute: () => ShownLevels;
  readonly changed: (shown: ShownLevels) => void;
}

interface State {
  shown: ShownLevels;
  watch: Watch | undefined;
  // The view the levels were last worked out for.
  view: string;
}

const states = new WeakMap<OlMap, State>();

function stateOf(map: OlMap): State {
  let state = states.get(map);
  if (state === undefined) {
    state = { shown: NONE, watch: undefined, view: "" };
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

// `compute` works the levels out from the view as it is; `changed` hears each new set.
export function watchShownLevels(
  map: OlMap,
  compute: () => ShownLevels,
  changed: (shown: ShownLevels) => void,
): () => void {
  const state = stateOf(map);
  state.watch = { compute, changed };
  state.view = "";
  const key = map.on("precompose", (event) => {
    const frame = event.frameState;
    if (frame === null || frame === undefined) return;
    const [animating = 0, interacting = 0] = frame.viewHints;
    if (animating > 0 || interacting > 0) return;
    const { center, resolution, rotation } = frame.viewState;
    const view = `${resolution},${center.join(",")},${rotation},${frame.size.join(",")}`;
    if (view === state.view) return;
    state.view = view;
    apply(map, compute());
  });
  return () => {
    unByKey(key);
    apply(map, NONE);
    if (state.watch?.compute === compute) state.watch = undefined;
  };
}

// For a change the view does not make, such as the floor in the URL or indoor maps turned off.
export function updateShownLevels(map: OlMap): void {
  const { watch } = stateOf(map);
  if (watch === undefined) return;
  apply(map, watch.compute());
  map.render();
}

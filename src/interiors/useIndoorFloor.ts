import { useAtomValue } from "@effect/atom-react";
import type OlMap from "ol/Map";
import type { FeatureId, FloorId, InteriorIndex } from "../data/schema.ts";
import { useRegionSearch, type RegionHistory, type RegionSearch } from "../state/url.ts";
import { flyInside } from "./go-inside.ts";
import { focusedPlanAtom } from "./indoor-state.ts";
import { findPlan, nearestLevel, plansOf, type Plan } from "./plans.ts";

// A floor the player chose: the level picker, the level keys and the card's Go inside.
const PLAYER_FLOOR = { floorBy: undefined, hiddenFloor: undefined } as const;

// The floor state of the region page: the levels the shortcuts step, those of the plan in focus on
// the map, and "Go inside", which draws a plan's floor on the map and flies there.
export function useIndoorFloor(args: {
  readonly index: InteriorIndex | undefined;
  readonly map: OlMap | undefined;
}) {
  const focusId = useAtomValue(focusedPlanAtom);
  const { search, historyState, setSearch, writeSearch } = useRegionSearch();
  const { index, map } = args;
  const focus =
    index === undefined || focusId === undefined
      ? undefined
      : plansOf(index).find(({ id }) => id === focusId);
  const asked = search.floor;
  const askedPlan = asked === undefined || index === undefined ? undefined : findPlan(index, asked);
  const stops: ReadonlyArray<FloorId> =
    focus === undefined
      ? []
      : focus.levels.flatMap((members) => members.slice(0, 1).map(({ id }) => id));
  const at =
    focus === undefined || asked === undefined || askedPlan !== focus
      ? 0
      : nearestLevel(focus, asked);
  // docs/ui.md, 6.17, Ruling: a plan a selection drew hides with it; one the player chose stays.
  const fromSelection = askedPlan !== undefined && historyState?.floorBy === "selection";
  const stepTo = (next: number) => {
    const floor = stops[next];
    return floor === undefined
      ? undefined
      : () => setSearch({ floor }, { replace: true, state: PLAYER_FLOOR });
  };

  // What choosing an indoor place writes beside its floor: the plan is the selection's unless the
  // player already chose that plan.
  const byChoosing = (plan: Plan | undefined): RegionHistory => ({
    floorBy: plan !== undefined && plan === askedPlan && !fromSelection ? undefined : "selection",
    hiddenFloor: undefined,
  });

  // What a selection that goes away writes: its plan leaves with it and stays hidden while the
  // view is over it. Nothing when the player chose the plan.
  const leaving: { patch: Partial<RegionSearch>; state: RegionHistory } = fromSelection
    ? { patch: { floor: undefined }, state: { floorBy: undefined, hiddenFloor: asked } }
    : { patch: {}, state: {} };

  return {
    byChoosing,
    leaving,
    floorDown: stepTo(at - 1),
    floorUp: stepTo(at + 1),
    // One write for the floor and the place, which stays selected; the flight waits a frame for
    // the place's card, which it keeps clear of.
    goInside: (floor: FloorId, feature?: FeatureId) => {
      const plan = index === undefined ? undefined : findPlan(index, floor);
      void writeSearch(feature === undefined ? { floor } : { floor, sel: feature }, {
        replace: feature === undefined || feature === search.sel,
        state: {
          focusedObjective: undefined,
          ...(feature === undefined ? PLAYER_FLOOR : byChoosing(plan)),
        },
      }).then(() => {
        if (map !== undefined && plan !== undefined)
          requestAnimationFrame(() => flyInside(map, plan));
      });
    },
  };
}

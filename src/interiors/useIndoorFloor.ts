import { useAtomValue } from "@effect/atom-react";
import type OlMap from "ol/Map";
import type { Feature, FeatureId, FloorId, InteriorIndex, PinArt } from "../data/schema.ts";
import { moveTo } from "../map/motion.ts";
import { interiorsOnMapAtom } from "../state/preferences.ts";
import { useRegionSearch } from "../state/url.ts";
import { focusedPlanAtom } from "./indoor-state.ts";
import { findFloor } from "./model.ts";
import { drawnOnMap } from "./overlay.ts";
import { findPlan, levelFloor, levelOfFloor, nearestLevel, plansOf, stopOf } from "./plans.ts";

// A pin shown in the whole plan: an entrance drawn on it, or an indoor pin in the level list.
export interface PlanPin {
  readonly featureId: FeatureId;
  readonly position: { readonly x: number; readonly y: number };
  readonly level: number;
  readonly label: string;
  readonly art: PinArt | undefined;
}

// The floor and plan state of the region page: the open dialog, the level the shortcuts step,
// the dialog's title and pins. With indoor maps the URL's floor is the level drawn on the map,
// and the dialog opens only when asked for, by a history entry the opening pushed.
export function useIndoorFloor(args: {
  readonly index: InteriorIndex | undefined;
  readonly map: OlMap | undefined;
  readonly features: ReadonlyArray<Feature> | undefined;
  readonly selected: FeatureId | undefined;
  readonly labelOf: (feature: Feature) => string;
  readonly artOf: (pinType: string) => PinArt | undefined;
}) {
  const indoorMaps = useAtomValue(interiorsOnMapAtom);
  const focusId = useAtomValue(focusedPlanAtom);
  const { search, historyState, setSearch, openFloor } = useRegionSearch();
  const { index, map, features } = args;
  const asked = index === undefined || search.floor === undefined ? undefined : search.floor;
  const open =
    asked === undefined || index === undefined || (indoorMaps && historyState?.floorOpened !== true)
      ? undefined
      : findFloor(index, asked);
  const plan =
    open === undefined || index === undefined ? undefined : findPlan(index, open.floor.id);
  const focus =
    !indoorMaps || index === undefined || focusId === undefined
      ? undefined
      : plansOf(index).find(({ id }) => id === focusId);

  // The floor shortcuts step the open plan's choices, floors without a picture included, or the
  // levels of the plan in focus on the map, which draws only pictures.
  const askedPlan = asked === undefined || index === undefined ? undefined : findPlan(index, asked);
  const stops: ReadonlyArray<FloorId> =
    open !== undefined
      ? (plan?.stops.map(({ floor }) => floor) ?? open.interior.floors.map(({ id }) => id))
      : focus === undefined
        ? []
        : focus.levels.flatMap((members) => members.slice(0, 1).map(({ id }) => id));
  const at =
    open !== undefined
      ? plan === undefined
        ? open.number - 1
        : stopOf(plan, open.floor.id)
      : focus === undefined || asked === undefined || askedPlan !== focus
        ? 0
        : nearestLevel(focus, asked);
  const stepTo = (next: number) => {
    const floor = stops[next];
    return floor === undefined ? undefined : () => setSearch({ floor }, { replace: true });
  };

  const byId = new Map((features ?? []).map((feature) => [feature.id, feature]));
  const pinOf = (featureId: FeatureId, level: number): PlanPin | undefined => {
    const feature = byId.get(featureId);
    return feature === undefined
      ? undefined
      : {
          featureId,
          position: feature.position,
          level,
          label: args.labelOf(feature),
          art: args.artOf(feature.pinType),
        };
  };
  const entrances = (plan?.entrances ?? []).flatMap(
    ({ featureId, level }) => pinOf(featureId, level) ?? [],
  );
  const planFloors = new Set(plan?.floors.map(({ id }) => id));
  const pins =
    plan === undefined
      ? []
      : (features ?? []).flatMap((feature) =>
          feature.floorId === undefined ||
          !planFloors.has(feature.floorId) ||
          entrances.some(({ featureId }) => featureId === feature.id)
            ? []
            : (pinOf(feature.id, levelOfFloor(plan, feature.floorId)) ?? []),
        );
  const selectedEntrance = entrances.find(({ featureId }) => featureId === args.selected);

  const drawnHere = (floor: FloorId) => {
    const target = index === undefined ? undefined : findPlan(index, floor);
    const resolution = map?.getView().getResolution();
    return (
      indoorMaps &&
      index !== undefined &&
      target !== undefined &&
      resolution !== undefined &&
      drawnOnMap(index, target, resolution, askedPlan)
    );
  };

  return {
    open,
    // The selected entrance names the place on every level of its plan.
    name: selectedEntrance?.label,
    entrances,
    pins,
    floorDown: stepTo(at - 1),
    floorUp: stepTo(at + 1),
    // A drawn plan shows itself; its hover preview would only cover it.
    previewQuiet: drawnHere,
    // A click on a drawn plan opens it at the level the map shows.
    openFloor: (floor: FloorId, feature?: FeatureId) =>
      openFloor(
        feature === undefined &&
          drawnHere(floor) &&
          asked !== undefined &&
          index !== undefined &&
          findPlan(index, asked) === findPlan(index, floor)
          ? asked
          : floor,
        feature,
      ),
    // With indoor maps the pin's floor, or an entrance's level, stays in the URL for the map to draw.
    showPin: (pin: PlanPin) => {
      const own = byId.get(pin.featureId)?.floorId;
      const floor = !indoorMaps
        ? undefined
        : (own ?? (plan === undefined ? undefined : levelFloor(plan, pin.level)));
      setSearch({ sel: pin.featureId, floor }, { replace: true, state: { floorOpened: false } });
      if (map !== undefined) moveTo(map.getView(), [pin.position.x, pin.position.y]);
    },
    changeFloor: (floor: FloorId) => setSearch({ floor }, { replace: true }),
  };
}

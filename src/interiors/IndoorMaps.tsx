import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { Toggle, ToggleGroup } from "@ui-sdk/react/toggle";
import { cn } from "cn";
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import type OlView from "ol/View";
import { Button, buttonVariants } from "../components/ui/button.tsx";
import type { FloorId, InteriorId, InteriorIndex } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { useMap } from "../map/MapContext.ts";
import { fitTo } from "../map/motion.ts";
import { CLUSTER_FIT_PADDING } from "../map/selection.ts";
import { interiorsOnMapAtom } from "../state/preferences.ts";
import { useRegionSearch } from "../state/url.ts";
import { TEXT_BUTTON } from "../ui/classes.ts";
import { focusedPlanAtom, shownLevelsAtom } from "./indoor-state.ts";
import { BUILDING_MAX_RESOLUTION, CAVE_MAX_RESOLUTION, createIndoorOverlay } from "./overlay.ts";
import {
  findPlan,
  isBuilding,
  levelFloor,
  levelNumber,
  nearestLevel,
  planAt,
  planExtent,
  plansOf,
  settlementCaves,
  type Plan,
} from "./plans.ts";

// Which plans a zoom draws: buildings and caves by their thresholds, but a cave under a settlement
// only when chosen, that is when the URL's floor is in it (docs/ui.md, 6.17).
function drawnBy(
  index: InteriorIndex,
  chosen: Plan | undefined,
  caves: boolean,
  buildings: boolean,
): (plan: Plan) => boolean {
  const settlements = settlementCaves(index);
  return (plan) =>
    isBuilding(plan) ? buildings : caves && (plan === chosen || !settlements.has(plan.id));
}

// The level drawn of a plan: the chosen floor's, even out of focus, so a selected pin's level stays
// drawn; a floor without a picture draws its nearest pictured level.
function levelIn(plan: Plan, chosen: Plan | undefined, floor: FloorId | undefined): number {
  return plan === chosen && floor !== undefined ? nearestLevel(plan, floor) : 0;
}

// What the view shows of the plans: the one under its centre, and which kinds are drawn at its
// zoom. A string, so the snapshot compares by value.
function viewSnapshot(
  view: OlView,
  index: InteriorIndex,
  chosen: Plan | undefined,
  on: boolean,
): string {
  const [x, y] = view.getCenter() ?? [];
  const resolution = view.getResolution();
  if (!on || x === undefined || y === undefined || resolution === undefined) return "";
  const caves = resolution <= CAVE_MAX_RESOLUTION;
  const buildings = resolution <= BUILDING_MAX_RESOLUTION;
  const drawn = drawnBy(index, chosen, caves, buildings);
  // A chosen settlement cave keeps the focus over the houses above it, or zooming in would drop it.
  const kept = chosen !== undefined && settlementCaves(index).has(chosen.id) ? chosen : undefined;
  const focus = planAt(plansOf(index), { x, y }, drawn, kept);
  return JSON.stringify([focus?.id ?? null, caves, buildings]);
}

function parseSnapshot(snapshot: string): {
  readonly focusId: InteriorId | undefined;
  readonly caves: boolean;
  readonly buildings: boolean;
} {
  if (snapshot === "") return { focusId: undefined, caves: false, buildings: false };
  const [focusId, caves, buildings] = JSON.parse(snapshot) as [InteriorId | null, boolean, boolean];
  return { focusId: focusId ?? undefined, caves, buildings };
}

// Indoor maps the way a street map shows them: zoomed in, each plan is drawn in place, one level at
// a time, and the plan under the view's centre gets a level picker beside the map. The URL's floor
// is the level drawn there, so a shared link lands on the same plan and level.
export function IndoorMaps(props: {
  readonly index: InteriorIndex;
  readonly baseUrl: string;
  // The selected pin's floor: choosing an indoor pin moves to the pin, not to its whole plan.
  readonly selectedFloor: FloorId | undefined;
}): ReactNode {
  const map = useMap();
  const on = useAtomValue(interiorsOnMapAtom);
  const setShownLevels = useAtomSet(shownLevelsAtom);
  const setFocused = useAtomSet(focusedPlanAtom);
  const { t } = useTranslation();
  const { search, historyState, setSearch, openFloor } = useRegionSearch();
  const { index, baseUrl } = props;
  const minResolution = map.getView().getMinResolution();
  const create = () => ({
    index,
    minResolution,
    overlay: createIndoorOverlay(index, baseUrl, minResolution),
  });
  const [made, setMade] = useState(create);
  if (made.index !== index || made.minResolution !== minResolution) setMade(create());
  const { overlay } = made;
  const plans = plansOf(index);
  // The fly a link starts ends on its plan; until then the view's plan is not the user's choice.
  const flying = useRef(false);

  const asked = search.floor === undefined ? undefined : findPlan(index, search.floor);
  const snapshot = useSyncExternalStore(
    (changed) => {
      map.on("moveend", changed);
      return () => map.un("moveend", changed);
    },
    () => viewSnapshot(map.getView(), index, asked, on),
  );
  const { focusId, caves, buildings } = parseSnapshot(snapshot);
  const focus = focusId === undefined ? undefined : plans.find(({ id }) => id === focusId);
  const lastFocus = useRef(focusId);
  const linked = focus !== undefined && asked === focus ? search.floor : undefined;
  const level = focus === undefined ? 0 : levelIn(focus, asked, search.floor);
  const dialogOpen = historyState?.floorOpened === true;

  useEffect(() => {
    if (!on) return;
    map.addLayer(overlay.layer);
    return () => {
      map.removeLayer(overlay.layer);
    };
  }, [map, overlay, on]);

  const floor = search.floor;
  useEffect(() => {
    const drawn = drawnBy(index, asked, caves, buildings);
    const shown = new Map<InteriorId, number>(
      plans.flatMap((plan) => (drawn(plan) ? [[plan.id, levelIn(plan, asked, floor)]] : [])),
    );
    overlay.show(shown, focus?.id);
    setShownLevels(shown);
    setFocused(focus?.id);
  }, [overlay, index, plans, asked, floor, focus, caves, buildings, setShownLevels, setFocused]);
  useEffect(
    () => () => {
      setShownLevels(new Map());
      setFocused(undefined);
    },
    [setShownLevels, setFocused],
  );

  // A floor asked for elsewhere (a link, the card's button, turning indoor maps on) brings its
  // plan into view.
  const bringIntoView = useEffectEvent((plan: Plan | undefined) => {
    const extent = plan === undefined ? undefined : planExtent(plan);
    if (!on || plan === undefined || plan === focus || extent === undefined) return;
    if (props.selectedFloor !== undefined && findPlan(index, props.selectedFloor) === plan) return;
    flying.current = true;
    fitTo(map.getView(), [...extent], CLUSTER_FIT_PADDING);
  });
  useEffect(() => {
    bringIntoView(asked);
  }, [asked, on]);

  // Moving off a plan leaves its level behind, so the URL never names a plan the map does not show.
  // A view animation ends in one moveend, which is the fly's landing whether or not it changed plan.
  // A selected pin's floor stays while the pin is selected.
  const forgetStaleFloor = useEffectEvent(() => {
    const now = parseSnapshot(viewSnapshot(map.getView(), index, asked, on)).focusId;
    const was = lastFocus.current;
    lastFocus.current = now;
    if (flying.current) {
      flying.current = false;
      return;
    }
    if (now === was || !on || dialogOpen || asked === undefined || asked.id === now) return;
    if (props.selectedFloor !== undefined && findPlan(index, props.selectedFloor) === asked) return;
    setSearch({ floor: undefined }, { replace: true });
  });
  useEffect(() => {
    const ended = () => forgetStaleFloor();
    map.on("moveend", ended);
    return () => map.un("moveend", ended);
  }, [map]);

  if (!on || focus === undefined) return null;
  const pickLevel = (floor: FloorId) =>
    setSearch({ floor }, { replace: true, state: { floorOpened: false } });
  const openPlan = () => {
    const floor = linked ?? levelFloor(focus, level);
    if (floor !== undefined) openFloor(floor);
  };
  return (
    <div className="absolute top-1/2 left-2.5 z-10 flex -translate-y-1/2 flex-col items-start gap-2 lg:left-w3-left-clearance">
      {focus.levels.length < 2 ? null : (
        <LevelPicker plan={focus} level={level} onLevel={pickLevel} />
      )}
      <Button className={TEXT_BUTTON} onClick={openPlan}>
        {t("interior.openPlan")}
      </Button>
    </div>
  );
}

function LevelPicker(props: {
  readonly plan: Plan;
  readonly level: number;
  readonly onLevel: (floor: FloorId) => void;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const choices = props.plan.levels.flatMap((members, number) =>
    members.slice(0, 1).map(({ id }) => ({ id, number: levelNumber(props.plan, number) })),
  );
  const chosen = choices[props.level]?.id;
  return (
    <ToggleGroup<FloorId>
      orientation="vertical"
      aria-label={t("interior.levels")}
      className="flex flex-col gap-1"
      value={chosen === undefined ? [] : [chosen]}
      deselectable={false}
      onValueChange={([id]) => {
        if (id !== undefined) props.onLevel(id);
      }}
    >
      {/* Highest first, as floors stack. */}
      {choices.toReversed().map(({ id, number }) => (
        <Toggle
          key={id}
          value={id}
          aria-label={t("interior.level", { number })}
          render={
            <button
              type="button"
              className={cn(buttonVariants({ className: `${TEXT_BUTTON} min-w-12` }))}
            />
          }
        >
          {formatNumber(number, i18n.resolvedLanguage)}
        </Toggle>
      ))}
    </ToggleGroup>
  );
}

import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { Toggle, ToggleGroup } from "@ui-sdk/react/toggle";
import { ArrowDown, ArrowUp, Minus } from "lucide-react";
import {
  useEffect,
  useEffectEvent,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import type OlMap from "ol/Map";
import { containsXY, intersects } from "ol/extent";
import type { FloorId, InteriorId, InteriorIndex } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { useMap } from "../map/MapContext.ts";
import { interiorsOnMapAtom } from "../state/preferences.ts";
import { useRegionSearch } from "../state/url.ts";
import { PANEL } from "../ui/classes.ts";
import { flyInside, openMiddle } from "./go-inside.ts";
import { focusedPlanAtom, shownLevelsAtom } from "./indoor-state.ts";
import { levelWords } from "./level-words.ts";
import {
  BUILDING_MAX_RESOLUTION,
  CAVE_MAX_RESOLUTION,
  createIndoorOverlay,
  hiddenUnderTown,
} from "./overlay.ts";
import {
  findPlan,
  indoorAt,
  isBuilding,
  nearestLevel,
  planAt,
  planExtent,
  plansOf,
  type Plan,
} from "./plans.ts";

// Which plans a zoom draws: buildings and caves by their thresholds, but a cave under a settlement
// only when chosen, that is when the URL's floor is in it. With indoor maps off only the chosen plan
// is drawn, the one "Go inside" asked for (docs/ui.md, 6.17).
function drawnBy(
  index: InteriorIndex,
  chosen: Plan | undefined,
  caves: boolean,
  buildings: boolean,
  on: boolean,
): (plan: Plan) => boolean {
  return (plan) =>
    (isBuilding(plan) ? buildings : caves) &&
    (plan === chosen || (on && !hiddenUnderTown(index, plan, chosen)));
}

// The level drawn of a plan: the chosen floor's, even out of focus, so a selected pin's level stays
// drawn; a floor without a picture draws its nearest pictured level.
function levelIn(plan: Plan, chosen: Plan | undefined, floor: FloorId | undefined): number {
  return plan === chosen && floor !== undefined ? nearestLevel(plan, floor) : 0;
}

// What the view shows of the plans: the one in focus, and which kinds are drawn at its zoom. A
// string, so the snapshot compares by value.
function viewSnapshot(
  map: OlMap,
  index: InteriorIndex,
  chosen: Plan | undefined,
  on: boolean,
): string {
  const view = map.getView();
  const [x, y] = view.getCenter() ?? [];
  const resolution = view.getResolution();
  if (x === undefined || y === undefined || resolution === undefined) return "";
  if (!on && chosen === undefined) return "";
  const caves = resolution <= CAVE_MAX_RESOLUTION;
  const buildings = resolution <= BUILDING_MAX_RESOLUTION;
  const drawn = drawnBy(index, chosen, caves, buildings, on);
  // The chosen plan keeps the focus while it holds the view's centre or reaches the middle of the
  // part of the map no panel covers, where "Go inside" puts it; so a chosen settlement cave stays
  // in focus over the houses above it.
  const chosenExtent = chosen === undefined ? undefined : planExtent(chosen);
  const middle = chosenExtent === undefined ? undefined : openMiddle(map);
  const kept =
    chosen !== undefined &&
    chosenExtent !== undefined &&
    drawn(chosen) &&
    (containsXY([...chosenExtent], x, y) ||
      (middle !== undefined && intersects([...chosenExtent], middle)));
  const focus = kept ? chosen : planAt(plansOf(index), { x, y }, drawn);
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
// is the level drawn there, so a shared link lands on the same plan and level, even with indoor
// maps off.
export function IndoorMaps(props: {
  readonly index: InteriorIndex;
  readonly baseUrl: string;
  // The selected pin's floor: choosing an indoor pin moves to the pin, not to its whole plan.
  readonly selectedFloor: FloorId | undefined;
  // Which panels lie over the map. The focus reads their boxes, which exist only after a render.
  readonly panels: string;
}): ReactNode {
  const map = useMap();
  const on = useAtomValue(interiorsOnMapAtom);
  const setShownLevels = useAtomSet(shownLevelsAtom);
  const setFocused = useAtomSet(focusedPlanAtom);
  const { search, setSearch } = useRegionSearch();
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
    () => viewSnapshot(map, index, asked, on),
  );
  const [, recheck] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    recheck();
  }, [props.panels]);
  const { focusId, caves, buildings } = parseSnapshot(snapshot);
  const focus = focusId === undefined ? undefined : plans.find(({ id }) => id === focusId);
  const lastFocus = useRef(focusId);
  const level = focus === undefined ? 0 : levelIn(focus, asked, search.floor);

  useEffect(() => {
    map.addLayer(overlay.layer);
    return () => {
      map.removeLayer(overlay.layer);
    };
  }, [map, overlay]);

  const floor = search.floor;
  useEffect(() => {
    const levelsOf = (drawn: (plan: Plan) => boolean) =>
      new Map<InteriorId, number>(
        plans.flatMap((plan) => (drawn(plan) ? [[plan.id, levelIn(plan, asked, floor)]] : [])),
      );
    // The overlay gets every plan it may draw and applies the zoom limits on each frame, so a plan
    // appears during a zoom, not after it; the pins hide by the plans drawn once the view settles.
    overlay.show(levelsOf(drawnBy(index, asked, true, true, on)), focus?.id);
    setShownLevels(levelsOf(drawnBy(index, asked, caves, buildings, on)));
    setFocused(focus?.id);
  }, [
    overlay,
    index,
    plans,
    asked,
    floor,
    focus,
    caves,
    buildings,
    on,
    setShownLevels,
    setFocused,
  ]);
  useEffect(
    () => () => {
      setShownLevels(new Map());
      setFocused(undefined);
    },
    [setShownLevels, setFocused],
  );

  // A floor asked for elsewhere (a link, turning indoor maps on) brings its plan into view; "Go
  // inside" flies there itself, and a selected pin's floor keeps the view on the pin.
  const bringIntoView = useEffectEvent((plan: Plan | undefined) => {
    if (plan === undefined || plan === focus) return;
    if (props.selectedFloor !== undefined && findPlan(index, props.selectedFloor) === plan) return;
    flying.current = true;
    flyInside(map, plan);
  });
  useEffect(() => {
    bringIntoView(asked);
  }, [asked, on]);

  // Moving off a plan leaves its level behind, so the URL never names a plan the map does not show.
  // A view animation ends in one moveend, which is the fly's landing whether or not it changed plan.
  // A selected pin's floor stays while the pin is selected.
  const forgetStaleFloor = useEffectEvent(() => {
    const now = parseSnapshot(viewSnapshot(map, index, asked, on)).focusId;
    const was = lastFocus.current;
    lastFocus.current = now;
    if (flying.current) {
      flying.current = false;
      return;
    }
    if (now === was || asked === undefined || asked.id === now) return;
    if (props.selectedFloor !== undefined && findPlan(index, props.selectedFloor) === asked) return;
    setSearch({ floor: undefined }, { replace: true });
  });
  useEffect(() => {
    const ended = () => forgetStaleFloor();
    map.on("moveend", ended);
    return () => map.un("moveend", ended);
  }, [map]);

  // A plan of one level still gets its one button, which says the map is inside and on which floor.
  if (focus === undefined) return null;
  const pickLevel = (floor: FloorId) => setSearch({ floor }, { replace: true });
  return (
    <div className="absolute top-1/2 left-2.5 z-10 -translate-y-1/2 sheet:top-[calc(var(--spacing-w3-top-row)+var(--spacing-w3-edge-gutter))] sheet:translate-y-0 lg:left-w3-left-clearance">
      <LevelPicker index={index} plan={focus} level={level} onLevel={pickLevel} />
    </div>
  );
}

// One button per level, highest first as floors stack, the level drawn pressed: the floor buttons
// of a street map's indoor view (docs/ui.md, 6.17).
function LevelPicker(props: {
  readonly index: InteriorIndex;
  readonly plan: Plan;
  readonly level: number;
  readonly onLevel: (floor: FloorId) => void;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const choices = props.plan.levels.flatMap((members) =>
    members.slice(0, 1).flatMap(({ id }) => {
      const at = indoorAt(props.index, id);
      return at === undefined ? [] : [{ id, at }];
    }),
  );
  const chosen = choices[props.level]?.id;
  return (
    <ToggleGroup<FloorId>
      orientation="vertical"
      aria-label={t("interior.levels")}
      className={`${PANEL} flex flex-col`}
      value={chosen === undefined ? [] : [chosen]}
      deselectable={false}
      onValueChange={([id]) => {
        if (id !== undefined) props.onLevel(id);
      }}
    >
      {choices.toReversed().map(({ id, at }) => {
        const words = levelWords(t, at, i18n.resolvedLanguage);
        return (
          <Toggle
            key={id}
            value={id}
            aria-label={words}
            title={words}
            render={<button type="button" className={LEVEL_BUTTON} />}
          >
            {at.place === "below" ? <ArrowDown aria-hidden="true" className={ARROW} /> : null}
            {at.place === "ground" ? <Minus aria-hidden="true" className={ARROW} /> : null}
            {at.place === "above" ? <ArrowUp aria-hidden="true" className={ARROW} /> : null}
            {formatNumber(at.number, i18n.resolvedLanguage)}
          </Toggle>
        );
      })}
    </ToggleGroup>
  );
}

// 40 px on a desktop, 48 px on a touch screen (docs/ui.md, 6.17).
const LEVEL_BUTTON =
  "w3-sel-map flex size-12 cursor-pointer items-center justify-center gap-0.5 text-w3-muted w3-type-header transition-colors ease-out hover:bg-w3-row-hover hover:text-w3-bright focus-visible:outline-2 focus-visible:outline-w3-accent aria-pressed:bg-w3-row-hover aria-pressed:text-w3-bright aria-pressed:after:visible lg:size-10";
const ARROW = "size-3.5 shrink-0 text-w3-accent";

import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { Toggle, ToggleGroup } from "@ui-sdk/react/toggle";
import { ArrowDown, ArrowUp, Minus } from "lucide-react";
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import type OlMap from "ol/Map";
import { containsXY, intersects } from "ol/extent";
import { unByKey } from "ol/Observable";
import type { FloorId, InteriorId, InteriorIndex } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { pinRevision } from "../map/features.ts";
import { useMap } from "../map/MapContext.ts";
import { pinsInExtent } from "../map/selection.ts";
import { updateShownLevels, watchShownLevels } from "../map/shown-levels.ts";
import { passWheelToMap } from "../map/wheel-zoom.ts";
import { interiorsOnMapAtom } from "../state/preferences.ts";
import { useRegionSearch } from "../state/url.ts";
import { PANEL_GLASS } from "../ui/classes.ts";
import { coveredRoom, flyInside, openMiddle } from "./go-inside.ts";
import { focusedPlanAtom, shownLevelsAtom } from "./indoor-state.ts";
import { levelWords } from "./level-words.ts";
import {
  BUILDING_MAX_RESOLUTION,
  CAVE_MAX_RESOLUTION,
  createIndoorOverlay,
  drawnAt,
  hiddenUnderTown,
} from "./overlay.ts";
import {
  findPlan,
  indoorAt,
  type IndoorAt,
  levelFloors,
  isBuilding,
  nearestLevel,
  planAt,
  planExtent,
  plansOf,
  type Plan,
} from "./plans.ts";

// Which plans a zoom draws: buildings and caves by their thresholds, but a cave under a settlement
// only when chosen, that is when the URL's floor is in it. With indoor maps off only the chosen plan
// is drawn, the one "Go inside" asked for (docs/ui.md, 6.17). A plan the player deselected away
// stays hidden, though the zoom would draw it, until the view leaves it (Ruling: a plan follows its
// selection).
function drawnBy(
  index: InteriorIndex,
  chosen: Plan | undefined,
  caves: boolean,
  buildings: boolean,
  on: boolean,
  hidden: Plan | undefined,
): (plan: Plan) => boolean {
  return (plan) =>
    (isBuilding(plan) ? buildings : caves) &&
    (plan === chosen || (on && plan !== hidden && !hiddenUnderTown(index, plan, chosen)));
}

// A plan holds the view while its box holds the view's centre or reaches the middle of the part of
// the map no panel covers, where "Go inside" puts it.
function holdsView(map: OlMap, plan: Plan): boolean {
  const [x, y] = map.getView().getCenter() ?? [];
  const extent = planExtent(plan);
  if (extent === undefined || x === undefined || y === undefined) return false;
  const middle = openMiddle(map);
  return containsXY([...extent], x, y) || (middle !== undefined && intersects([...extent], middle));
}

export function planInView(map: OlMap, plan: Plan): boolean {
  return drawnAt(plan, map.getView().getResolution() ?? Infinity) && holdsView(map, plan);
}

// The level drawn of a plan: the chosen floor's, even out of focus, so a selected pin's level stays
// drawn; a floor without a picture draws its nearest pictured level.
function levelIn(plan: Plan, chosen: Plan | undefined, floor: FloorId | undefined): number {
  return plan === chosen && floor !== undefined ? nearestLevel(plan, floor) : 0;
}

// What the view shows of the plans: the one in focus, and which kinds are drawn at its zoom. A
// string, so the snapshot compares by value.
// The level drawn of each plan `drawn` keeps.
const levelsOf = (
  plans: ReadonlyArray<Plan>,
  drawn: (plan: Plan) => boolean,
  asked: Plan | undefined,
  floor: FloorId | undefined,
) =>
  new Map<InteriorId, number>(
    plans.flatMap((plan) => (drawn(plan) ? [[plan.id, levelIn(plan, asked, floor)]] : [])),
  );

function viewSnapshot(
  map: OlMap,
  index: InteriorIndex,
  chosen: Plan | undefined,
  on: boolean,
  hidden: Plan | undefined,
): string {
  const view = map.getView();
  const [x, y] = view.getCenter() ?? [];
  const resolution = view.getResolution();
  if (x === undefined || y === undefined || resolution === undefined) return "";
  if (!on && chosen === undefined) return "";
  const caves = resolution <= CAVE_MAX_RESOLUTION;
  const buildings = resolution <= BUILDING_MAX_RESOLUTION;
  const drawn = drawnBy(index, chosen, caves, buildings, on, hidden);
  // The chosen plan keeps the focus while it holds the view; so a chosen settlement cave stays in
  // focus over the houses above it.
  const kept = chosen !== undefined && drawn(chosen) && holdsView(map, chosen);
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
  readonly fitOnArrival: boolean;
  // The selected pin's floor: choosing an indoor pin moves to the pin, not to its whole plan.
  readonly selectedFloor: FloorId | undefined;
  // The name of the signpost or harbour nearest a plan, if one is near.
  readonly placeName: (plan: Plan) => string | undefined;
  // Which panels lie over the map. The focus reads their boxes, which exist only after a render.
  readonly panels: string;
}): ReactNode {
  const { t } = useTranslation();
  const map = useMap();
  const on = useAtomValue(interiorsOnMapAtom);
  const setShownLevels = useAtomSet(shownLevelsAtom);
  const setFocused = useAtomSet(focusedPlanAtom);
  const { search, historyState, setSearch } = useRegionSearch();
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
  const hiddenFloor = historyState?.hiddenFloor;
  const hidden = hiddenFloor === undefined ? undefined : findPlan(index, hiddenFloor);
  const snapshot = useSyncExternalStore(
    (changed) => {
      map.on("moveend", changed);
      return () => map.un("moveend", changed);
    },
    () => viewSnapshot(map, index, asked, on, hidden),
  );
  const [, recheck] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    recheck();
  }, [props.panels]);
  const { focusId } = parseSnapshot(snapshot);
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
  // The pins and quest marks hide by the plans drawn at rest, worked out as the frame a view
  // settles in starts (src/map/shown-levels.ts).
  const levelsNow = useEffectEvent(() => {
    const now = parseSnapshot(viewSnapshot(map, index, asked, on, hidden));
    return levelsOf(
      plans,
      drawnBy(index, asked, now.caves, now.buildings, on, hidden),
      asked,
      floor,
    );
  });
  useEffect(() => watchShownLevels(map, () => levelsNow(), setShownLevels), [map, setShownLevels]);
  useEffect(() => {
    // The overlay gets every plan it may draw and applies the zoom limits on each frame, so a plan
    // appears during a zoom, not after it.
    overlay.show(
      levelsOf(plans, drawnBy(index, asked, true, true, on, hidden), asked, floor),
      focus?.id,
      asked?.id,
    );
    updateShownLevels(map);
    setFocused(focus?.id);
  }, [map, overlay, index, plans, asked, floor, focus, on, hidden, setFocused]);
  useEffect(() => () => setFocused(undefined), [setFocused]);

  // Only a bare floor link needs a fit. Go inside and card links place the camera themselves.
  const pendingFit = useRef(props.fitOnArrival);
  const bringIntoView = useEffectEvent((plan: Plan | undefined) => {
    if (!pendingFit.current) return;
    pendingFit.current = false;
    if (plan === undefined || plan === focus) return;
    if (props.selectedFloor !== undefined && findPlan(index, props.selectedFloor) === plan) return;
    flying.current = true;
    flyInside(map, plan);
  });
  useEffect(() => {
    bringIntoView(asked);
  }, [asked]);

  // Moving off a plan leaves its level behind, so the URL never names a plan the map does not show.
  // A view animation ends in one moveend, which is the fly's landing whether or not it changed plan.
  // A selected pin's floor stays while the pin is selected.
  const forgetStaleFloor = useEffectEvent(() => {
    const now = parseSnapshot(viewSnapshot(map, index, asked, on, hidden)).focusId;
    const was = lastFocus.current;
    lastFocus.current = now;
    if (flying.current) {
      flying.current = false;
      return;
    }
    if (now === was || asked === undefined || asked.id === now) return;
    if (props.selectedFloor !== undefined && findPlan(index, props.selectedFloor) === asked) return;
    setSearch({ floor: undefined }, { replace: true, state: { floorBy: undefined } });
  });
  // A deselected plan comes back once the view has left it: panned off, or zoomed out past the
  // zoom that draws it, so the next visit shows it as any plan.
  const forgetHidden = useEffectEvent(() => {
    if (hidden === undefined) return;
    if (planInView(map, hidden)) return;
    setSearch({}, { replace: true, state: { hiddenFloor: undefined } });
  });
  useEffect(() => {
    const ended = () => {
      forgetStaleFloor();
      forgetHidden();
    };
    map.on("moveend", ended);
    return () => map.un("moveend", ended);
  }, [map]);

  const name = focus === undefined ? undefined : props.placeName(focus);
  const choices = focus === undefined ? [] : levelChoices(index, focus);
  const beside = useRef<HTMLDivElement>(null);
  // Beside the plan in focus, on the side that covers the fewest pins, inside the part of the map
  // no panel covers. A layout effect, so the panel never paints a frame at the map's corner.
  useLayoutEffect(() => {
    const extent = focus === undefined ? undefined : planExtent(focus);
    if (extent === undefined) return;
    // The side is chosen while the map rests, so the panel does not hop while it moves: when the
    // view lands, the panels over the map change, or the pins load or change.
    let side = 0;
    let room: ReadonlyArray<number> | undefined;
    let wide = 0;
    let tall = 0;
    let lastSpot = "";
    const place = (choose: boolean) => {
      const panel = beside.current;
      const size = map.getSize();
      if (panel === null || size === undefined) return;
      const [width = 0, height = 0] = size;
      // Avoid layout reads on every frame during a pan or zoom; refresh covered room and panel size at rest.
      const currentRoom = choose || room === undefined ? (room = coveredRoom(map)) : room;
      const [top = 0, right = 0, bottom = 0, left = 0] = currentRoom;
      const [minX = 0, maxY = 0] = map.getPixelFromCoordinate([extent[0], extent[1]]) ?? [];
      const [maxX = 0, minY = 0] = map.getPixelFromCoordinate([extent[2], extent[3]]) ?? [];
      if (choose || (wide === 0 && tall === 0)) {
        wide = panel.offsetWidth;
        tall = panel.offsetHeight;
      }
      const clamp = (value: number, low: number, high: number) =>
        Math.max(low, Math.min(value, high));
      const middleX = (minX + maxX - wide) / 2;
      const middleY = (minY + maxY - tall) / 2;
      const spots = [
        [maxX + PLAN_PANEL_GAP, middleY],
        [minX - PLAN_PANEL_GAP - wide, middleY],
        [middleX, maxY + PLAN_PANEL_GAP],
        [middleX, minY - PLAN_PANEL_GAP - tall],
      ].map(([x = 0, y = 0]) => [
        clamp(x, left + PLAN_PANEL_GAP, width - right - wide - PLAN_PANEL_GAP),
        clamp(y, top + PLAN_PANEL_GAP, height - bottom - tall - PLAN_PANEL_GAP),
      ]);
      if (choose) {
        const cost = ([x = 0, y = 0]: ReadonlyArray<number>) => {
          const overPlan = x < maxX && x + wide > minX && y < maxY && y + tall > minY;
          const [west = 0, south = 0] = map.getCoordinateFromPixel([x, y + tall]) ?? [];
          const [east = 0, north = 0] = map.getCoordinateFromPixel([x + wide, y]) ?? [];
          // A spot clamped onto the plan is the last resort: the first side then wins.
          return overPlan ? Infinity : pinsInExtent(map, [west, south, east, north]).length;
        };
        const costs = spots.map(cost);
        side = costs.indexOf(Math.min(...costs));
      }
      const [x = 0, y = 0] = spots[side] ?? [];
      const next = `${x}|${y}`;
      if (next === lastSpot) return;
      lastSpot = next;
      panel.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    };
    place(true);
    // At rest the side is chosen again only when the pins changed, not on a hover's redraw.
    let pinsSeen = pinRevision(map.getAllLayers());
    const keys = [
      map.on("postrender", () => {
        const view = map.getView();
        const resting = !view.getInteracting() && !view.getAnimating();
        const pinsNow = resting ? pinRevision(map.getAllLayers()) : pinsSeen;
        place(resting && pinsNow !== pinsSeen);
        pinsSeen = pinsNow;
      }),
      map.on("moveend", () => {
        pinsSeen = pinRevision(map.getAllLayers());
        place(true);
      }),
    ];
    // After a zoom the panel can land under the pointer; the next wheel or pinch still zooms.
    const stopPassing = beside.current === null ? undefined : passWheelToMap(beside.current, map);
    return () => {
      unByKey(keys);
      stopPassing?.();
    };
  }, [map, focus, name, choices.length, props.panels]);

  // One level needs no picker; the plan's name then says which place the map shows inside.
  if (focus === undefined || (name === undefined && choices.length < 2)) return null;
  const pickLevel = (floor: FloorId) =>
    setSearch({ floor }, { replace: true, state: { floorBy: undefined, hiddenFloor: undefined } });
  return (
    <div
      ref={beside}
      data-plan-panel=""
      data-label-cover=""
      className={`${PANEL_GLASS} absolute top-0 left-0 z-10 flex max-w-60 flex-col will-change-transform`}
    >
      {name === undefined ? null : (
        <p className="px-2.5 py-1 text-center text-w3-bright w3-type-header">
          {t("interior.planNear", { place: name })}
        </p>
      )}
      {choices.length < 2 ? null : (
        <LevelPicker choices={choices} level={level} onLevel={pickLevel} />
      )}
    </div>
  );
}

// docs/ui.md, 6.17, Level picker: the room between the plan, the panel and the map's open edges.
const PLAN_PANEL_GAP = 12;

interface LevelChoice {
  readonly id: FloorId;
  readonly at: IndoorAt;
}

function levelChoices(index: InteriorIndex, plan: Plan): ReadonlyArray<LevelChoice> {
  return levelFloors(plan).flatMap((id) => {
    const at = indoorAt(index, id);
    return at === undefined ? [] : [{ id, at }];
  });
}

// One button per level, highest first as floors stack, the level drawn pressed: the floor buttons
// of a street map's indoor view (docs/ui.md, 6.17).
function LevelPicker(props: {
  readonly choices: ReadonlyArray<LevelChoice>;
  readonly level: number;
  readonly onLevel: (floor: FloorId) => void;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const { choices } = props;
  const chosen = choices[props.level]?.id;
  return (
    <ToggleGroup<FloorId>
      orientation="vertical"
      aria-label={t("interior.levels")}
      className="flex flex-col items-center"
      value={chosen === undefined ? [] : [chosen]}
      deselectable={false}
      onValueChange={([id]) => {
        if (id !== undefined) props.onLevel(id);
      }}
    >
      {choices.toReversed().map(({ id, at }) => {
        const words = levelWords(t, at, i18n.resolvedLanguage);
        return (
          <Toggle key={id} value={id} aria-label={words} title={words} className={LEVEL_BUTTON}>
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

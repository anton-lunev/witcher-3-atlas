import { useAtomValue } from "@effect/atom-react";
import { Toggle, ToggleGroup } from "@ui-sdk/react/toggle";
import { cn } from "cn";
import { useEffect, useEffectEvent, useState, useSyncExternalStore, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { buttonVariants } from "../components/ui/button.tsx";
import type { FloorId, InteriorIndex } from "../data/schema.ts";
import { useMap } from "../map/MapContext.ts";
import { fitTo } from "../map/motion.ts";
import { CLUSTER_FIT_PADDING } from "../map/selection.ts";
import { interiorsOnMapAtom } from "../state/preferences.ts";
import { useRegionSearch } from "../state/url.ts";
import { TEXT_BUTTON } from "../ui/classes.ts";
import { createIndoorOverlay, drawnAt } from "./overlay.ts";
import { findPlan, levelOfFloor, planAt, planExtent, plansOf, type Plan } from "./plans.ts";

// Indoor maps the way a street map shows them: zoomed in, each plan is drawn in place, one level at
// a time, and the plan under the view's centre gets a level picker beside the map.
export function IndoorMaps(props: {
  readonly index: InteriorIndex;
  readonly baseUrl: string;
}): ReactNode {
  const map = useMap();
  const on = useAtomValue(interiorsOnMapAtom);
  const { search, setSearch } = useRegionSearch();
  const { index, baseUrl } = props;
  const [made, setMade] = useState(() => ({ index, overlay: createIndoorOverlay(index, baseUrl) }));
  if (made.index !== index) setMade({ index, overlay: createIndoorOverlay(index, baseUrl) });
  const { overlay } = made;
  const plans = plansOf(index);

  // The centre's plan is a pure function of the view; re-read it whenever the view settles.
  const focus = useSyncExternalStore(
    (changed) => {
      map.on("moveend", changed);
      return () => map.un("moveend", changed);
    },
    () => {
      const view = map.getView();
      const [x, y] = view.getCenter() ?? [];
      const resolution = view.getResolution();
      if (!on || x === undefined || y === undefined || resolution === undefined) return undefined;
      return planAt(plans, { x, y }, (plan) => drawnAt(plan, resolution));
    },
  );
  const asked = search.floor === undefined ? undefined : findPlan(index, search.floor);
  const level =
    focus !== undefined && asked === focus && search.floor !== undefined
      ? levelOfFloor(focus, search.floor)
      : 0;
  useEffect(() => {
    if (!on) return;
    map.addLayer(overlay.layer);
    return () => {
      map.removeLayer(overlay.layer);
    };
  }, [map, overlay, on]);
  useEffect(() => {
    overlay.show(shownFloors(plans, focus, level));
  }, [overlay, plans, focus, level]);

  // A floor asked for elsewhere (a link, the card's button) brings its plan into view.
  const bringIntoView = useEffectEvent((plan: Plan | undefined) => {
    const extent = plan === undefined ? undefined : planExtent(plan);
    if (!on || plan === undefined || plan === focus || extent === undefined) return;
    fitTo(map.getView(), [...extent], CLUSTER_FIT_PADDING);
  });
  useEffect(() => {
    bringIntoView(asked);
  }, [asked]);

  if (!on || focus === undefined || focus.levels.length < 2) return null;
  return (
    <LevelPicker
      plan={focus}
      level={level}
      onLevel={(floor) => setSearch({ floor }, { replace: true })}
    />
  );
}

// One level of each plan: the chosen one of the plan in focus, the lowest of the others.
function shownFloors(
  plans: ReadonlyArray<Plan>,
  focus: Plan | undefined,
  level: number,
): ReadonlySet<FloorId> {
  return new Set(
    plans.flatMap((plan) => (plan.levels[plan === focus ? level : 0] ?? []).map(({ id }) => id)),
  );
}

function LevelPicker(props: {
  readonly plan: Plan;
  readonly level: number;
  readonly onLevel: (floor: FloorId) => void;
}): ReactNode {
  const { t } = useTranslation();
  const choices = props.plan.levels.flatMap((members, number) =>
    members.slice(0, 1).map(({ id }) => ({ id, number: number + 1 })),
  );
  const chosen = choices[props.level]?.id;
  return (
    <ToggleGroup<FloorId>
      orientation="vertical"
      aria-label={t("interior.levels")}
      className="absolute top-1/2 left-2.5 z-10 flex -translate-y-1/2 flex-col gap-1 lg:left-104"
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
          {t("interior.levelShort", { number })}
        </Toggle>
      ))}
    </ToggleGroup>
  );
}

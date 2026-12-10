import { useAtomValue } from "@effect/atom-react";
import { ToolbarButton } from "@ui-sdk/react/toolbar";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { createContext, use, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { Feature, FeatureId, QuestId, QuestType } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { isVisible } from "../map/filters.ts";
import { nearestPinOrder, type Stop } from "../map/pin-order.ts";
import {
  FeatureProgressAliases,
  progressKeyOf,
  type ProgressAliases,
} from "../state/feature-progress.ts";
import { filtersAtom, type Filters } from "../state/preferences.ts";
import { found, type Progress } from "../state/progress-model.ts";
import { progressAtom } from "../state/progress-storage.ts";
import { FILTER_CONTROL } from "./FilterRow.tsx";

type PinGroups = ReadonlyMap<string, ReadonlyArray<Feature>>;
type Scope = "regional" | "merchant";
// A quest's stop on its type's cycler: where the map draws its start.
export interface StartStop {
  readonly id: QuestId;
  readonly type: QuestType;
  readonly position: { readonly x: number; readonly y: number };
}
interface Cycles {
  readonly groups: Readonly<Record<Scope, PinGroups>>;
  readonly selected: FeatureId | undefined;
  readonly start: QuestId | undefined;
  readonly starts: ReadonlyArray<StartStop>;
  readonly centre: () => ReadonlyArray<number>;
  readonly jump: (feature: Feature, announcement: string) => void;
  readonly jumpStart: (stop: StartStop, announcement: string) => void;
}
const CycleContext = createContext<Cycles | undefined>(undefined);
const EMPTY: ReadonlyArray<Feature> = [];
const ARROW = `${FILTER_CONTROL} w3-sel-map relative grid min-w-8 place-items-center text-w3-text disabled:cursor-default disabled:text-w3-disabled lg:min-w-6 pointer-coarse:min-w-11`;

function pinGroups(
  features: ReadonlyArray<Feature>,
  filters: Filters,
  progress: Progress,
  aliases: ProgressAliases,
): PinGroups {
  const groups = new Map<string, Array<Feature>>();
  for (const feature of features) {
    if (!isVisible(feature, filters)) continue;
    if (filters.hideFound === true && found(progress, progressKeyOf(aliases, feature.id))) continue;
    const list = groups.get(feature.pinType);
    if (list === undefined) groups.set(feature.pinType, [feature]);
    else list.push(feature);
  }
  return groups;
}

export function PinCycles(props: {
  readonly regional: ReadonlyArray<Feature>;
  readonly merchant: ReadonlyArray<Feature>;
  readonly selected: FeatureId | undefined;
  // The chosen start, else the quest the journal shows.
  readonly start: QuestId | undefined;
  readonly starts: ReadonlyArray<StartStop>;
  readonly centre: () => ReadonlyArray<number>;
  readonly jump: (feature: Feature) => void;
  readonly jumpStart: (stop: StartStop) => void;
  readonly children: ReactNode;
}): ReactNode {
  const filters = useAtomValue(filtersAtom);
  const progress = useAtomValue(progressAtom);
  const aliases = use(FeatureProgressAliases);
  const [announcement, setAnnouncement] = useState("");
  const regional = pinGroups(props.regional, filters, progress, aliases);
  const merchant = pinGroups(props.merchant, filters, progress, aliases);
  return (
    <CycleContext
      value={{
        groups: { regional, merchant },
        selected: props.selected,
        start: props.start,
        starts: props.starts,
        centre: props.centre,
        jump: (feature, text) => {
          setAnnouncement(text);
          props.jump(feature);
        },
        jumpStart: (stop, text) => {
          setAnnouncement(text);
          props.jumpStart(stop);
        },
      }}
    >
      {props.children}
      <span role="status" className="sr-only">
        {announcement}
      </span>
    </CycleContext>
  );
}

// Previous and next through the stops, nearest first from the camera (docs/ui.md section 6.20).
function Cycler<T extends Stop>(props: {
  readonly stops: ReadonlyArray<T>;
  readonly selected: string | undefined;
  readonly centre: () => ReadonlyArray<number>;
  readonly jump: (stop: T, index: number) => void;
  readonly previous: string;
  readonly next: string;
  readonly status: (index: number) => string;
  readonly count: (index: number) => string;
  readonly disabled: boolean;
}): ReactNode {
  const [tour, setTour] = useState<{
    readonly stops: ReadonlyArray<T>;
    readonly order: ReadonlyArray<T>;
  }>();
  const { stops } = props;
  const order =
    tour !== undefined &&
    (tour.stops === stops ||
      (tour.stops.length === stops.length &&
        tour.stops.every((stop, index) => stops[index]?.id === stop.id)))
      ? tour.order
      : undefined;
  // A selected stop is the current one before any press: a new tour starts from it.
  const chosen = stops.find(({ id }) => id === props.selected);
  const current =
    order === undefined
      ? chosen === undefined
        ? -1
        : 0
      : order.findIndex(({ id }) => id === props.selected);
  const step = (direction: -1 | 1) => {
    const from = chosen === undefined ? props.centre() : [chosen.position.x, chosen.position.y];
    const nextOrder = order ?? nearestPinOrder(stops, from);
    const at = nextOrder.findIndex(({ id }) => id === props.selected);
    const index =
      at === -1
        ? order === undefined || direction === 1
          ? 0
          : stops.length - 1
        : (at + direction + stops.length) % stops.length;
    const stop = nextOrder[index];
    if (stop !== undefined) {
      if (order === undefined) setTour({ stops, order: nextOrder });
      props.jump(stop, index);
    }
  };
  return (
    <div className="flex min-h-8.75 shrink-0 items-stretch gap-0.25 lg:min-h-7.5 pointer-coarse:min-h-11">
      <ToolbarButton
        className={ARROW}
        disabled={props.disabled}
        focusableWhenDisabled={false}
        aria-label={props.previous}
        onClick={() => step(-1)}
      >
        <ChevronLeft aria-hidden="true" className="size-4 rtl:rotate-180" />
      </ToolbarButton>
      <output
        aria-live="off"
        aria-label={props.status(current)}
        // Plain and unframed, so a stop's place never reads as the found count's badge.
        className={`grid min-w-8 place-items-center text-sm text-w3-sub italic tabular-nums ${current < 0 ? "sr-only" : ""}`}
      >
        {props.count(current)}
      </output>
      <ToolbarButton
        className={ARROW}
        disabled={props.disabled}
        focusableWhenDisabled={false}
        aria-label={props.next}
        onClick={() => step(1)}
      >
        <ChevronRight aria-hidden="true" className="size-4 rtl:rotate-180" />
      </ToolbarButton>
    </div>
  );
}

export function PinCycler(props: {
  readonly pinType: string;
  readonly name: string;
  readonly scope?: Scope;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const context = use(CycleContext);
  if (context === undefined) return null;
  const scope = props.scope ?? "regional";
  const pins = context.groups[scope].get(props.pinType) ?? EMPTY;
  const label = { name: props.name, id: props.pinType };
  const countAt = (index: number) => ({
    current: formatNumber(index + 1, i18n.language),
    total: formatNumber(pins.length, i18n.language),
  });
  return (
    <Cycler
      stops={pins}
      selected={context.selected}
      centre={context.centre}
      jump={(pin, index) => context.jump(pin, t("cycler.status", { ...label, ...countAt(index) }))}
      previous={
        scope === "merchant" ? t("cycler.previousMerchant", label) : t("cycler.previous", label)
      }
      next={scope === "merchant" ? t("cycler.nextMerchant", label) : t("cycler.next", label)}
      status={(index) => t("cycler.status", { ...label, ...countAt(index) })}
      count={(index) => t("cycler.count", countAt(index))}
      disabled={pins.length === 0}
    />
  );
}

// A quest type's drawn starts: each stop opens the quest's start card, as a click on its "!" does.
// With no stop but the current one, as while the journal shows a quest, the buttons disable.
export function StartCycler(props: { readonly name: string; readonly type: QuestType }): ReactNode {
  const { t, i18n } = useTranslation();
  const context = use(CycleContext);
  if (context === undefined) return null;
  const stops = context.starts.filter(({ type }) => type === props.type);
  const countAt = (index: number) => ({
    current: formatNumber(index + 1, i18n.language),
    total: formatNumber(stops.length, i18n.language),
  });
  const label = { name: props.name };
  return (
    <Cycler
      stops={stops}
      selected={context.start}
      centre={context.centre}
      jump={(stop, index) =>
        context.jumpStart(stop, t("cycler.startStatus", { ...label, ...countAt(index) }))
      }
      previous={t("cycler.previousStart", label)}
      next={t("cycler.nextStart", label)}
      status={(index) => t("cycler.startStatus", { ...label, ...countAt(index) })}
      count={(index) => t("cycler.count", countAt(index))}
      disabled={stops.every(({ id }) => id === context.start)}
    />
  );
}

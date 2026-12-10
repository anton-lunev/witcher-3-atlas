import { useAtomValue } from "@effect/atom-react";
import { Button } from "@ui-sdk/react/button";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { createContext, use, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { Feature, FeatureId } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { isVisible } from "../map/filters.ts";
import { nearestPinOrder } from "../map/pin-order.ts";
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
interface Cycles {
  readonly groups: Readonly<Record<Scope, PinGroups>>;
  readonly selected: FeatureId | undefined;
  readonly centre: () => ReadonlyArray<number>;
  readonly jump: (feature: Feature, announcement: string) => void;
}
const CycleContext = createContext<Cycles | undefined>(undefined);
const EMPTY: ReadonlyArray<Feature> = [];
const ARROW = `${FILTER_CONTROL} w3-sel-map relative grid min-w-8 place-items-center text-w3-text disabled:cursor-default disabled:text-w3-disabled lg:min-w-6`;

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
  readonly centre: () => ReadonlyArray<number>;
  readonly jump: (feature: Feature) => void;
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
        centre: props.centre,
        jump: (feature, text) => {
          setAnnouncement(text);
          props.jump(feature);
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

export function PinCycler(props: {
  readonly pinType: string;
  readonly name: string;
  readonly scope?: Scope;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const context = use(CycleContext);
  const [tour, setTour] = useState<{
    readonly pins: ReadonlyArray<Feature>;
    readonly order: ReadonlyArray<Feature>;
  }>();
  if (context === undefined) return null;
  const scope = props.scope ?? "regional";
  const pins = context.groups[scope].get(props.pinType) ?? EMPTY;
  const order =
    tour !== undefined &&
    (tour.pins === pins ||
      (tour.pins.length === pins.length && tour.pins.every((pin, index) => pins[index] === pin)))
      ? tour.order
      : undefined;
  const current = order?.findIndex(({ id }) => id === context.selected) ?? -1;
  const label = { name: props.name, id: props.pinType };
  const countAt = (index: number) => ({
    current: formatNumber(index + 1, i18n.language),
    total: formatNumber(pins.length, i18n.language),
  });
  const step = (direction: -1 | 1) => {
    const nextOrder = order ?? nearestPinOrder(pins, context.centre());
    const index =
      order === undefined
        ? 0
        : current === -1
          ? direction === 1
            ? 0
            : pins.length - 1
          : (current + direction + pins.length) % pins.length;
    const pin = nextOrder[index];
    if (pin !== undefined) {
      if (order === undefined) setTour({ pins, order: nextOrder });
      context.jump(pin, t("cycler.status", { ...label, ...countAt(index) }));
    }
  };
  const count = countAt(current);
  return (
    <div className="flex min-h-8.75 shrink-0 items-stretch gap-0.25 lg:min-h-7.5">
      <Button
        className={ARROW}
        disabled={pins.length === 0}
        aria-label={
          scope === "merchant" ? t("cycler.previousMerchant", label) : t("cycler.previous", label)
        }
        onClick={() => step(-1)}
      >
        <ChevronLeft aria-hidden="true" className="size-4 rtl:rotate-180" />
      </Button>
      <output
        aria-live="off"
        aria-label={t("cycler.status", { ...label, ...count })}
        className={`grid min-w-8 place-items-center text-sm text-w3-sub tabular-nums ${current < 0 ? "sr-only" : ""}`}
      >
        {t("cycler.count", count)}
      </output>
      <Button
        className={ARROW}
        disabled={pins.length === 0}
        aria-label={
          scope === "merchant" ? t("cycler.nextMerchant", label) : t("cycler.next", label)
        }
        onClick={() => step(1)}
      >
        <ChevronRight aria-hidden="true" className="size-4 rtl:rotate-180" />
      </Button>
    </div>
  );
}

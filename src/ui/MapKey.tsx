import { PopoverTrigger } from "@ui-sdk/react/popover";
import { MapPinIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { buttonVariants } from "../components/ui/button.tsx";
import { formatNumber } from "../i18n/numbers.ts";
import type { PinArtSet } from "../map/pin-art.ts";
import { LEVEL_ARROW_HEIGHT, LEVEL_ARROW_WIDTH, levelArrowPoints } from "../map/pin-symbols.ts";
import { LegendIcon } from "./FilterRow.tsx";
import { ToolPopover } from "./ToolPopover.tsx";
import { TypeMark } from "./TypeMark.tsx";

// The level badge of an indoor pin at the canvas's own sizes (docs/ui.md section 12).
export function LevelBadgeSample(props: {
  readonly direction: "down" | "up";
  readonly number: string;
}): ReactNode {
  const points = levelArrowPoints(props.direction === "down")
    .map(([x, y]) => `${x},${y}`)
    .join(" ");
  return (
    <TypeMark size="level">
      <svg
        aria-hidden="true"
        width={LEVEL_ARROW_WIDTH}
        height={LEVEL_ARROW_HEIGHT}
        viewBox={`0 0 ${LEVEL_ARROW_WIDTH} ${LEVEL_ARROW_HEIGHT}`}
        className="shrink-0 fill-w3-accent"
      >
        <polygon points={points} />
      </svg>
      {props.number}
    </TypeMark>
  );
}

// What the atlas's own marks mean, the ones no legend row names: a corner button (docs/ui.md §6.19).
export function MapKey(props: {
  readonly art: PinArtSet | undefined;
  readonly spill?: boolean;
  readonly overview?: boolean;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const pin = (id: string) => {
    const symbol = props.art?.symbols.get(id);
    return symbol === undefined ? null : <LegendIcon symbol={symbol} />;
  };
  const rows: ReadonlyArray<readonly [string, ReactNode, string]> = [
    ["start", pin("QuestAvailable"), t("mapKey.startBase")],
    ["startHoS", pin("QuestAvailableHoS"), t("mapKey.startHoS")],
    ["startBaW", pin("QuestAvailableBaW"), t("mapKey.startBaW")],
    [
      "objective",
      <span
        key="objective"
        className="size-3 rounded-full border-2 border-w3-pin-outline bg-w3-quest"
      />,
      t("mapKey.objective"),
    ],
    [
      "area",
      <span key="area" className="size-7 rounded-full border-2 border-w3-quest bg-w3-quest/30" />,
      t("mapKey.area"),
    ],
    [
      "below",
      <LevelBadgeSample key="below" direction="down" number={formatNumber(1, i18n.language)} />,
      t("mapKey.below"),
    ],
    [
      "above",
      <LevelBadgeSample key="above" direction="up" number={formatNumber(2, i18n.language)} />,
      t("mapKey.above"),
    ],
    [
      "group",
      <span
        key="group"
        className="grid size-6 place-items-center rounded-full border border-w3-frame bg-w3-row text-w3-title tabular-nums"
      >
        {formatNumber(3, i18n.language)}
      </span>,
      t("mapKey.group"),
    ],
  ];
  return (
    <ToolPopover
      title={t("mapKey.heading")}
      placement={props.spill === true ? "above" : props.overview ? "besideEnd" : "beside"}
      readOnly
      trigger={
        <PopoverTrigger
          {...(props.spill === true ? { "data-corner-spill": "" } : {})}
          aria-label={t("mapKey.heading")}
          title={t("mapKey.heading")}
          className={buttonVariants({
            variant: "corner",
            iconStyle: "accentOnOpen",
            className: props.spill === true ? "w3-frame pointer-events-auto" : "",
          })}
        >
          <MapPinIcon aria-hidden="true" className="size-4" />
        </PopoverTrigger>
      }
    >
      <dl className="grid grid-cols-[--spacing(9)_minmax(0,1fr)] items-center gap-x-2 gap-y-1 text-w3-body w3-type-counter">
        {rows.map(([id, mark, text]) => (
          <div key={id} className="contents">
            <dt className="relative grid h-8.75 place-items-center lg:h-7.5">{mark}</dt>
            <dd className="pt-px">{text}</dd>
          </div>
        ))}
      </dl>
    </ToolPopover>
  );
}

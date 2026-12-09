import { Toggle } from "@ui-sdk/react/toggle";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { PinArt } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { artFile, GameSymbol, usePixelRatio } from "./gameUi.tsx";

export const toggled = <A extends string>(hidden: ReadonlyArray<A>, id: A): ReadonlyArray<A> =>
  hidden.includes(id) ? hidden.filter((other) => other !== id) : [...hidden, id];

// A group's rows in the list's order, its first row at the bottom.
export const FILTER_GROUP = "flex shrink-0 flex-col-reverse";

// docs/ui.md section 6.5, rounded to whole px.
const BAND = [
  "w3-sel-map absolute top-0.25 left-0 flex h-8.5 items-center bg-w3-row pr-2.5 pl-31.5",
  "[--w3-sel-h:--spacing(9)] [--w3-sel-inset:--spacing(-0.25)_auto_auto_0] [--w3-sel-w:100%] after:z-1",
  "in-focus-visible:after:visible",
].join(" ");

export function FilterHeader(props: { readonly id: string; readonly name: string }): ReactNode {
  return (
    <p id={props.id} className="relative h-8.75 w-w3-legend shrink-0">
      <span className={BAND}>
        <span className="whitespace-nowrap text-w3-text w3-type-row">{props.name}</span>
      </span>
    </p>
  );
}

// docs/ui.md section 6.5. The arrows do nothing in the atlas.
export function FilterRow(props: {
  readonly name: string;
  readonly ariaLabel?: string;
  readonly number?: number;
  readonly shown: boolean;
  readonly icon?: ReactNode;
  readonly onToggle: () => void;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const number = props.number === undefined ? undefined : formatNumber(props.number, i18n.language);
  return (
    <Toggle
      pressed={props.shown}
      aria-label={
        props.ariaLabel ??
        (number === undefined ? props.name : t("filters.option", { name: props.name, number }))
      }
      onPressedChange={props.onToggle}
      className="group/filter relative block h-8.75 w-w3-legend shrink-0 text-start"
    >
      <span data-part="band" className={BAND}>
        <span
          data-part="label"
          className="w3-type-row whitespace-nowrap text-w3-filter-off group-data-[pressed]/filter:text-w3-text"
        >
          {props.name}
        </span>
      </span>
      {props.icon}
      <GameSymbol
        name="legendDisabled"
        className="absolute top-2.5 left-2.75 group-data-[pressed]/filter:hidden"
      />
      <GameSymbol name="legendArrowLeft" className="absolute top-1.5 left-7.5" />
      <GameSymbol name="legendArrowRight" className="absolute top-1.5 left-26.75" />
      <span className="absolute top-0.25 left-12 flex h-8.5 w-16.25 items-center justify-center text-w3-text tabular-nums w3-type-counter">
        {number}
      </span>
    </Toggle>
  );
}

// docs/ui.md section 6.14: the quest-type bars have no place of their own in the game's row.
export const LEGEND_ICON_BOX = "absolute top-1 left-1.25 grid size-7.5 place-items-center";

// docs/ui.md section 6.5: the row's symbol origin.
const LEGEND_ORIGIN = [19.85, 18.35] as const;

// Placed at whole CSS px so the picture is not resampled (docs/ui.md section 7.1).
export function LegendIcon(props: { readonly symbol: PinArt }): ReactNode {
  const ratio = usePixelRatio();
  const { legend } = props.symbol;
  const [originX, originY] = LEGEND_ORIGIN;
  return (
    <img
      alt=""
      aria-hidden="true"
      src={`${import.meta.env.BASE_URL}${artFile(legend.files, ratio)}`}
      width={legend.width}
      height={legend.height}
      className="pointer-events-none absolute block max-w-none"
      style={{
        left: Math.round(originX - legend.anchor[0]),
        top: Math.round(originY - legend.anchor[1]),
      }}
    />
  );
}

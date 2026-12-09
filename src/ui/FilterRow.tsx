import { Toggle } from "@ui-sdk/react/toggle";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { PinArt } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { artFile, usePixelRatio } from "./gameUi.tsx";

export const toggled = <A extends string>(hidden: ReadonlyArray<A>, id: A): ReadonlyArray<A> =>
  hidden.includes(id) ? hidden.filter((other) => other !== id) : [...hidden, id];

export const FILTER_GRID = "grid grid-cols-1 gap-1 lg:grid-cols-2";

export const FILTER_CONTROL =
  "cursor-pointer bg-w3-row transition-colors ease-out hover:bg-w3-row-hover hover:text-w3-bright focus-visible:after:visible";

export function FilterHeader(props: { readonly id: string; readonly name: string }): ReactNode {
  return (
    <p
      id={props.id}
      className="mb-1 border-b border-w3-frame px-2 pb-1 text-w3-muted w3-type-counter"
    >
      {props.name}
    </p>
  );
}

export function FilterRow(props: {
  readonly name: string;
  readonly ariaLabel?: string;
  readonly number?: number;
  readonly hideCount?: boolean;
  readonly shown: boolean;
  readonly icon?: ReactNode;
  readonly onToggle: (shown: boolean) => void;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const count = props.hideCount === true ? undefined : props.number;
  const number = count === undefined ? undefined : formatNumber(count, i18n.language);
  return (
    <Toggle
      pressed={props.shown}
      aria-label={
        props.ariaLabel ??
        (number === undefined ? props.name : t("filters.option", { name: props.name, number }))
      }
      aria-description={
        props.ariaLabel === undefined || count === undefined || number === undefined
          ? undefined
          : t("filters.pinCount", { count, number })
      }
      onPressedChange={props.onToggle}
      className={`${FILTER_CONTROL} group/filter w3-sel-map relative flex min-h-8.75 min-w-0 w-full items-center gap-1 pe-1.5 text-start text-w3-text`}
    >
      {props.icon === undefined ? null : (
        <span
          aria-hidden="true"
          className="relative grid h-8.75 w-9 shrink-0 place-items-center opacity-50 group-aria-pressed/filter:opacity-100"
        >
          {props.icon}
        </span>
      )}
      <span
        data-part="label"
        className={`min-w-0 grow wrap-anywhere py-1 text-w3-sub w3-type-counter group-aria-pressed/filter:text-inherit ${props.icon === undefined ? "ps-2" : ""}`}
      >
        {props.name}
      </span>
      {number === undefined ? null : (
        <span
          aria-hidden="true"
          className="min-w-5 shrink-0 rounded-sm border border-w3-frame bg-w3-panel px-1 text-center text-base leading-5 text-w3-sub tabular-nums group-aria-pressed/filter:text-w3-body"
        >
          {number}
        </span>
      )}
    </Toggle>
  );
}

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

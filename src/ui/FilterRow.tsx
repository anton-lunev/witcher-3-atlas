import { Toggle } from "@ui-sdk/react/toggle";
import { CheckIcon, EyeOffIcon } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { PinArt } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { LEGEND_SCALE, TWIPS_PER_PIXEL } from "../map/pin-symbols.ts";
import { artFile, usePixelRatio } from "./gameUi.tsx";

export const toggled = <A extends string>(hidden: ReadonlyArray<A>, id: A): ReadonlyArray<A> =>
  hidden.includes(id) ? hidden.filter((other) => other !== id) : [...hidden, id];

// A word wider than one column gives its row both columns (docs/ui.md §6.5).
const FILTER_GRID =
  "grid grid-cols-1 gap-1 lg:flex lg:flex-wrap lg:gap-0.5 lg:[--column:calc(50%_-_--spacing(0.25))] lg:*:min-w-min lg:*:grow lg:*:basis-(--column) lg:[&::after]:basis-(--column) lg:[&:has(>:last-child:nth-child(odd))]:after:bg-w3-list-band";

export function FilterGrid(props: { readonly children: ReactNode }): ReactNode {
  return <div className={FILTER_GRID}>{props.children}</div>;
}

// A whole-pixel band with its text trimmed to the caps and centred in it (docs/ui.md §6.5).
export const FILTER_HEADING =
  "flex h-6 items-center border-b border-w3-frame px-2 text-w3-muted w3-type-counter lg:text-lg/5";
export const CAP_TRIM = "[text-box:trim-both_cap_alphabetic]";

// 44 px tall on a touch screen, the touch target of docs/ui.md section 10.
export const FILTER_CONTROL =
  "cursor-pointer bg-w3-list-band transition-colors ease-out not-data-disabled:hover:bg-w3-row-hover not-data-disabled:hover:text-w3-bright focus-visible:after:visible pointer-coarse:min-h-11";

// A heading inside a group, such as Container kinds under Containers.
export function FilterHeader(props: { readonly name: string }): ReactNode {
  return (
    <h4 className={`${FILTER_HEADING} my-1`}>
      <span className={CAP_TRIM}>{props.name}</span>
    </h4>
  );
}

// The row's on/off mark and a group header's eye share one end column, so every count of a
// grid, and the group's own, ends on one line (docs/ui.md §6.5).
export const STATE_COLUMN = "grid w-6 shrink-0 place-items-center pointer-coarse:w-11";

export function FilterCount(props: { readonly text: string }): ReactNode {
  return (
    <span
      aria-hidden="true"
      data-part="count"
      className={`${CAP_TRIM} shrink-0 text-base whitespace-nowrap text-w3-body tabular-nums`}
    >
      {props.text}
    </span>
  );
}

export function FilterRow(props: {
  readonly name: string;
  readonly ariaLabel?: string;
  readonly note?: string | undefined;
  readonly number?: number;
  readonly found?: number | null | undefined;
  readonly hideCount?: boolean;
  readonly shown: boolean;
  readonly icon?: ReactNode;
  readonly onToggle: (shown: boolean) => void;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const count = props.hideCount === true ? undefined : props.number;
  const number = count === undefined ? undefined : formatNumber(count, i18n.language);
  // Every row that tracks progress reads found / total, none marked too (docs/ui.md §6.5).
  const found = props.found == null ? undefined : formatNumber(props.found, i18n.language);
  return (
    <Toggle
      pressed={props.shown}
      aria-label={
        props.ariaLabel ??
        (number === undefined || props.found !== undefined
          ? props.name
          : t("filters.option", { name: props.name, number }))
      }
      aria-description={
        count === undefined || number === undefined
          ? undefined
          : props.found === null
            ? t("save.unknownProgress")
            : found !== undefined
              ? t("progress.foundDescription", { found, total: number })
              : props.ariaLabel === undefined
                ? undefined
                : t("filters.pinCount", { count, number })
      }
      onPressedChange={props.onToggle}
      className={`${FILTER_CONTROL} group/filter w3-sel-map relative flex w-full min-h-8.75 min-w-0 max-w-full items-center gap-1 ps-2 text-start text-w3-text lg:min-h-7.5 lg:gap-0.5`}
    >
      {props.icon === undefined ? null : (
        <span
          aria-hidden="true"
          className="relative grid h-8.75 w-7 shrink-0 place-items-center lg:h-7.5"
        >
          {props.icon}
        </span>
      )}
      <span
        data-part="label"
        className="min-w-0 grow pt-1.5 pb-1 leading-4.5 wrap-normal hyphens-auto whitespace-normal text-w3-sub w3-type-counter lg:tracking-tight group-aria-pressed/filter:text-inherit"
      >
        {props.name}
        {props.note && <span className="block text-w3-quest">{props.note}</span>}
      </span>
      {number === undefined ? null : (
        <FilterCount
          text={
            props.found === null
              ? t("save.unknownProgress")
              : found === undefined
                ? number
                : t("progress.foundCount", { found, total: number })
          }
        />
      )}
      <span aria-hidden="true" data-part="state" className={STATE_COLUMN}>
        {props.shown ? (
          <CheckIcon className="size-4 text-w3-hint" />
        ) : (
          <EyeOffIcon className="size-4 text-w3-sub" />
        )}
      </span>
    </Toggle>
  );
}

// The symbol's bounds fit 26 px, so its outline stays inside the 28 px icon box (docs/ui.md §6.5).
const LEGEND_ICON_SIZE = 26;

export function LegendIcon(props: { readonly symbol: PinArt }): ReactNode {
  const ratio = usePixelRatio();
  const {
    legend,
    viewBox: [x, y, width, height],
  } = props.symbol;
  const [anchorX, anchorY] = legend.anchor;
  const perTwip = LEGEND_SCALE / TWIPS_PER_PIXEL;
  const scale = Math.min(1, LEGEND_ICON_SIZE / (Math.max(width, height) * perTwip));
  const centerX = anchorX + (x + width / 2) * perTwip;
  const centerY = anchorY + (y + height / 2) * perTwip;
  const style = {
    height: legend.height,
    "--legend-fit": `translate(${-centerX * scale}px, ${-centerY * scale}px) scale(${scale})`,
  } as CSSProperties;
  return (
    <span aria-hidden="true" className="pointer-events-none relative block size-7 shrink-0">
      <img
        alt=""
        src={`${import.meta.env.BASE_URL}${artFile(legend.files, ratio)}`}
        width={legend.width}
        height={legend.height}
        className="absolute top-1/2 left-1/2 block max-w-none origin-top-left transform-(--legend-fit)"
        style={style}
      />
    </span>
  );
}

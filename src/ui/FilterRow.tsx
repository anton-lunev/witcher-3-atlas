import { Toggle } from "@ui-sdk/react/toggle";
import { Toolbar } from "@ui-sdk/react/toolbar";
import { createContext, use, type CSSProperties, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { PinArt } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { LEGEND_SCALE, TWIPS_PER_PIXEL } from "../map/pin-symbols.ts";
import { artFile, usePixelRatio } from "./gameUi.tsx";

export const toggled = <A extends string>(hidden: ReadonlyArray<A>, id: A): ReadonlyArray<A> =>
  hidden.includes(id) ? hidden.filter((other) => other !== id) : [...hidden, id];

// An odd last row gets an empty band beside it, so the grid reads as whole tiles (docs/ui.md §6.5).
export const FILTER_GRID =
  "grid grid-cols-1 gap-1 lg:grid-cols-2 lg:gap-0.5 lg:[&:has(>:last-child:nth-child(odd))]:after:bg-w3-list-band";

// The largest found and total among a grid's rows. With tabular figures "largest found / largest
// total" is the widest badge any row can show, so every badge takes its width (docs/ui.md §6.5).
export interface BadgeFit {
  readonly found: number;
  readonly total: number;
}
const BadgeFitContext = createContext<BadgeFit | undefined>(undefined);

export const badgeFit = (rows: Iterable<{ readonly found: number; readonly total: number }>) => {
  let fit: BadgeFit = { found: 0, total: 0 };
  for (const row of rows)
    fit = { found: Math.max(fit.found, row.found), total: Math.max(fit.total, row.total) };
  return fit;
};

export function FilterGrid(props: {
  readonly fit: BadgeFit;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <BadgeFitContext value={props.fit}>
      <div className={FILTER_GRID}>{props.children}</div>
    </BadgeFitContext>
  );
}

// A whole-pixel band with its text trimmed to the caps and centred in it (docs/ui.md §6.5).
export const FILTER_HEADING =
  "flex h-6 items-center border-b border-w3-frame px-2 text-w3-muted w3-type-counter lg:text-lg/5";
export const CAP_TRIM = "[text-box:trim-both_cap_alphabetic]";

// 44 px tall on a touch screen, the touch target of docs/ui.md section 10.
export const FILTER_CONTROL =
  "cursor-pointer bg-w3-list-band transition-colors ease-out hover:bg-w3-row-hover hover:text-w3-bright focus-visible:after:visible pointer-coarse:min-h-11";

// One Tab stop per legend group, the arrow keys moving inside it (docs/ui.md section 6.5).
export function FilterGroup(
  props: { readonly children: ReactNode } & (
    | { readonly labelledBy: string; readonly label?: never }
    | { readonly label: string; readonly labelledBy?: never }
  ),
): ReactNode {
  return (
    <Toolbar orientation="vertical" aria-labelledby={props.labelledBy} aria-label={props.label}>
      {props.children}
    </Toolbar>
  );
}

export function FilterHeader(props: { readonly id: string; readonly name: string }): ReactNode {
  return (
    <p id={props.id} className={`${FILTER_HEADING} mb-1`}>
      <span className={CAP_TRIM}>{props.name}</span>
    </p>
  );
}

export function FilterRow(props: {
  readonly name: string;
  readonly ariaLabel?: string;
  readonly number?: number;
  readonly found?: number | undefined;
  readonly hideCount?: boolean;
  readonly shown: boolean;
  readonly icon?: ReactNode;
  readonly onToggle: (shown: boolean) => void;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const count = props.hideCount === true ? undefined : props.number;
  const number = count === undefined ? undefined : formatNumber(count, i18n.language);
  // Every row that tracks progress reads found / total, none marked too (docs/ui.md §6.5).
  const found = props.found === undefined ? undefined : formatNumber(props.found, i18n.language);
  const fit = use(BadgeFitContext);
  const badge = (shownFound: string | undefined, total: string) =>
    shownFound === undefined ? total : t("progress.foundCount", { found: shownFound, total });
  return (
    <Toggle
      pressed={props.shown}
      aria-label={
        props.ariaLabel ??
        (number === undefined || found !== undefined
          ? props.name
          : t("filters.option", { name: props.name, number }))
      }
      aria-description={
        count === undefined || number === undefined
          ? undefined
          : found !== undefined
            ? t("progress.foundDescription", { found, total: number })
            : props.ariaLabel === undefined
              ? undefined
              : t("filters.pinCount", { count, number })
      }
      onPressedChange={props.onToggle}
      className={`${FILTER_CONTROL} group/filter w3-sel-map relative flex w-full min-h-8.75 min-w-0 max-w-full items-center gap-1 ps-2 pe-1 text-start text-w3-text lg:min-h-7.5 lg:gap-0.5`}
    >
      {props.icon === undefined ? null : (
        <span
          aria-hidden="true"
          className="relative grid h-8.75 w-7 shrink-0 place-items-center opacity-50 group-aria-pressed/filter:opacity-100 lg:h-7.5"
        >
          {props.icon}
        </span>
      )}
      <span
        data-part="label"
        className="min-w-0 grow pt-1.5 pb-1 leading-4.5 wrap-break-word whitespace-normal text-w3-sub w3-type-counter group-aria-pressed/filter:text-inherit"
      >
        {props.name}
      </span>
      {number === undefined ? null : (
        <span
          aria-hidden="true"
          className="ms-0.5 grid h-5.5 min-w-13 shrink-0 place-items-center rounded-sm border border-w3-frame bg-w3-panel px-0.25 text-base text-w3-sub tabular-nums group-aria-pressed/filter:text-w3-body"
        >
          <span className={`${CAP_TRIM} col-start-1 row-start-1`}>{badge(found, number)}</span>
          {fit === undefined ? null : (
            <span className={`${CAP_TRIM} invisible col-start-1 row-start-1`}>
              {badge(
                found === undefined ? undefined : formatNumber(fit.found, i18n.language),
                formatNumber(fit.total, i18n.language),
              )}
            </span>
          )}
        </span>
      )}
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

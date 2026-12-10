import { Toggle } from "@ui-sdk/react/toggle";
import { Toolbar } from "@ui-sdk/react/toolbar";
import type { CSSProperties, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { PinArt } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { LEGEND_SCALE, TWIPS_PER_PIXEL } from "../map/pin-symbols.ts";
import { artFile, usePixelRatio } from "./gameUi.tsx";

export const toggled = <A extends string>(hidden: ReadonlyArray<A>, id: A): ReadonlyArray<A> =>
  hidden.includes(id) ? hidden.filter((other) => other !== id) : [...hidden, id];

export const FILTER_GRID = "grid grid-cols-1 gap-1 lg:grid-cols-2 lg:gap-y-0.25";

export const FILTER_HEADING =
  "border-b border-w3-frame px-2 text-w3-muted w3-type-counter lg:text-lg/5";

// 44 px tall on a touch screen, the touch target of docs/ui.md section 10.
export const FILTER_CONTROL =
  "cursor-pointer bg-w3-row transition-colors ease-out hover:bg-w3-row-hover hover:text-w3-bright focus-visible:after:visible pointer-coarse:min-h-11";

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
    <p id={props.id} className={`${FILTER_HEADING} mb-1 pb-1 lg:mb-0.5 lg:pb-0`}>
      {props.name}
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
  readonly cycle?: ReactNode;
  readonly onToggle: (shown: boolean) => void;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const count = props.hideCount === true ? undefined : props.number;
  const number = count === undefined ? undefined : formatNumber(count, i18n.language);
  // Every row that tracks progress reads found / total, none marked too (docs/ui.md §6.5).
  const found = props.found === undefined ? undefined : formatNumber(props.found, i18n.language);
  const control = (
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
      className={`${FILTER_CONTROL} group/filter w3-sel-map relative flex min-h-8.75 min-w-0 max-w-full items-start gap-1 pe-1.5 text-start text-w3-text lg:min-h-7.5 lg:gap-0.5 lg:pe-1 ${props.cycle === undefined ? "w-full" : "grow basis-[min-content]"}`}
    >
      {props.icon === undefined ? null : (
        <span
          aria-hidden="true"
          className="relative grid h-8.75 w-9 shrink-0 place-items-center self-center opacity-50 group-aria-pressed/filter:opacity-100 lg:h-7.5 lg:w-8"
        >
          {props.icon}
        </span>
      )}
      <span
        data-part="label"
        className={`min-w-0 grow py-1.5 wrap-break-word whitespace-normal text-w3-sub w3-type-counter group-aria-pressed/filter:text-inherit lg:py-0.75 lg:leading-4.5 ${props.cycle === undefined ? "" : "lg:max-2xl:py-1.75 lg:max-2xl:text-base/4"} ${props.icon === undefined ? "ps-2" : ""}`}
      >
        {props.name}
      </span>
      {number === undefined ? null : (
        <span
          aria-hidden="true"
          className="mt-1.5 min-w-5 shrink-0 rounded-sm border border-w3-frame bg-w3-panel px-1 text-center text-base leading-5 text-w3-sub tabular-nums group-aria-pressed/filter:text-w3-body lg:mt-1"
        >
          {found === undefined ? number : t("progress.foundCount", { found, total: number })}
        </span>
      )}
    </Toggle>
  );
  return props.cycle === undefined ? (
    control
  ) : (
    <div className="flex min-w-0 flex-wrap items-stretch gap-0.5">
      {control}
      {props.cycle}
    </div>
  );
}

// docs/ui.md section 6.5: phone origin and desktop symbol size.
const LEGEND_ORIGIN = [19.85, 18.35] as const;
const LEGEND_ICON_SIZE = 28;

export function LegendIcon(props: { readonly symbol: PinArt }): ReactNode {
  const ratio = usePixelRatio();
  const {
    legend,
    viewBox: [x, y, width, height],
  } = props.symbol;
  const [originX, originY] = LEGEND_ORIGIN;
  const [anchorX, anchorY] = legend.anchor;
  const perTwip = LEGEND_SCALE / TWIPS_PER_PIXEL;
  const scale = Math.min(1, LEGEND_ICON_SIZE / (Math.max(width, height) * perTwip));
  const centerX = anchorX + (x + width / 2) * perTwip;
  const centerY = anchorY + (y + height / 2) * perTwip;
  const style = {
    height: legend.height,
    "--legend-left": `${Math.round(originX - anchorX)}px`,
    "--legend-top": `${Math.round(originY - anchorY)}px`,
    "--legend-fit": `translate(${-centerX * scale}px, ${-centerY * scale}px) scale(${scale})`,
  } as CSSProperties;
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none contents lg:relative lg:block lg:size-7 lg:shrink-0"
    >
      <img
        alt=""
        src={`${import.meta.env.BASE_URL}${artFile(legend.files, ratio)}`}
        width={legend.width}
        height={legend.height}
        className="absolute top-(--legend-top) left-(--legend-left) block max-w-none lg:top-1/2 lg:left-1/2 lg:origin-top-left lg:transform-(--legend-fit)"
        style={style}
      />
    </span>
  );
}

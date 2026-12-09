import { Toggle } from "@ui-sdk/react/toggle";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { PinSymbol } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import {
  context2d,
  drawSymbolAt,
  LEGEND_SCALE,
  TWIPS_PER_PIXEL,
  type PinArt,
} from "../map/pin-symbols.ts";
import { tokensOnceFontsReady } from "../map/tokens.ts";
import { GameSymbol, usePixelRatio } from "./gameUi.tsx";

/** `id` added to `hidden` when it is not there, removed when it is. */
export const toggled = <A extends string>(hidden: ReadonlyArray<A>, id: A): ReadonlyArray<A> =>
  hidden.includes(id) ? hidden.filter((other) => other !== id) : [...hidden, id];

// A group's rows in the list's order, its first row at the bottom.
export const FILTER_GROUP = "flex shrink-0 flex-col-reverse";

/**
 * Section 6.5's band: from x 0.25, as wide as the label's place (126.6) plus its text plus 10
 * (run time, `HubMapPinCategoryItemRenderer.setData`). It carries the map's selection frame, the
 * same width, at (0.05, 0.7) of the row and 35.84 px tall, shown while the row has keyboard focus.
 */
const BAND = [
  "w3-sel-map absolute top-[1.5px] left-[0.25px] flex h-[34px] items-center bg-w3-row pr-[10px] pl-[126.35px]",
  "[--w3-sel-h:35.84px] [--w3-sel-inset:-0.8px_auto_auto_-0.2px] [--w3-sel-w:100%] after:z-[1]",
  "in-focus-visible:after:visible",
].join(" ");

/** A group's name: a row of the list with the band and the label, without icon or counter. */
export function FilterHeader(props: { readonly id: string; readonly name: string }): ReactNode {
  return (
    <p id={props.id} className="relative h-[35px] w-[349px] shrink-0">
      <span className={BAND}>
        <span className="whitespace-nowrap text-w3-text w3-type-row">{props.name}</span>
      </span>
    </p>
  );
}

/**
 * One row of the legend (section 6.5, worldmap 612): the band with the label at x 126.6, the icon,
 * and the counter between the two arrows. The icon places itself in the row: a pin symbol with
 * `LegendIcon`, a quest-type bar in `LEGEND_ICON_BOX`. The arrows do nothing
 * in the atlas. A hidden row's label is #bf1f1f and its icon carries the game's disabled overlay.
 */
export function FilterRow(props: {
  readonly name: string;
  readonly ariaLabel?: string;
  readonly number?: number;
  readonly shown: boolean;
  /** The icon, placed in the row by itself; none leaves the place empty. */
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
      className="group/filter relative block h-[35px] w-[349px] shrink-0 text-start"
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
        className="absolute top-[9.85px] left-[11.35px] group-data-[pressed]/filter:hidden"
      />
      <GameSymbol name="legendArrowLeft" className="absolute top-[6.25px] left-[30.25px]" />
      <GameSymbol name="legendArrowRight" className="absolute top-[6.45px] left-[107px]" />
      <span className="absolute top-[1.5px] left-[48.3px] flex h-[34px] w-[65.35px] items-center justify-center text-w3-text tabular-nums w3-type-counter">
        {number}
      </span>
    </Toggle>
  );
}

/**
 * The 29.75 px box at (5, 3.5) that the prototype gave a row's icon (section 6.14): the quest-type
 * bars, which have no place of their own in the game's row, are centred in it.
 */
export const LEGEND_ICON_BOX =
  "absolute top-[3.5px] left-[5px] grid size-[29.75px] place-items-center";

/**
 * Where the game puts a row's symbol origin: worldmap 612 places `mcIconContainer` at (397, 367)
 * twips, and the symbol at ×1.8 on the container's origin (section 6.5).
 */
const LEGEND_ORIGIN = [19.85, 18.35] as const;

/**
 * The symbol at the legend's scale with its origin at `LEGEND_ORIGIN` of the row, on a canvas of the
 * whole CSS px round its view box (section 7.1), the origin drawn between pixels where it falls. It
 * draws again when the pixel ratio changes, so that it stays sharp after a zoom or on another screen.
 */
export function LegendIcon(props: { readonly symbol: PinSymbol; readonly art: PinArt }): ReactNode {
  const ratio = usePixelRatio();
  const [x, y, width, height] = props.symbol.viewBox;
  const perTwip = LEGEND_SCALE / TWIPS_PER_PIXEL;
  const [originX, originY] = LEGEND_ORIGIN;
  const left = Math.floor(originX + x * perTwip);
  const top = Math.floor(originY + y * perTwip);
  const boxWidth = Math.ceil(originX + (x + width) * perTwip) - left;
  const boxHeight = Math.ceil(originY + (y + height) * perTwip) - top;
  return (
    <canvas
      aria-hidden="true"
      className="absolute block"
      style={{ left, top, width: boxWidth, height: boxHeight }}
      ref={(canvas) => {
        if (canvas === null) return;
        // The icons of one commit share one read of the tokens. A read that settles after the
        // canvas is gone, or after a newer draw has begun, draws nothing.
        let cancelled = false;
        void tokensOnceFontsReady().then((tokens) => {
          if (cancelled) return;
          const size = [Math.round(boxWidth * ratio), Math.round(boxHeight * ratio)] as const;
          const origin = [(originX - left) * ratio, (originY - top) * ratio] as const;
          // Setting the size clears the canvas and resets its transform.
          canvas.width = size[0];
          canvas.height = size[1];
          drawSymbolAt(
            context2d(canvas),
            props.symbol,
            props.art,
            tokens,
            ratio,
            LEGEND_SCALE,
            false,
            origin,
          );
        });
        // React 19 calls this on unmount and before the ref callback runs again.
        return () => {
          cancelled = true;
        };
      }}
    />
  );
}

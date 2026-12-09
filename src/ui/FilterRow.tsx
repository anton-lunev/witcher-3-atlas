import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { PinSymbol } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { glowRoom, LEGEND_SCALE, symbolSprite, type PinArt } from "../map/pin-symbols.ts";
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
 * One row of the legend (section 6.5, worldmap 612): the band with the label at x 126.6, the icon
 * in its 29.75 px box at (5, 3.5), and the counter between the two arrows. The arrows do nothing
 * in the atlas. A hidden row's label is #bf1f1f and its icon carries the game's disabled overlay.
 */
export function FilterRow(props: {
  readonly name: string;
  readonly number?: number;
  readonly shown: boolean;
  /** The symbol drawn in the icon box; none leaves the box empty. */
  readonly icon?: ReactNode;
  readonly onToggle: () => void;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const number = props.number === undefined ? undefined : formatNumber(props.number, i18n.language);
  return (
    <button
      type="button"
      aria-pressed={props.shown}
      aria-label={
        number === undefined ? props.name : t("filters.option", { name: props.name, number })
      }
      onClick={props.onToggle}
      className="relative block h-[35px] w-[349px] shrink-0 text-start"
    >
      <span data-part="band" className={BAND}>
        <span
          data-part="label"
          className={`whitespace-nowrap w3-type-row ${props.shown ? "text-w3-text" : "text-w3-filter-off"}`}
        >
          {props.name}
        </span>
      </span>
      <span className="absolute top-[3.5px] left-[5px] grid size-[29.75px] place-items-center">
        {props.icon}
      </span>
      {props.shown ? null : (
        <GameSymbol name="legendDisabled" className="absolute top-[9.85px] left-[11.35px]" />
      )}
      <GameSymbol name="legendArrowLeft" className="absolute top-[6.25px] left-[30.25px]" />
      <GameSymbol name="legendArrowRight" className="absolute top-[6.45px] left-[107px]" />
      <span className="absolute top-[1.5px] left-[48.3px] flex h-[34px] w-[65.35px] items-center justify-center text-w3-text tabular-nums w3-type-counter">
        {number}
      </span>
    </button>
  );
}

/**
 * The symbol at the legend's scale, its view box without the glow room (section 7.1). It draws
 * again when the pixel ratio changes, so that it stays sharp after a zoom or on another screen.
 */
export function LegendIcon(props: { readonly symbol: PinSymbol; readonly art: PinArt }): ReactNode {
  const ratio = usePixelRatio();
  return (
    <canvas
      aria-hidden="true"
      className="block"
      ref={(canvas) => {
        if (canvas === null) return;
        // The icons of one commit share one read of the tokens. A read that settles after the
        // canvas is gone, or after a newer draw has begun, draws nothing.
        let cancelled = false;
        void tokensOnceFontsReady().then((tokens) => {
          if (cancelled) return;
          const sprite = symbolSprite(props.symbol, props.art, tokens, ratio, LEGEND_SCALE, false);
          const room = glowRoom(ratio);
          canvas.width = sprite.canvas.width - 2 * room;
          canvas.height = sprite.canvas.height - 2 * room;
          canvas.style.width = `${canvas.width / ratio}px`;
          canvas.style.height = `${canvas.height / ratio}px`;
          canvas.getContext("2d")?.drawImage(sprite.canvas, -room, -room);
        });
        // React 19 calls this on unmount and before the ref callback runs again.
        return () => {
          cancelled = true;
        };
      }}
    />
  );
}

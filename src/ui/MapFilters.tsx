import { useAtom } from "@effect/atom-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { categoryName } from "../data/names.ts";
import { Expansion, type LegendFile, type PinSymbol, type StringsFile } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { CATEGORIES, categoryOf, type CategoryId } from "../map/categories.ts";
import type { FeatureCounts } from "../map/filters.ts";
import { glowRoom, LEGEND_SCALE, symbolSprite, type PinArt } from "../map/pin-symbols.ts";
import { tokensOnceFontsReady } from "../map/tokens.ts";
import { filtersAtom } from "../state/preferences.ts";
import { GameSymbol, usePixelRatio } from "./gameUi.tsx";

/** Section 6.5: rows are 35 px apart. */
const ROW_HEIGHT = 35;

/** `id` added to `hidden` when it is not there, removed when it is. */
const toggled = <A extends string>(hidden: ReadonlyArray<A>, id: A): ReadonlyArray<A> =>
  hidden.includes(id) ? hidden.filter((other) => other !== id) : [...hidden, id];

/** The symbol of the first pin type of the legend in `category` that has one in `art`. */
function categorySymbol(
  category: CategoryId,
  legend: LegendFile | undefined,
  art: PinArt | undefined,
): PinSymbol | undefined {
  for (const { pinType } of legend?.pinTypes ?? []) {
    const symbol = art?.symbols.get(pinType);
    if (symbol !== undefined && categoryOf(pinType) === category) return symbol;
  }
  return undefined;
}

/**
 * The legend of docs/ui.md section 6.5: the categories, then the expansions, in one list whose
 * first row is at the bottom. A row shows its category or expansion while it is not in the
 * stored hidden list; a press hides or shows it.
 */
export function MapFilters(props: {
  readonly legend: LegendFile | undefined;
  readonly strings: StringsFile | undefined;
  readonly counts: FeatureCounts;
  readonly art: PinArt | undefined;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const [filters, setFilters] = useAtom(filtersAtom);
  const categoriesId = useId();
  const expansionsId = useId();
  // A literal key per name, so the catalog checks see every key in use.
  const catalogCategory: Readonly<Record<CategoryId, string>> = {
    general: t("filters.category.general"),
    exploration: t("filters.category.exploration"),
    buffs: t("filters.category.buffs"),
    other: t("filters.category.other"),
    hidden: t("filters.category.hidden"),
  };
  const expansionName: Readonly<Record<Expansion, string>> = {
    base: t("filters.expansion.base"),
    "hearts-of-stone": t("filters.expansion.heartsOfStone"),
    "blood-and-wine": t("filters.expansion.bloodAndWine"),
  };
  const { counts } = props;
  return (
    <div className="relative">
      {/* The game's legend has no summary; it is read, not drawn. */}
      <p className="sr-only">
        {t("filters.showing", {
          visible: formatNumber(counts.visible, i18n.language),
          total: formatNumber(counts.total, i18n.language),
        })}
      </p>
      <FilterList>
        <div role="group" aria-labelledby={categoriesId} className={GROUP}>
          <FilterHeader id={categoriesId} name={t("filters.categories")} />
          {CATEGORIES.map(({ id }) => (
            <FilterRow
              key={id}
              name={categoryName(id, props.strings, props.legend) ?? catalogCategory[id]}
              number={counts.categories[id]}
              shown={!filters.hiddenCategories.includes(id)}
              icon={categorySymbol(id, props.legend, props.art)}
              art={props.art}
              onToggle={() =>
                setFilters({
                  ...filters,
                  hiddenCategories: toggled(filters.hiddenCategories, id),
                })
              }
            />
          ))}
        </div>
        <div role="group" aria-labelledby={expansionsId} className={GROUP}>
          <FilterHeader id={expansionsId} name={t("filters.expansions")} />
          {Expansion.literals.map((id) => (
            <FilterRow
              key={id}
              name={expansionName[id]}
              number={counts.expansions[id]}
              shown={!filters.hiddenExpansions.includes(id)}
              icon={undefined}
              art={undefined}
              onToggle={() =>
                setFilters({
                  ...filters,
                  hiddenExpansions: toggled(filters.hiddenExpansions, id),
                })
              }
            />
          ))}
        </div>
      </FilterList>
    </div>
  );
}

// A group's rows in the list's order, its first row at the bottom.
const GROUP = "flex shrink-0 flex-col-reverse";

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
function FilterHeader(props: { readonly id: string; readonly name: string }): ReactNode {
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
  readonly number: number;
  readonly shown: boolean;
  /** The symbol drawn in the icon box; none leaves the box empty. */
  readonly icon: PinSymbol | undefined;
  readonly art: PinArt | undefined;
  readonly onToggle: () => void;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const number = formatNumber(props.number, i18n.language);
  return (
    <button
      type="button"
      aria-pressed={props.shown}
      aria-label={t("filters.option", { name: props.name, number })}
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
        {props.icon === undefined || props.art === undefined ? null : (
          <LegendIcon symbol={props.icon} art={props.art} />
        )}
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
function LegendIcon(props: { readonly symbol: PinSymbol; readonly art: PinArt }): ReactNode {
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

/**
 * The legend's list: six rows at a time, the first at the bottom, the others reached by scrolling,
 * by Tab and by the up and down arrows, each shown only while there is something to scroll to.
 * Section 6.5 places the arrows: the up arrow's top 22.3 px above row 6 (its y is item 6's, 64.75
 * px below its design place), the down arrow 0.65 px under row 1, both 2.6 px left of the rows.
 * Each arrow's button is its symbol's box, 38.95 x 24, larger than the arrow drawn in it (section
 * 10's target sizes).
 */
export function FilterList(props: {
  readonly children: ReactNode;
  /** Rows scrolled up from the start when the list mounts; none by default. */
  readonly initialScrollRows?: number;
}): ReactNode {
  const { t } = useTranslation();
  const list = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [above, setAbove] = useState(false);
  const [below, setBelow] = useState(false);
  // With `column-reverse`, the list starts at the bottom: `scrollTop` is 0 there and negative above.
  const measure = (box: HTMLElement): void => {
    setAbove(box.scrollHeight - box.clientHeight + box.scrollTop >= 1);
    setBelow(box.scrollTop <= -1);
  };
  const initialScrollRows = props.initialScrollRows ?? 0;
  // The list's box changes when the phone's panel opens, and its content when a group gains or
  // loses rows; an observer on each reports the first size too.
  useEffect(() => {
    const box = list.current;
    const rows = content.current;
    if (box === null || rows === null) return;
    box.scrollTop = -initialScrollRows * ROW_HEIGHT;
    const observer = new ResizeObserver(() => measure(box));
    observer.observe(box);
    observer.observe(rows);
    return () => observer.disconnect();
  }, [initialScrollRows]);
  const scrollBy = (rows: number): void => list.current?.scrollBy({ top: rows * ROW_HEIGHT });
  // The list scrolls, so it clips: 4 px of room on each side keep a row's focus outline (2 px
  // out, 2 px wide, section 10) in sight. Above and below, room would show the next rows' edges.
  return (
    <div className="relative w-[349px]">
      <div
        ref={list}
        onScroll={(event) => measure(event.currentTarget)}
        className="-mx-[4px] flex h-[210px] flex-col-reverse overflow-y-auto px-[4px] [scrollbar-width:none]"
      >
        <div ref={content} className="flex shrink-0 flex-col-reverse">
          {props.children}
        </div>
      </div>
      {above ? (
        <button
          type="button"
          tabIndex={-1}
          aria-label={t("filters.scrollUp")}
          onClick={() => scrollBy(-1)}
          className="absolute top-[-22.3px] left-[-2.6px] h-[24px] w-[38.95px]"
        >
          <GameSymbol name="mapLegendArrowUp" />
        </button>
      ) : null}
      {below ? (
        <button
          type="button"
          tabIndex={-1}
          aria-label={t("filters.scrollDown")}
          onClick={() => scrollBy(1)}
          className="absolute top-[210.65px] left-[-2.55px] h-[24px] w-[38.95px]"
        >
          <GameSymbol name="mapLegendArrowDown" />
        </button>
      ) : null}
    </div>
  );
}

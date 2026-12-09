import { useAtom } from "@effect/atom-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { categoryName } from "../data/names.ts";
import { Expansion, type LegendFile, type PinSymbol, type StringsFile } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { CATEGORIES, categoryOf, type CategoryId } from "../map/categories.ts";
import type { FeatureCounts } from "../map/filters.ts";
import type { PinArt } from "../map/pin-symbols.ts";
import { QuestTypeFilter } from "../quests/QuestTypeFilter.tsx";
import { filtersAtom } from "../state/preferences.ts";
import { FILTER_GROUP, FilterHeader, FilterRow, LegendIcon, toggled } from "./FilterRow.tsx";
import { GameSymbol } from "./gameUi.tsx";

/** Section 6.5: rows are 35 px apart. */
const ROW_HEIGHT = 35;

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
        <div role="group" aria-labelledby={categoriesId} className={FILTER_GROUP}>
          <FilterHeader id={categoriesId} name={t("filters.categories")} />
          {CATEGORIES.map(({ id }) => {
            const symbol = categorySymbol(id, props.legend, props.art);
            return (
              <FilterRow
                key={id}
                name={categoryName(id, props.strings, props.legend) ?? catalogCategory[id]}
                number={counts.categories[id]}
                shown={!filters.hiddenCategories.includes(id)}
                icon={
                  symbol === undefined || props.art === undefined ? null : (
                    <LegendIcon symbol={symbol} art={props.art} />
                  )
                }
                onToggle={() =>
                  setFilters({
                    ...filters,
                    hiddenCategories: toggled(filters.hiddenCategories, id),
                  })
                }
              />
            );
          })}
        </div>
        <div role="group" aria-labelledby={expansionsId} className={FILTER_GROUP}>
          <FilterHeader id={expansionsId} name={t("filters.expansions")} />
          {Expansion.literals.map((id) => (
            <FilterRow
              key={id}
              name={expansionName[id]}
              number={counts.expansions[id]}
              shown={!filters.hiddenExpansions.includes(id)}
              onToggle={() =>
                setFilters({
                  ...filters,
                  hiddenExpansions: toggled(filters.hiddenExpansions, id),
                })
              }
            />
          ))}
        </div>
        <QuestTypeFilter />
      </FilterList>
    </div>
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

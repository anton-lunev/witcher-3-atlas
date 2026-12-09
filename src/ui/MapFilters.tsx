import { useAtom } from "@effect/atom-react";
import { Button } from "@ui-sdk/react/button";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { categoryName } from "../data/names.ts";
import { Expansion, type LegendFile, type PinArt, type StringsFile } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { CATEGORIES, categoryOf, type CategoryId } from "../map/categories.ts";
import type { FeatureCounts } from "../map/filters.ts";
import type { PinArtSet } from "../map/pin-art.ts";
import { QuestTypeFilter } from "../quests/QuestTypeFilter.tsx";
import { filtersAtom } from "../state/preferences.ts";
import { FILTER_GROUP, FilterHeader, FilterRow, LegendIcon, toggled } from "./FilterRow.tsx";
import { GameSymbol } from "./gameUi.tsx";
import { GroupPinsSetting } from "./GroupPinsSetting.tsx";

// See docs/ui.md §6.5 for the legend's row pitch.
const ROW_HEIGHT = 35;

function categorySymbol(
  category: CategoryId,
  legend: LegendFile | undefined,
  art: PinArtSet | undefined,
): PinArt | undefined {
  for (const { pinType } of legend?.pinTypes ?? []) {
    const symbol = art?.symbols.get(pinType);
    if (symbol !== undefined && categoryOf(pinType) === category) return symbol;
  }
  return undefined;
}

export function MapFilters(props: {
  readonly legend: LegendFile | undefined;
  readonly strings: StringsFile | undefined;
  readonly counts: FeatureCounts;
  readonly art: PinArtSet | undefined;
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
      <p className="sr-only">
        {t("filters.showing", {
          visible: formatNumber(counts.visible, i18n.language),
          total: formatNumber(counts.total, i18n.language),
        })}
      </p>
      {/* Room above the list for its up arrow (docs/ui.md section 6.5). */}
      <div className="mb-6">
        <GroupPinsSetting />
      </div>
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
                icon={symbol === undefined ? null : <LegendIcon symbol={symbol} />}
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

export function FilterList(props: {
  readonly children: ReactNode;
  readonly initialScrollRows?: number;
}): ReactNode {
  const { t } = useTranslation();
  const list = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [above, setAbove] = useState(false);
  const [below, setBelow] = useState(false);
  // Scroll Area treats negative scrollTop in this reversed list as the start edge.
  const measure = (box: HTMLElement): void => {
    setAbove(box.scrollHeight - box.clientHeight + box.scrollTop >= 1);
    setBelow(box.scrollTop <= -1);
  };
  const initialScrollRows = props.initialScrollRows ?? 0;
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
  // Inline padding keeps focus outlines visible without exposing adjacent rows.
  return (
    <div className="relative w-w3-legend">
      <div
        ref={list}
        onScroll={(event) => measure(event.currentTarget)}
        className="-mx-1 flex h-w3-legend-viewport flex-col-reverse overflow-y-auto px-1 [scrollbar-width:none]"
      >
        <div ref={content} className="flex shrink-0 flex-col-reverse">
          {props.children}
        </div>
      </div>
      {above ? (
        <Button
          tabIndex={-1}
          aria-label={t("filters.scrollUp")}
          onClick={() => scrollBy(-1)}
          className="absolute -top-5.5 -left-1 h-6 w-10"
        >
          <GameSymbol name="mapLegendArrowUp" />
        </Button>
      ) : null}
      {below ? (
        <Button
          tabIndex={-1}
          aria-label={t("filters.scrollDown")}
          onClick={() => scrollBy(1)}
          className="absolute top-w3-legend-viewport -left-1 h-6 w-10"
        >
          <GameSymbol name="mapLegendArrowDown" />
        </Button>
      ) : null}
    </div>
  );
}

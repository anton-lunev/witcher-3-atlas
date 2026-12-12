import { useAtom, useAtomValue } from "@effect/atom-react";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { ChevronDownIcon } from "lucide-react";
import { ToolbarButton } from "@ui-sdk/react/toolbar";
import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { categoryName, pinTypeLabel } from "../data/names.ts";
import {
  Expansion,
  QuestType,
  type LegendFile,
  type QuestIndex,
  type StringsFile,
} from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { CATEGORIES, categoryOf, type CategoryId } from "../map/categories.ts";
import { pinTypeShown, type FeatureCounts } from "../map/filters.ts";
import type { PinArtSet } from "../map/pin-art.ts";
import { QuestTypeFilter } from "../quests/QuestTypeFilter.tsx";
import { shownSaveAtom } from "../saves/save-view.ts";
import { DEFAULT_FILTERS, filtersAtom, hideLegendCountsAtom } from "../state/preferences.ts";
import {
  CAP_TRIM,
  FILTER_CONTROL,
  badgeFit,
  FILTER_HEADING,
  FilterGrid,
  FilterGroup,
  FilterHeader,
  FilterRow,
  LegendIcon,
  toggled,
} from "./FilterRow.tsx";
import {
  CONTROL,
  CONTROL_FRAME,
  CONTROL_GAP,
  CONTROL_INSET,
  CONTROL_PAD_X,
  CONTROL_SIZE,
} from "./classes.ts";
import { GameCheckbox } from "./GameCheckbox.tsx";
import { GroupPinsSetting, LEGEND_CHECK_LABEL, LEGEND_CHECK_ROW } from "./GroupPinsSetting.tsx";
import { GuideLinksSetting } from "./GuideLinks.tsx";
import { LanguageSwitch } from "./LanguageSwitch.tsx";
import { useLayout } from "./layout.ts";
import { MapKey } from "./MapKey.tsx";

const ACTION = `${CONTROL} w3-sel-map relative cursor-pointer ${CONTROL_INSET} transition-colors ease-out focus-visible:after:visible`;

const LANGUAGE_BUTTON = `${ACTION} inline-flex w-11 items-center justify-center`;
const MENU_ITEM = `${CONTROL_SIZE} flex cursor-pointer items-center ${CONTROL_PAD_X} pt-px w3-type-control transition-colors ease-out data-[highlighted]:bg-w3-row-hover data-[highlighted]:text-w3-bright`;

export function MapFilters(props: {
  readonly legend: LegendFile | undefined;
  readonly strings: StringsFile | undefined;
  readonly counts: FeatureCounts;
  readonly art: PinArtSet | undefined;
  readonly catalog?: ReactNode;
  // The Monsters group, after the catalogue (docs/ui.md section 6.28).
  readonly monsters?: ReactNode;
  // Pin types whose rows sit in the catalogue, such as Notable containers, but whose category header
  // still shows and sets them.
  readonly catalogPinTypes?: ReadonlyArray<string>;
  readonly quests?: QuestIndex | undefined;
  readonly settings?: ReactNode;
  // The save status chip on a desktop, a row of its own as wide as the toolbar (docs/ui.md 6.24).
  readonly status?: ReactNode;
  // The region's completion figure, above the legend's settings (docs/ui.md section 6.21).
  readonly summary?: ReactNode;
  readonly onResetCatalog?: () => void;
  // Hide all also takes the catalogue's own layers off: all containers and picked herbs.
  readonly onHideCatalog?: () => void;
  // Everything the map draws, quest marks and catalogue pins included (docs/ui.md §6.5).
  readonly drawn?: { readonly visible: number; readonly total: number };
}): ReactNode {
  const { t, i18n } = useTranslation();
  const [filters, setFilters] = useAtom(filtersAtom);
  const [hideCounts, setHideCounts] = useAtom(hideLegendCountsAtom);
  const saveActive = useAtomValue(shownSaveAtom) !== undefined;
  const desktop = useLayout() === "desktop";
  const categoryId = useId();
  const expansionsId = useId();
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
  const expansions = Expansion.literals.filter((id) => counts.expansions[id] > 0);
  const pinTypes = new Set([
    ...(props.legend?.pinTypes.map(({ pinType }) => pinType) ?? []),
    ...counts.pinTypes.keys(),
  ]);
  const setAllPins = (shown: boolean): void => {
    setFilters((current) => ({
      ...current,
      hiddenCategories: shown ? [] : CATEGORIES.map(({ id }) => id),
      pinTypeOverrides: {},
      hiddenQuestTypes: shown ? [] : QuestType.literals,
      // Hide all takes the Monsters layer off too; Show all leaves it, as it does All containers.
      ...(shown ? {} : { monsters: false }),
    }));
    if (!shown) props.onHideCatalog?.();
  };
  const drawn = props.drawn ?? counts;

  return (
    <div className="grid gap-1">
      <p className="sr-only">
        {t("filters.showing", {
          visible: formatNumber(drawn.visible, i18n.language),
          total: formatNumber(drawn.total, i18n.language),
        })}
      </p>
      {props.summary}
      <div className="grid gap-w3-tools border-b border-w3-frame pb-1">
        <div className="flex flex-wrap gap-w3-tools *:grow">
          <GroupPinsSetting />
          <label className={LEGEND_CHECK_ROW}>
            <GameCheckbox
              checked={filters.hideFound === true}
              onChange={(hideFound) => setFilters((current) => ({ ...current, hideFound }))}
            />
            <span className={LEGEND_CHECK_LABEL}>{t("progress.hideFound")}</span>
          </label>
          {saveActive ? (
            <label className={LEGEND_CHECK_ROW}>
              <GameCheckbox
                checked={filters.onlyKnown === true}
                onChange={(onlyKnown) => setFilters((current) => ({ ...current, onlyKnown }))}
              />
              <span className={LEGEND_CHECK_LABEL}>{t("save.onlyKnown")}</span>
            </label>
          ) : null}
        </div>
        <div className="flex flex-wrap items-start gap-w3-tools">
          <GuideLinksSetting />
          {props.settings ? <div className="grid grow">{props.settings}</div> : null}
          <Menu>
            <MenuTrigger
              className={`${ACTION} inline-flex grow items-center justify-center ${CONTROL_GAP} aria-expanded:after:visible`}
            >
              {t("filters.actions")}
              <ChevronDownIcon aria-hidden="true" className="size-4 shrink-0" />
            </MenuTrigger>
            <MenuContent
              aria-label={t("filters.actions")}
              align="end"
              sideOffset={4}
              className={`${CONTROL_FRAME} pointer-events-auto max-h-(--available-height) min-w-(--anchor-width) overflow-y-auto overscroll-contain p-1`}
            >
              <MenuItem value="showAll" className={MENU_ITEM} onSelect={() => setAllPins(true)}>
                {t("filters.showAll")}
              </MenuItem>
              <MenuItem value="hideAll" className={MENU_ITEM} onSelect={() => setAllPins(false)}>
                {t("filters.hideAll")}
              </MenuItem>
              <MenuItem
                value="reset"
                className={MENU_ITEM}
                onSelect={() => {
                  setFilters(DEFAULT_FILTERS);
                  setHideCounts(false);
                  props.onResetCatalog?.();
                }}
              >
                {t("filters.reset")}
              </MenuItem>
              <MenuItem
                value="counts"
                className={MENU_ITEM}
                onSelect={() => setHideCounts((hidden) => !hidden)}
              >
                {hideCounts ? t("filters.showCounts") : t("filters.hideCounts")}
              </MenuItem>
            </MenuContent>
          </Menu>
          {/* Below 64 rem the attribution lies at the end of this tab, out of reach; the switch is
              here as a button, 44 px on touch (docs/ui.md section 6.3). */}
          {desktop ? null : <LanguageSwitch triggerClassName={LANGUAGE_BUTTON} />}
        </div>
        {props.status}
      </div>
      {CATEGORIES.map(({ id }) => {
        const rows = [...pinTypes].flatMap((pinType) => {
          const number = counts.pinTypes.get(pinType) ?? 0;
          return number > 0 && categoryOf(pinType) === id
            ? [{ pinType, number, shown: pinTypeShown(pinType, filters) }]
            : [];
        });
        if (rows.length === 0) return null;
        const name = categoryName(id, props.strings, props.legend) ?? catalogCategory[id];
        const headerId = `${categoryId}-${id}`;
        const covered = rows
          .map(({ pinType }) => pinType)
          .concat((props.catalogPinTypes ?? []).filter((pinType) => categoryOf(pinType) === id));
        const allShown = covered.every((pinType) => pinTypeShown(pinType, filters));
        const someShown = covered.some((pinType) => pinTypeShown(pinType, filters));
        return (
          <FilterGroup key={id} labelledBy={headerId}>
            <h3 id={headerId} aria-label={name} className="mb-1">
              <ToolbarButton
                aria-label={t("filters.categoryToggle", { name, id })}
                aria-pressed={allShown || (someShown ? "mixed" : false)}
                className={`${FILTER_CONTROL} ${FILTER_HEADING} w3-sel-map relative w-full text-start`}
                onClick={() =>
                  setFilters((current) => {
                    const hide = covered.every((pinType) => pinTypeShown(pinType, current));
                    return {
                      ...current,
                      hiddenCategories: [
                        ...current.hiddenCategories.filter((category) => category !== id),
                        ...(hide ? [id] : []),
                      ],
                      pinTypeOverrides: Object.fromEntries(
                        Object.entries(current.pinTypeOverrides ?? {}).filter(
                          ([pinType]) => categoryOf(pinType) !== id,
                        ),
                      ),
                    };
                  })
                }
              >
                {/* The bridge presses a toolbar's button by its text, so the text yields to the name. */}
                <span aria-hidden="true" className={CAP_TRIM}>
                  {name}
                </span>
              </ToolbarButton>
            </h3>
            <FilterGrid
              fit={badgeFit(
                rows.map(({ pinType, number }) => ({
                  found: counts.found?.pinTypes.get(pinType) ?? 0,
                  total: number,
                })),
              )}
            >
              {rows.map(({ pinType, number, shown }) => {
                const name = pinTypeLabel(pinType, props.strings, props.legend);
                const symbol = props.art?.symbols.get(pinType);
                return (
                  <FilterRow
                    key={pinType}
                    name={name}
                    ariaLabel={t("filters.pinToggle", { name, id: pinType })}
                    number={number}
                    found={counts.found?.pinTypes.get(pinType) ?? 0}
                    hideCount={hideCounts}
                    shown={shown}
                    icon={symbol === undefined ? null : <LegendIcon symbol={symbol} />}
                    onToggle={(next) =>
                      setFilters((current) => ({
                        ...current,
                        pinTypeOverrides: { ...current.pinTypeOverrides, [pinType]: next },
                      }))
                    }
                  />
                );
              })}
            </FilterGrid>
          </FilterGroup>
        );
      })}
      {expansions.length > 0 ? (
        <FilterGroup labelledBy={expansionsId}>
          <FilterHeader id={expansionsId} name={t("filters.expansions")} />
          <FilterGrid
            fit={badgeFit(
              expansions.map((id) => ({
                found: counts.found?.expansions.get(id) ?? 0,
                total: counts.expansions[id],
              })),
            )}
          >
            {expansions.map((id) => (
              <FilterRow
                key={id}
                name={expansionName[id]}
                number={counts.expansions[id]}
                found={counts.found?.expansions.get(id) ?? 0}
                hideCount={hideCounts}
                shown={!filters.hiddenExpansions.includes(id)}
                onToggle={() =>
                  setFilters((current) => ({
                    ...current,
                    hiddenExpansions: toggled(current.hiddenExpansions, id),
                  }))
                }
              />
            ))}
          </FilterGrid>
        </FilterGroup>
      ) : null}
      <QuestTypeFilter quests={props.quests} />
      {props.catalog}
      {props.monsters}
      <MapKey art={props.art} />
    </div>
  );
}

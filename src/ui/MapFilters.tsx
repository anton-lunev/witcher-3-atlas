import { useAtom, useAtomValue } from "@effect/atom-react";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { ChevronDownIcon, SlidersHorizontalIcon } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { buttonVariants } from "../components/ui/button.tsx";
import { CONTAINER_PIN, merchantKindName } from "../data/catalog.ts";
import { categoryName, pinTypeLabel } from "../data/names.ts";
import {
  Expansion,
  QuestType,
  type LegendFile,
  type QuestIndex,
  type StringsFile,
} from "../data/schema.ts";
import type { CatalogFilterState } from "../data/useCatalog.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { markMilestone } from "../lib/milestones.ts";
import {
  ARCHMASTER,
  CATEGORIES,
  categoryOf,
  MERCHANT_PIN_TYPES,
  type CategoryId,
} from "../map/categories.ts";
import { pinTypeShown, type FeatureCounts } from "../map/filters.ts";
import type { PinArtSet } from "../map/pin-art.ts";
import { QuestTypeFilter } from "../quests/QuestTypeFilter.tsx";
import { shownSaveAtom, unreadPartsAtom } from "../saves/save-view.ts";
import { progressAtom } from "../state/progress-storage.ts";
import { DEFAULT_FILTERS, filtersAtom, hideLegendCountsAtom } from "../state/preferences.ts";
import { ContainerFilters, HerbFilters, merchantCounts } from "./CatalogFilters.tsx";
import { CONTROL_GAP } from "./classes.ts";
import { CheckControl } from "./CheckControl.tsx";
import { FilterGrid, FilterRow, LegendIcon, toggled } from "./FilterRow.tsx";
import { FilterSection, groupShown } from "./FilterSection.tsx";
import { GroupPinsSetting } from "./GroupPinsSetting.tsx";
import { GuideLinksSetting } from "./GuideLinks.tsx";
import { LanguageSwitch } from "./LanguageSwitch.tsx";
import { useLayout } from "./layout.ts";
import { MapKey } from "./MapKey.tsx";
import { menuItem, popupSurface } from "./menu-classes.ts";

const LANGUAGE_BUTTON = buttonVariants({ variant: "toolbar", className: "size-11" });
const MENU_ITEM = menuItem({ kind: "command", size: "control" });
const TOOL_BUTTON = buttonVariants({
  variant: "toolbar",
  className: `grow ${CONTROL_GAP} aria-expanded:after:visible`,
});

// Pins the game files under one category that read better beside related rows (docs/ui.md §6.5):
// loot lying in the world, the Gwent players with the merchants, the notable containers with all
// containers.
type PinGroup = CategoryId | "loot" | "merchants" | "containers";
const MOVED: ReadonlyMap<string, PinGroup> = new Map<string, PinGroup>([
  ["HollowTree", "loot"],
  ["Corpse", "loot"],
  ["Beehive", "loot"],
  ["GwentPlayer", "merchants"],
  // Other applies across regions, including merchant kinds absent from this region.
  ...[...MERCHANT_PIN_TYPES.values(), ARCHMASTER].map((type) => [type, "merchants"] as const),
  [CONTAINER_PIN, "containers"],
]);

const isCategory = (group: PinGroup): group is CategoryId =>
  CATEGORIES.some(({ id }) => id === group);

interface PinRow {
  readonly pinType: string;
  readonly name: string;
  readonly ariaLabel: string;
  readonly number: number;
  readonly found: number | null;
}

export function MapFilters(props: {
  readonly legend: LegendFile | undefined;
  readonly strings: StringsFile | undefined;
  readonly counts: FeatureCounts;
  readonly art: PinArtSet | undefined;
  readonly catalog?: CatalogFilterState;
  // The Monsters group, after Buffs (docs/ui.md section 6.28).
  readonly monsters?: ReactNode;
  readonly quests?: QuestIndex | undefined;
  readonly settings?: ReactNode;
  // The save status chip, a row of its own under the top row (docs/ui.md 6.24).
  readonly status?: ReactNode;
  // The region's completion figure, at the start of the top row (docs/ui.md section 6.21).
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
  const progress = useAtomValue(progressAtom);
  const saveActive = useAtomValue(shownSaveAtom) !== undefined;
  const unread = useAtomValue(unreadPartsAtom);
  const onlyKnown = unread.has("mapPins")
    ? unread.has("journal")
      ? undefined
      : t("save.onlyQuestStarts")
    : unread.has("journal")
      ? t("save.onlyActivities")
      : t("save.onlyKnown");
  const desktop = useLayout() === "desktop";
  useEffect(() => markMilestone("atlas:panel-interactive"), []);
  const expansionName: Readonly<Record<Expansion, string>> = {
    base: t("filters.expansion.base"),
    "hearts-of-stone": t("filters.expansion.heartsOfStone"),
    "blood-and-wine": t("filters.expansion.bloodAndWine"),
  };
  const { counts, catalog } = props;
  const merchants =
    catalog?.merchants === undefined ? undefined : merchantCounts(catalog.merchants)(progress);
  const groupOf = (pinType: string): PinGroup =>
    merchants?.has(pinType) === true ? "merchants" : (MOVED.get(pinType) ?? categoryOf(pinType));
  const expansions = Expansion.literals.filter((id) => counts.expansions[id] > 0);
  const pinTypes = [
    ...new Set([
      ...(props.legend?.pinTypes.map(({ pinType }) => pinType) ?? []),
      ...counts.pinTypes.keys(),
    ]),
  ];
  const pinRow = (pinType: string): PinRow => {
    const name = pinTypeLabel(pinType, props.strings, props.legend);
    return {
      pinType,
      name,
      ariaLabel: t("filters.pinToggle", { name, id: pinType }),
      number: counts.pinTypes.get(pinType) ?? 0,
      found: counts.unknown?.pinTypes.has(pinType)
        ? null
        : (counts.found?.pinTypes.get(pinType) ?? 0),
    };
  };
  const pinRows = (group: PinGroup): ReadonlyArray<PinRow> =>
    pinTypes
      .filter((pinType) => (counts.pinTypes.get(pinType) ?? 0) > 0 && groupOf(pinType) === group)
      .map(pinRow);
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
  // A category's eye works as the game's category does, across regions; rows of the category that
  // sit in another group keep their state. Other groups set their rows one by one.
  const setGroup = (group: PinGroup, rows: ReadonlyArray<PinRow>, shown: boolean): void =>
    setFilters((current) => {
      if (!isCategory(group)) {
        return {
          ...current,
          pinTypeOverrides: {
            ...current.pinTypeOverrides,
            ...Object.fromEntries(rows.map(({ pinType }) => [pinType, shown])),
          },
        };
      }
      const elsewhere = [...new Set([...pinTypes, ...MOVED.keys(), ...(merchants?.keys() ?? [])])]
        .filter((pinType) => categoryOf(pinType) === group && groupOf(pinType) !== group)
        .map((pinType) => [pinType, pinTypeShown(pinType, current)] as const);
      return {
        ...current,
        hiddenCategories: [
          ...current.hiddenCategories.filter((category) => category !== group),
          ...(shown ? [] : [group]),
        ],
        pinTypeOverrides: {
          ...Object.fromEntries(
            Object.entries(current.pinTypeOverrides ?? {}).filter(
              ([pinType]) => groupOf(pinType) !== group,
            ),
          ),
          ...Object.fromEntries(elsewhere),
        },
      };
    });
  const pinSection = (group: PinGroup, name: string, rows: ReadonlyArray<PinRow>): ReactNode => {
    if (rows.length === 0) return null;
    return (
      <FilterSection
        key={group}
        id={group}
        name={name}
        count={{
          found: rows.some((row) => row.found === null)
            ? null
            : rows.reduce((sum, row) => sum + (row.found ?? 0), 0),
          total: rows.reduce((sum, row) => sum + row.number, 0),
        }}
        shown={groupShown(rows.map(({ pinType }) => pinTypeShown(pinType, filters)))}
        onShownChange={(shown) => setGroup(group, rows, shown)}
      >
        <FilterGrid>
          {rows.map(({ pinType, name: rowName, ariaLabel, number, found }) => {
            const symbol = props.art?.symbols.get(pinType);
            return (
              <FilterRow
                key={pinType}
                name={rowName}
                ariaLabel={ariaLabel}
                number={number}
                found={found}
                hideCount={hideCounts}
                shown={pinTypeShown(pinType, filters)}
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
      </FilterSection>
    );
  };
  const category = (id: CategoryId): ReactNode =>
    pinSection(
      id,
      id === "general"
        ? t("filters.group.travel")
        : (categoryName(id, props.strings, props.legend) ?? t(`filters.category.${id}`)),
      pinRows(id),
    );
  const merchantRows: ReadonlyArray<PinRow> = [
    ...Array.from(merchants ?? [], ([pinType, count]) => {
      const name = merchantKindName(pinType, catalog?.merchants, props.strings);
      return {
        pinType,
        name,
        ariaLabel: t("catalog.merchantFilter", { name, id: pinType }),
        number: count.total,
        found: count.marked,
      };
    }),
    ...pinRows("merchants").filter(({ pinType }) => merchants?.has(pinType) !== true),
  ];
  const gwent = merchantRows.some(({ pinType }) => pinType === "GwentPlayer");
  const drawn = props.drawn ?? counts;

  return (
    <div className="grid gap-1">
      <p className="sr-only">
        {t("filters.showing", {
          visible: formatNumber(drawn.visible, i18n.language),
          total: formatNumber(drawn.total, i18n.language),
        })}
      </p>
      <div className="grid gap-w3-tools border-b border-w3-frame pb-1">
        <div className="flex items-center gap-w3-tools">
          <div className="min-w-0 grow">{props.summary}</div>
          {/* A dropdown of toggles, like Map layers: checking a box leaves it open (docs/ui.md §6.5). */}
          <Popover>
            <PopoverTrigger
              aria-label={t("filters.viewOptions")}
              className={`${TOOL_BUTTON} grow-0 pointer-coarse:min-w-11`}
            >
              <SlidersHorizontalIcon aria-hidden="true" className="size-4 shrink-0" />
              {/* At 320 px the word would push the completion figure onto two lines. */}
              <span className="max-[22rem]:sr-only">{t("filters.view")}</span>
            </PopoverTrigger>
            <PopoverContent
              align="end"
              sideOffset={4}
              collisionPadding={8}
              className={popupSurface({
                fit: "content",
                className:
                  "pointer-events-auto grid max-w-(--available-width) gap-w3-tools *:w-full",
              })}
            >
              <PopoverTitle className="sr-only">{t("filters.viewOptions")}</PopoverTitle>
              <GroupPinsSetting />
              <CheckControl
                variant="legend"
                text={t("progress.hideFound")}
                checked={filters.hideFound === true}
                onChange={(hideFound) => setFilters((current) => ({ ...current, hideFound }))}
              />
              {saveActive && onlyKnown ? (
                <CheckControl
                  variant="legend"
                  text={onlyKnown}
                  checked={filters.onlyKnown === true}
                  onChange={(onlyKnown) => setFilters((current) => ({ ...current, onlyKnown }))}
                />
              ) : null}
              <CheckControl
                variant="legend"
                text={t("filters.hideCounts")}
                checked={hideCounts}
                onChange={setHideCounts}
              />
            </PopoverContent>
          </Popover>
          {/* Below 64 rem the attribution lies at the end of this tab, out of reach; the switch is
              here as its flag alone, 44 px square (docs/ui.md section 6.3). */}
          {desktop ? null : <LanguageSwitch triggerClassName={LANGUAGE_BUTTON} />}
        </div>
        {props.status}
      </div>
      {category("general")}
      {category("exploration")}
      <QuestTypeFilter quests={props.quests} />
      {expansions.length > 0 ? (
        <FilterSection
          id="expansions"
          name={t("filters.expansions")}
          count={{
            found: counts.unknown
              ? null
              : expansions.reduce((sum, id) => sum + (counts.found?.expansions.get(id) ?? 0), 0),
            total: expansions.reduce((sum, id) => sum + counts.expansions[id], 0),
          }}
          shown={groupShown(expansions.map((id) => !filters.hiddenExpansions.includes(id)))}
          onShownChange={(shown) =>
            setFilters((current) => ({
              ...current,
              hiddenExpansions: [
                ...current.hiddenExpansions.filter((id) => !expansions.includes(id)),
                ...(shown ? [] : expansions),
              ],
            }))
          }
        >
          <FilterGrid>
            {expansions.map((id) => (
              <FilterRow
                key={id}
                name={expansionName[id]}
                number={counts.expansions[id]}
                found={
                  counts.unknown?.expansions.has(id)
                    ? null
                    : (counts.found?.expansions.get(id) ?? 0)
                }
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
        </FilterSection>
      ) : null}
      {pinSection("loot", t("filters.group.loot"), pinRows("loot"))}
      {catalog === undefined ? null : <ContainerFilters catalog={catalog} art={props.art} />}
      {catalog === undefined ? null : (
        <HerbFilters catalog={catalog} strings={props.strings} art={props.art} />
      )}
      {pinSection(
        "merchants",
        gwent ? t("filters.group.merchantsGwent") : t("catalog.merchants"),
        merchantRows,
      )}
      {category("buffs")}
      {props.monsters}
      {category("other")}
      {category("hidden")}
      <div className="mt-1 grid gap-w3-tools border-t border-w3-frame pt-1">
        <div className="flex flex-wrap items-start gap-w3-tools">
          {props.settings ? <div className="grid grow">{props.settings}</div> : null}
          <Menu>
            <MenuTrigger className={TOOL_BUTTON}>
              {t("filters.actions")}
              {/* At 320 px in Russian the chevron's room would push Guide links onto a row alone. */}
              <ChevronDownIcon aria-hidden="true" className="size-4 shrink-0 max-[22rem]:hidden" />
            </MenuTrigger>
            <MenuContent
              aria-label={t("filters.actions")}
              align="end"
              sideOffset={4}
              className={popupSurface({ className: "pointer-events-auto" })}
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
            </MenuContent>
          </Menu>
          <GuideLinksSetting />
        </div>
        <MapKey art={props.art} />
      </div>
    </div>
  );
}

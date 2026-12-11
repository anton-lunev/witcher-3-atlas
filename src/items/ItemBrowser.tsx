import { useAtom, useAtomValue } from "@effect/atom-react";
import { Button } from "@ui-sdk/react/button";
import { Input } from "@ui-sdk/react/input";
import { NumberInput, NumberInputControl, NumberInputGroup } from "@ui-sdk/react/number-input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectGroupLabel,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";
import { Schema } from "effect";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import {
  isSettledFailure,
  lootAtom,
  searchAtom,
  successOf,
  useOptionalDataAtom,
} from "../data/atlas-data.ts";
import { textOf } from "../data/names.ts";
import type {
  Expansion,
  ItemId,
  ItemSetTag,
  SearchFile,
  SearchItem,
  StringId,
  StringsFile,
} from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { isOwned, type Owned, ownedNamesOf } from "../saves/owned.ts";
import { ownedItemsAtom, shownSaveAtom } from "../saves/save-view.ts";
import { itemBrowseAtom } from "../state/preferences.ts";
import { GameCheckbox } from "../ui/GameCheckbox.tsx";
import { LEGEND_CHECK_LABEL, LEGEND_CHECK_ROW } from "../ui/GroupPinsSetting.tsx";
import { TEXT_BUTTON } from "../ui/classes.ts";
import { ItemIcon, QUALITY } from "../ui/ItemList.tsx";
import {
  ALL_CATEGORIES,
  type BrowseFilters,
  type BrowseRow,
  LEVEL_MAX,
  LEVEL_MIN,
  MAP_ITEMS_MAX,
  QualityChoice,
  ROWS_PER_PAGE,
  browseCategories,
  browseRows,
  heldSets,
} from "./browse.ts";
import { categoryName } from "./category-name.ts";
import { type CardTotal, CatalogRowButton, ROW_BUTTON, ROW_SUB, levelText } from "./browse-row.tsx";
import {
  type CatalogEntry,
  type CatalogRow,
  ItemSource,
  addedCategories,
  addedEntries,
  addedSets,
  catalogRows,
  itemSourceAtom,
  listRows,
  withCatalogStrings,
} from "./catalog-browse.ts";
import { lootWays } from "./loot-ways.ts";
import { findSources, regionTotals } from "./sources.ts";
import { useItemCatalog } from "./useItemCatalog.ts";

const SUB = ROW_SUB;
const FIELD =
  "flex min-w-0 w3-frame-input items-center w3-sel-map bg-w3-input-fill transition-colors ease-out hover:bg-w3-row-hover";
// A longer label wraps and the pair beside it grows with it, so no choice is cut off.
const TRIGGER = `${FIELD} min-h-10 self-stretch w-full py-1 cursor-pointer justify-between gap-2 px-2.25 text-start text-xl text-w3-input hover:text-w3-bright data-open:after:visible`;
const POPUP =
  "z-40 max-h-(--available-height) min-w-(--anchor-width) overflow-y-auto overscroll-y-contain w3-frame w3-glass p-1";
const OPTION =
  "w3-sel-map flex min-h-10 cursor-pointer items-center gap-2 px-2.5 py-1 text-w3-text w3-type-row transition-colors ease-out hover:bg-w3-row-hover hover:text-w3-bright data-highlighted:bg-w3-row-hover data-highlighted:text-w3-bright data-selected:text-w3-bright pointer-coarse:min-h-11";
const EXPANSIONS: ReadonlyArray<Expansion> = ["base", "hearts-of-stone", "blood-and-wine"];
const isQuality = Schema.is(QualityChoice);
const isSource = Schema.is(ItemSource);

// Owned needs the loot file to name the save's items: until it loads the filter waits, and
// without it the filter can't apply.
type OwnedFilter = "hidden" | "loading" | "ready" | "failed";

export interface ItemBrowserProps {
  // Whether the tab is in view: the search file is asked for the first time it is.
  readonly shown: boolean;
  readonly strings: StringsFile | undefined;
  // The item view's item: its row shows as chosen.
  readonly chosen: StringId | undefined;
  readonly onChoose: (name: StringId) => void;
  readonly onShowOnMap: (names: ReadonlyArray<StringId>) => void;
}

// One list for every render, so the merged list stays cached.
const NO_ROWS: ReadonlyArray<BrowseRow> = [];
const NO_CATALOG_ROWS: ReadonlyArray<CatalogRow> = [];
const NO_ENTRIES: ReadonlyArray<CatalogEntry> = [];

// The Items tab (docs/ui.md section 6.25): the player narrows the items down, then a row opens its
// item view and Show on map draws every listed item's places.
export function ItemBrowser(props: ItemBrowserProps): ReactNode {
  const { t, i18n } = useTranslation();
  const [wanted, setWanted] = useState(props.shown);
  if (props.shown && !wanted) setWanted(true);
  const result = useOptionalDataAtom(wanted, searchAtom);
  const file = successOf(result);
  // The catalogue adds the items with no place (docs/ui.md section 6.25, Source).
  const catalog = useItemCatalog(wanted);
  const strings =
    catalog._tag === "ready" ? withCatalogStrings(props.strings, catalog.strings) : props.strings;
  const [filters, setFilters] = useAtom(itemBrowseAtom);
  // Badges and the Owned filter follow the chosen save and need the loot file to name its items;
  // the loot file also says how an item with no place is had.
  const holds = useAtomValue(shownSaveAtom, (source) => source?.snapshot?.inventory !== undefined);
  const owned = useAtomValue(ownedItemsAtom);
  const lootResult = useOptionalDataAtom(wanted, lootAtom);
  const loot = successOf(lootResult);
  const ownedFilter: OwnedFilter = !holds
    ? "hidden"
    : loot !== undefined
      ? "ready"
      : isSettledFailure(lootResult)
        ? "failed"
        : "loading";
  const [source, setSource] = useAtom(itemSourceAtom);
  const [pages, setPages] = useState(1);
  const [pagedFor, setPagedFor] = useState(filters);
  const [pagedSource, setPagedSource] = useState(source);
  // A new filter starts again at the first page.
  if (pagedFor !== filters || pagedSource !== source) {
    setPagedFor(filters);
    setPagedSource(source);
    setPages(1);
  }
  if (file === undefined) {
    return (
      <Shell>
        <p className="text-w3-body w3-type-body">
          {isSettledFailure(result) ? t("items.browse.failed") : t("items.browse.loading")}
        </p>
      </Shell>
    );
  }
  const index = loot === undefined ? undefined : nameIndex(loot.items);
  const catalogIndex = catalog._tag === "ready" ? nameIndex(catalog.catalog.items) : undefined;
  const names =
    index === undefined
      ? undefined
      : ownedNamesOf(owned, (id) => index.get(id) ?? catalogIndex?.get(id));
  const ownedOnly = filters.owned === true && names !== undefined;
  const listedMap = source === "none" ? NO_ROWS : browseRows(file, filters, strings, i18n.language);
  const mapRows = ownedOnly
    ? listedMap.filter(({ item }) => isOwned(names.get(item.nameStringId)))
    : listedMap;
  const listedAdded =
    source === "map" || catalog._tag !== "ready"
      ? NO_CATALOG_ROWS
      : catalogRows(catalog.catalog, file, filters, strings);
  const added = ownedOnly
    ? listedAdded.filter(({ entry }) => isOwned(names.get(entry.nameStringId)))
    : listedAdded;
  const rows = listRows(mapRows, added, source, filters.sort, i18n.language);
  // The full list under a checked Owned would read as the save holding everything.
  const waiting = filters.owned === true && ownedFilter === "loading";
  const shown = rows.slice(0, pages * ROWS_PER_PAGE);
  const left = rows.length - shown.length;
  const update = (patch: Partial<BrowseFilters>) => setFilters({ ...filters, ...patch });
  const tooMany = mapRows.length > MAP_ITEMS_MAX;
  const entries = catalog._tag === "ready" ? addedEntries(catalog.catalog, file) : NO_ENTRIES;
  const catalogNote =
    source === "map"
      ? undefined
      : catalog._tag === "loading"
        ? t("items.browse.catalogLoading")
        : catalog._tag === "failed"
          ? t("items.browse.catalogFailed")
          : undefined;
  return (
    <Shell>
      <Tools
        file={file}
        strings={strings}
        filters={filters}
        onChange={update}
        onReplace={setFilters}
        ownedFilter={ownedFilter}
        source={catalog._tag === "absent" ? undefined : source}
        onSource={setSource}
        extraCategories={addedCategories(entries)}
        extraSets={addedSets(entries)}
      />
      {waiting ? (
        <p className="text-w3-body w3-type-body">{t("items.ownedLoading")}</p>
      ) : (
        <>
          <div className="grid gap-1.5">
            <p className="text-w3-title w3-type-counter" aria-live="polite">
              {t("items.browse.count", {
                count: rows.length,
                formatted: formatNumber(rows.length, i18n.language),
              })}
            </p>
            {catalogNote === undefined ? null : (
              <p role="status" className={SUB}>
                {catalogNote}
              </p>
            )}
            {mapRows.length === 0 ? null : (
              <ShowOnMap
                tooMany={tooMany}
                count={mapRows.length}
                onPress={() => props.onShowOnMap(mapRows.map(({ item }) => item.nameStringId))}
              />
            )}
          </div>
          {rows.length === 0 ? (
            <p className="text-w3-body w3-type-body">{t("items.browse.none")}</p>
          ) : (
            <ul className="grid gap-0.5 [content-visibility:auto]">
              {shown.map((row) =>
                row._tag === "map" ? (
                  <li key={row.row.item.nameStringId} className="contents">
                    <Row
                      row={row.row}
                      file={file}
                      current={row.row.item.nameStringId === props.chosen}
                      owned={names?.get(row.row.item.nameStringId)}
                      onChoose={props.onChoose}
                    />
                  </li>
                ) : (
                  <li key={row.row.entry.nameStringId} className="contents">
                    <CatalogRowButton
                      row={row.row}
                      ways={
                        loot === undefined || catalog._tag !== "ready"
                          ? undefined
                          : lootWays(loot, row.row.entry.nameStringId, catalog.catalog)
                      }
                      card={cardTotal(file, row.row.entry.nameStringId)}
                      badges={ownedBadges(names?.get(row.row.entry.nameStringId), t, i18n.language)}
                      current={row.row.entry.nameStringId === props.chosen}
                      onChoose={props.onChoose}
                    />
                  </li>
                ),
              )}
            </ul>
          )}
          {left <= 0 ? null : (
            <Button
              onClick={() => setPages(pages + 1)}
              className={`${TEXT_BUTTON} min-h-10 justify-self-start`}
            >
              {t("items.browse.more", {
                count: Math.min(left, ROWS_PER_PAGE),
                formatted: formatNumber(Math.min(left, ROWS_PER_PAGE), i18n.language),
                left: formatNumber(left, i18n.language),
              })}
            </Button>
          )}
        </>
      )}
    </Shell>
  );
}

function Shell(props: { readonly children: ReactNode }): ReactNode {
  const { t } = useTranslation();
  return (
    <section
      aria-label={t("items.browse.heading")}
      className="grid content-start gap-2.5 text-w3-body w3-type-counter"
    >
      {props.children}
    </section>
  );
}

function ShowOnMap(props: {
  readonly tooMany: boolean;
  readonly count: number;
  readonly onPress: () => void;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const why = useId();
  return (
    <>
      <Button
        onClick={props.onPress}
        disabled={props.tooMany}
        focusableWhenDisabled
        aria-describedby={props.tooMany ? why : undefined}
        className={`${TEXT_BUTTON} min-h-10 justify-self-start aria-disabled:cursor-default aria-disabled:text-w3-disabled aria-disabled:hover:bg-w3-panel aria-disabled:hover:text-w3-disabled`}
      >
        {t("items.browse.showOnMap")}
      </Button>
      {props.tooMany ? (
        <p id={why} className={SUB}>
          {t("items.browse.tooMany", {
            formatted: formatNumber(props.count, i18n.language),
            max: formatNumber(MAP_ITEMS_MAX, i18n.language),
          })}
        </p>
      ) : null}
    </>
  );
}

function Row(props: {
  readonly row: BrowseRow;
  readonly file: SearchFile;
  readonly current: boolean;
  readonly owned: Owned | undefined;
  readonly onChoose: (name: StringId) => void;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const badgesId = useId();
  const { item, name } = props.row;
  const badges = ownedBadges(props.owned, t, i18n.language);
  const facts = [
    levelText(item, t, i18n.language),
    ...kindCounts(props.file, item, t, i18n.language),
  ];
  return (
    <Button
      aria-label={t("items.browse.choose", { name })}
      aria-current={props.current ? "true" : undefined}
      aria-describedby={badges.length === 0 ? undefined : badgesId}
      onClick={() => props.onChoose(item.nameStringId)}
      className={ROW_BUTTON}
    >
      <ItemIcon icon={item.icon} />
      <span className="grid min-w-0">
        <span className={`w3-type-row ${QUALITY.get(item.quality ?? 1) ?? ""}`}>{name}</span>
        <span className={SUB}>{facts.filter((fact) => fact !== "").join(" · ")}</span>
        {badges.length === 0 ? null : (
          <span id={badgesId} className="text-w3-quest w3-type-counter">
            {badges.join(" · ")}
          </span>
        )}
      </span>
    </Button>
  );
}

// The hook's own type runs too deep for the compiler with this many keys.
type T = TFunction;

const nameIndexes = new WeakMap<object, ReadonlyMap<ItemId, StringId>>();
// The loot file's items by ID, built once per file.
function nameIndex(
  items: ReadonlyArray<{ readonly id: ItemId; readonly nameStringId?: StringId | undefined }>,
): ReadonlyMap<ItemId, StringId> {
  const known = nameIndexes.get(items);
  if (known !== undefined) return known;
  const index = new Map(
    items.flatMap(({ id, nameStringId }) =>
      nameStringId === undefined ? [] : [[id, nameStringId] as const],
    ),
  );
  nameIndexes.set(items, index);
  return index;
}

// "Equipped · In inventory (3) · In stash": where the chosen save holds the item (docs/ui.md 6.25).
function ownedBadges(owned: Owned | undefined, t: T, language: string): Array<string> {
  if (owned === undefined) return [];
  return [
    ...(owned.equipped ? [t("items.equipped")] : []),
    ...(owned.carried > 0
      ? [
          t("items.inInventory", {
            count: owned.carried,
            formatted: formatNumber(owned.carried, language),
          }),
        ]
      : []),
    ...(owned.stash > 0 ? [t("items.inStash")] : []),
  ];
}

// The places of the Gwent card of that name, summed over the regions; undefined for no card.
function cardTotal(file: SearchFile, name: StringId): CardTotal | undefined {
  const found = findSources(file, name);
  if (found?.kind !== "card") return undefined;
  const totals = regionTotals(found);
  const sum = (how: keyof CardTotal) => totals.reduce((total, region) => total + region[how], 0);
  return { won: sum("won"), sold: sum("sold"), found: sum("found"), random: sum("random") };
}

// "Sold by 3 · Found in 2 · Picked at 40 · Crafted from 1": only the kinds the item has; a New
// Game+ diagram says so first, since its places are its base diagram's.
function kindCounts(file: SearchFile, item: SearchItem, t: T, language: string): Array<string> {
  const found = findSources(file, item.nameStringId);
  const totals = found === undefined ? [] : regionTotals(found);
  const sum = (how: "sold" | "found" | "picked" | "may") =>
    totals.reduce((total, region) => total + region[how], 0);
  const part = (
    key:
      | "items.browse.kind.sold"
      | "items.browse.kind.found"
      | "items.browse.kind.picked"
      | "items.browse.kind.may"
      | "items.browse.kind.crafted",
    count: number,
  ) => (count === 0 ? [] : [t(key, { formatted: formatNumber(count, language) })]);
  return [
    ...(item.ngPlusOf === undefined ? [] : [t("items.browse.kind.ngPlus")]),
    ...part("items.browse.kind.sold", sum("sold")),
    ...part("items.browse.kind.found", sum("found")),
    ...part("items.browse.kind.picked", sum("picked")),
    ...part("items.browse.kind.may", sum("may")),
    ...part("items.browse.kind.crafted", item.crafted?.length ?? 0),
  ];
}

// The atlas's own word for a rarity whose game word the data lacks.
function qualityName(quality: number, t: T): string {
  switch (quality) {
    case 2:
      return t("items.browse.qualityName.2");
    case 3:
      return t("items.browse.qualityName.3");
    case 4:
      return t("items.browse.qualityName.4");
    case 5:
      return t("items.browse.qualityName.5");
    default:
      return t("items.browse.qualityName.1");
  }
}

function schoolName(tag: ItemSetTag, t: T): string {
  switch (tag) {
    case "GryphonSet":
      return t("items.browse.school.GryphonSet");
    case "LynxSet":
      return t("items.browse.school.LynxSet");
    case "BearSet":
      return t("items.browse.school.BearSet");
    case "WolfSet":
      return t("items.browse.school.WolfSet");
    case "RedWolfSet":
      return t("items.browse.school.RedWolfSet");
    case "ViperSet":
      return t("items.browse.school.ViperSet");
    case "VampireSet":
      return t("items.browse.school.VampireSet");
    case "NetflixSet":
      return t("items.browse.school.NetflixSet");
  }
}

function expansionName(expansion: Expansion, t: T): string {
  switch (expansion) {
    case "base":
      return t("filters.expansion.base");
    case "hearts-of-stone":
      return t("filters.expansion.heartsOfStone");
    case "blood-and-wine":
      return t("filters.expansion.bloodAndWine");
  }
}

function Tools(props: {
  readonly file: SearchFile;
  readonly strings: StringsFile | undefined;
  readonly filters: BrowseFilters;
  readonly onChange: (patch: Partial<BrowseFilters>) => void;
  readonly onReplace: (next: BrowseFilters) => void;
  readonly ownedFilter: OwnedFilter;
  // Undefined when the atlas lists no catalogue: every item then has a place.
  readonly source: ItemSource | undefined;
  readonly onSource: (source: ItemSource) => void;
  readonly extraCategories: ReadonlyArray<string>;
  readonly extraSets: ReadonlyArray<ItemSetTag>;
}): ReactNode {
  const { t } = useTranslation();
  const ownedWhy = useId();
  const { file, filters, onChange } = props;
  const word = (id: StringId) => textOf(props.strings, id);
  const categories = [
    { value: ALL_CATEGORIES, label: t("items.browse.allCategories") },
    ...browseCategories(file, word, props.extraCategories).map(({ category, name }) => ({
      value: category,
      label: name ?? categoryName(category, t),
    })),
  ];
  const rarities = file.itemLabels?.rarity ?? [];
  const qualities = [
    { value: "any", label: t("items.browse.anyQuality") },
    ...rarities.map(({ quality, nameStringId }) => ({
      value: String(quality),
      label: word(nameStringId) ?? qualityName(quality, t),
    })),
  ];
  const schools = heldSets(file, props.extraSets).map((tag) => ({
    value: tag,
    label: schoolName(tag, t),
  }));
  const expansions = [
    { value: "all", label: t("items.browse.allExpansions") },
    ...EXPANSIONS.map((expansion) => ({ value: expansion, label: expansionName(expansion, t) })),
  ];
  const sorts = [
    { value: "level", label: t("items.browse.sortLevel") },
    { value: "name", label: t("items.browse.sortName") },
  ];
  return (
    <div className="grid gap-1.5">
      <div className={`${FIELD} w-full`}>
        <Input
          type="search"
          aria-label={t("items.browse.filter")}
          placeholder={t("items.browse.filterPlaceholder")}
          value={filters.text}
          onValueChange={(text) => onChange({ text })}
          className="h-10 min-w-0 flex-1 cursor-text px-2.25 text-xl text-w3-input placeholder:text-w3-input/60 hover:text-w3-bright"
        />
      </div>
      {props.source === undefined ? null : (
        <Choice
          label={t("items.browse.source")}
          value={props.source}
          options={[
            { value: "all", label: t("items.browse.sourceAll") },
            { value: "map", label: t("items.browse.sourceMap") },
            { value: "none", label: t("items.browse.sourceNone") },
          ]}
          onChange={(source) => {
            if (isSource(source)) props.onSource(source);
          }}
        />
      )}
      <div className="grid grid-cols-2 gap-1.5">
        <Choice
          label={t("items.browse.category")}
          value={filters.category}
          options={categories}
          onChange={(category) => onChange({ category })}
        />
        <Choice
          label={t("items.browse.quality")}
          value={filters.quality}
          options={qualities}
          group={
            schools.length === 0
              ? undefined
              : { label: t("items.browse.schools"), options: schools }
          }
          onChange={(quality) => {
            if (isQuality(quality)) onChange({ quality });
          }}
        />
        <Choice
          label={t("items.browse.expansion")}
          value={filters.expansion}
          options={expansions}
          onChange={(expansion) => {
            const choice = EXPANSIONS.find((each) => each === expansion);
            onChange({ expansion: choice ?? "all" });
          }}
        />
        <Choice
          label={t("items.browse.sort")}
          value={filters.sort}
          options={sorts}
          onChange={(sort) => onChange({ sort: sort === "name" ? "name" : "level" })}
        />
      </div>
      <Levels filters={filters} onReplace={props.onReplace} />
      {props.ownedFilter === "hidden" ? null : (
        <div className="grid">
          <label className={LEGEND_CHECK_ROW}>
            <GameCheckbox
              checked={filters.owned === true && props.ownedFilter !== "failed"}
              disabled={props.ownedFilter === "failed"}
              describedBy={props.ownedFilter === "failed" ? ownedWhy : undefined}
              onChange={(owned) => onChange({ owned })}
            />
            <span className={LEGEND_CHECK_LABEL}>{t("items.owned")}</span>
          </label>
          {props.ownedFilter === "failed" ? (
            <p id={ownedWhy} className={SUB}>
              {t("items.ownedFailed")}
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
}

interface Option {
  readonly value: string;
  readonly label: string;
}

function Choice(props: {
  readonly label: string;
  readonly value: string;
  readonly options: ReadonlyArray<Option>;
  readonly group?: { readonly label: string; readonly options: ReadonlyArray<Option> } | undefined;
  readonly onChange: (value: string) => void;
}): ReactNode {
  const items = [
    ...props.options,
    ...(props.group === undefined
      ? []
      : [{ type: "group" as const, label: props.group.label, items: [...props.group.options] }]),
  ];
  const option = (each: Option) => (
    <SelectItem key={each.value} value={each.value} className={OPTION}>
      <span className="flex-1">{each.label}</span>
      <CheckIcon aria-hidden="true" className="size-4 shrink-0 not-data-selected:invisible" />
    </SelectItem>
  );
  return (
    <Select
      items={items}
      value={props.value}
      onValueChange={(value) => {
        if (typeof value === "string") props.onChange(value);
      }}
    >
      <SelectLabel className="sr-only">{props.label}</SelectLabel>
      <SelectTrigger className={TRIGGER}>
        <span className="min-w-0 text-pretty">
          <SelectValue />
        </span>
        <ChevronDownIcon aria-hidden="true" className="size-4 shrink-0" />
      </SelectTrigger>
      <SelectContent align="start" sideOffset={4} className={POPUP}>
        {props.options.map(option)}
        {props.group === undefined ? null : (
          <SelectGroup>
            <SelectGroupLabel className="px-2.5 pt-2 pb-1 text-w3-title uppercase w3-type-counter">
              {props.group.label}
            </SelectGroupLabel>
            {props.group.options.map(option)}
          </SelectGroup>
        )}
      </SelectContent>
    </Select>
  );
}

function Levels(props: {
  readonly filters: BrowseFilters;
  readonly onReplace: (next: BrowseFilters) => void;
}): ReactNode {
  const { t } = useTranslation();
  const { filters } = props;
  const bound = (key: "levelFrom" | "levelTo", label: string): ReactNode => (
    <NumberInput
      value={filters[key] ?? null}
      min={LEVEL_MIN}
      max={LEVEL_MAX}
      className="min-w-0 flex-1"
      onValueChange={(value) => {
        const { [key]: _, ...rest } = filters;
        props.onReplace(value === null ? rest : { ...rest, [key]: Math.round(value) });
      }}
    >
      <NumberInputGroup className={FIELD}>
        <NumberInputControl
          aria-label={label}
          placeholder={label}
          className="h-10 w-full min-w-0 cursor-text px-2.25 text-xl text-w3-input placeholder:text-w3-input/60 hover:text-w3-bright"
        />
      </NumberInputGroup>
    </NumberInput>
  );
  return (
    <div className="flex items-center gap-1.5">
      {bound("levelFrom", t("items.browse.levelFrom"))}
      {bound("levelTo", t("items.browse.levelTo"))}
    </div>
  );
}

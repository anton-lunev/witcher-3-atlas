import { useAtom, useAtomValue } from "@effect/atom-react";
import { Atom } from "effect/reactivity";
import { OpenItem } from "./open-item.ts";
import { Button as TextButton } from "../components/ui/button.tsx";
import { Schema } from "effect";
import { type ReactNode, useDeferredValue, useId, useState } from "react";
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
  AtlasEntry,
  Expansion,
  ItemCatalogFile,
  ItemSetTag,
  LootFile,
  SearchFile,
  SearchItem,
  StringId,
  StringsFile,
} from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { isOwned, nameIndex, type Owned, ownedNamesOf } from "../saves/owned.ts";
import { useOwnedBadges } from "../saves/owned-words.ts";
import { ownedItemsAtom, shownSaveAtom, unreadPartsAtom } from "../saves/save-view.ts";
import { GearForLevel, GearTools } from "./GearForLevel.tsx";
import { MissingItem } from "../ui/ItemList.tsx";
import { StatDifference } from "./StatDifference.tsx";
import type { StatRange } from "../data/gear.ts";
import { type GearRow, placedDiagramCount } from "./gear-for-level.ts";
import { gearViewAtom, itemBrowseAtom } from "../state/preferences.ts";
import { BrowseChoice } from "../ui/BrowseChoice.tsx";
import { CheckControl } from "../ui/CheckControl.tsx";
import { COUNT_LINE, PANEL_STACK, PANEL_TOOLS, SUB_TEXT } from "../ui/classes.ts";
import { FilterField } from "../ui/FilterField.tsx";
import { NumberField } from "../ui/NumberField.tsx";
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
  heldSets,
} from "./browse.ts";
import { categoryName } from "./category-name.ts";
import { type CardTotal, CatalogFacts, BrowseRowButton } from "./browse-row.tsx";
import { AutoLevelChoice } from "./auto-level.ts";
import { expansionName, qualityName, schoolName } from "./item-words.ts";
import { type RowWords, distinctionLine, levelText, localizedNames } from "./row-label.ts";
import { type RowName, rowId, rowNames, tabRows } from "./row-names.ts";
import {
  type CatalogEntry,
  ItemSource,
  addedCategories,
  addedEntries,
  addedSets,
  itemSourceAtom,
  withCatalogStrings,
} from "./catalog-browse.ts";
import { lootWays } from "./loot-ways.ts";
import { findSources, regionTotals } from "./sources.ts";
import { usePanelAction } from "../ui/usePanelAction.ts";
import { type ItemCatalogState, useItemCatalog } from "./useItemCatalog.ts";

const EXPANSIONS: ReadonlyArray<Expansion> = ["base", "hearts-of-stone", "blood-and-wine"];
const isQuality = Schema.is(QualityChoice);
const isSource = Schema.is(ItemSource);
const isAutoLevel = Schema.is(AutoLevelChoice);

// Owned needs the loot file to name the save's items: until it loads the filter waits, and
// without it the filter can't apply.
type OwnedFilter = "hidden" | "loading" | "ready" | "failed";

export interface ItemBrowserProps {
  readonly besideView: boolean;
  // Whether the tab is in view: the search file is asked for the first time it is.
  readonly shown: boolean;
  readonly strings: StringsFile | undefined;
  readonly regions: AtlasEntry["regions"];
  // The item view's item: its row shows as chosen.
  readonly chosen: StringId | undefined;
  readonly equippedSelected: boolean;
  readonly onMissing: (() => void) | undefined;
  readonly onChoose: (name: StringId, equipped?: boolean) => void;
  readonly onOpenItem: (name: StringId) => void;
  readonly onShowOnMap: (names: ReadonlyArray<StringId>) => void;
}

const NO_ENTRIES: ReadonlyArray<CatalogEntry> = [];

const pagesAtom = Atom.make(1).pipe(Atom.keepAlive);

export function ItemBrowser(props: ItemBrowserProps): ReactNode {
  const { t } = useTranslation();
  const onChoose = usePanelAction(props.onChoose);
  const onShowOnMap = usePanelAction(props.onShowOnMap);
  const [wanted, setWanted] = useState(props.shown);
  if (props.shown && !wanted) setWanted(true);
  const result = useOptionalDataAtom(wanted, searchAtom);
  // Let React yield while mounting a page of popovers after the search index decodes.
  const file = useDeferredValue(successOf(result));
  // The catalogue adds the items with no place (docs/ui.md section 6.25, Source).
  const catalog = useDeferredValue(useItemCatalog(wanted));
  const strings =
    catalog._tag === "ready" ? withCatalogStrings(props.strings, catalog.strings) : props.strings;
  const [gear, setGear] = useAtom(gearViewAtom);
  const [filters, setFilters] = useAtom(itemBrowseAtom);
  // Badges and the Owned filter follow the chosen save and need the loot file to name its items;
  // the loot file also says how an item with no place is had.
  const holds = useAtomValue(
    shownSaveAtom,
    (source) =>
      source?.snapshot?.inventory !== undefined ||
      (source?.snapshot?.knownRecipes?.length ?? 0) > 0,
  );
  const lootResult = useOptionalDataAtom(wanted, lootAtom);
  const loot = useDeferredValue(successOf(lootResult));
  const unread = useAtomValue(unreadPartsAtom);
  const ownedFilter: OwnedFilter =
    !holds || unread.has("inventory") || unread.has("recipes")
      ? "hidden"
      : loot !== undefined
        ? "ready"
        : isSettledFailure(lootResult)
          ? "failed"
          : "loading";
  const [source, setSource] = useAtom(itemSourceAtom);
  const [pages, setPages] = useAtom(pagesAtom);
  const deferred = useDeferredValue(filters);
  if (file === undefined) {
    return (
      <Shell>
        <p className="text-w3-body w3-type-body">
          {isSettledFailure(result) ? t("items.browse.failed") : t("items.browse.loading")}
        </p>
      </Shell>
    );
  }
  const replace = (next: BrowseFilters) => {
    if (next !== filters) setPages(1);
    setFilters(next);
  };
  const entries = catalog._tag === "ready" ? addedEntries(catalog.catalog, file) : NO_ENTRIES;
  return (
    <Shell>
      <div className={PANEL_TOOLS}>
        <div className="grid grid-cols-2 gap-w3-tools">
          <TextButton
            className="aria-pressed:bg-w3-row-hover aria-pressed:text-w3-accent"
            aria-pressed={!gear}
            onClick={() => setGear(false)}
          >
            {t("items.gear.all")}
          </TextButton>
          <TextButton
            className="aria-pressed:bg-w3-row-hover aria-pressed:text-w3-accent"
            aria-pressed={gear}
            onClick={() => setGear(true)}
          >
            {t("items.gear.view")}
          </TextButton>
        </div>
        {unread.has("recipes") && <p className={SUB_TEXT}>{t("save.recipesUnknown")}</p>}
        {gear ? (
          <GearTools />
        ) : (
          <Tools
            file={file}
            strings={strings}
            filters={filters}
            onChange={(patch) => replace({ ...filters, ...patch })}
            onReplace={replace}
            ownedFilter={ownedFilter}
            source={catalog._tag === "absent" ? undefined : source}
            onSource={(next) => {
              if (next !== source) setPages(1);
              setSource(next);
            }}
            catalog={catalog._tag === "ready" ? catalog.catalog : undefined}
            extraCategories={addedCategories(entries)}
            extraSets={addedSets(entries)}
          />
        )}
      </div>
      <OpenItem value={props.onOpenItem}>
        <ItemResults
          gear={gear}
          besideView={props.besideView}
          file={file}
          catalog={catalog}
          strings={strings}
          regions={props.regions}
          filters={deferred}
          ownedFilter={ownedFilter}
          source={source}
          loot={loot}
          pages={pages}
          setPages={setPages}
          chosen={props.chosen}
          equippedSelected={props.equippedSelected}
          onMissing={catalog._tag === "loading" || !strings || !loot ? undefined : props.onMissing}
          onChoose={onChoose}
          onShowOnMap={onShowOnMap}
        />
      </OpenItem>
    </Shell>
  );
}

function ItemResults(
  props: Pick<
    ItemBrowserProps,
    | "besideView"
    | "strings"
    | "regions"
    | "chosen"
    | "equippedSelected"
    | "onMissing"
    | "onChoose"
    | "onShowOnMap"
  > & {
    readonly file: SearchFile;
    readonly gear: boolean;
    readonly catalog: ItemCatalogState;
    readonly filters: BrowseFilters;
    readonly ownedFilter: OwnedFilter;
    readonly source: ItemSource;
    readonly loot: LootFile | undefined;
    readonly pages: number;
    readonly setPages: (pages: number) => void;
  },
): ReactNode {
  const { t, i18n } = useTranslation();
  const { file, catalog, strings, filters, ownedFilter, source, loot, pages, setPages } = props;
  const owned = useAtomValue(ownedItemsAtom);
  const { badges } = useOwnedBadges();
  const index = loot === undefined ? undefined : nameIndex(loot.items);
  const catalogIndex = catalog._tag === "ready" ? nameIndex(catalog.catalog.items) : undefined;
  const ready = catalog._tag === "ready" ? catalog.catalog : undefined;
  const words: RowWords = { t, language: i18n.language, file, strings, regions: props.regions };
  const named = localizedNames(rowNames(file, ready, loot, strings), words);
  const primary = (id: StringId | undefined) =>
    id === undefined ? undefined : named.of(id).names[0];
  const chosen = primary(props.chosen);
  const names =
    index === undefined
      ? undefined
      : ownedNamesOf(owned, (id) => primary(index.get(id) ?? catalogIndex?.get(id)));
  if (props.gear)
    return (
      <GearForLevel
        chosen={props.equippedSelected ? props.chosen : chosen}
        onChoose={props.onChoose}
        equippedSelected={props.equippedSelected}
        onMissing={props.onMissing}
        words={words}
        hidden={named.hidden}
        itemOf={(id) =>
          ready?.items.find((item) => item.id === id) ?? loot?.items.find((item) => item.id === id)
        }
        renderMap={(ids) => (
          <ShowOnMap
            label={props.besideView ? t("items.gear.mapListed") : t("items.gear.map")}
            count={ids.length}
            tooMany={ids.length > MAP_ITEMS_MAX}
            onPress={() => props.onShowOnMap(ids)}
          />
        )}
        renderRow={(gear, name, stat, difference, note) => (
          <Row
            row={{ item: gear.item, name }}
            name={named.of(gear.item.nameStringId)}
            words={words}
            file={file}
            current={!props.equippedSelected && gear.item.nameStringId === chosen}
            owned={names?.get(gear.item.nameStringId)}
            onChoose={props.onChoose}
            stat={stat}
            difference={difference}
            note={note}
            gear={gear}
          />
        )}
      />
    );
  const ownedOnly = filters.owned === true && ownedFilter === "ready" && names !== undefined;
  const listed = tabRows(file, ready, loot, strings, filters, source, i18n.language);
  const rows = ownedOnly ? listed.filter((row) => isOwned(names.get(rowId(row)))) : listed;
  const mapRows = rows.flatMap((row) => (row._tag === "map" ? [row.row] : []));
  // The full list under a checked Owned would read as the save holding everything.
  const waiting = filters.owned === true && ownedFilter === "loading";
  const shown = rows.slice(0, pages * ROWS_PER_PAGE);
  const missing = chosen !== undefined && !rows.some((row) => rowId(row) === chosen);
  const left = rows.length - shown.length;
  const tooMany = mapRows.length > MAP_ITEMS_MAX;
  const catalogNote =
    source === "map"
      ? undefined
      : catalog._tag === "loading"
        ? t("items.browse.catalogLoading")
        : catalog._tag === "failed"
          ? t("items.browse.catalogFailed")
          : undefined;
  return waiting ? (
    <p className="text-w3-body w3-type-body">{t("items.ownedLoading")}</p>
  ) : (
    <>
      {missing && props.onMissing ? <MissingItem clear={props.onMissing} /> : null}
      <div className={PANEL_TOOLS}>
        <p className={COUNT_LINE} aria-live="polite">
          {t("items.browse.count", {
            count: rows.length,
            formatted: formatNumber(rows.length, i18n.language),
          })}
        </p>
        {catalogNote === undefined ? null : (
          <p role="status" className={SUB_TEXT}>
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
              <li key={row.row.item.nameStringId} className="min-w-0 odd:bg-w3-list-band">
                <Row
                  row={row.row}
                  name={named.of(row.row.item.nameStringId)}
                  words={words}
                  file={file}
                  current={row.row.item.nameStringId === chosen}
                  owned={names?.get(row.row.item.nameStringId)}
                  onChoose={props.onChoose}
                />
              </li>
            ) : (
              <li key={row.row.entry.nameStringId} className="min-w-0 odd:bg-w3-list-band">
                <BrowseRowButton
                  catalog
                  item={row.row.entry}
                  name={row.row.name}
                  rowName={named.of(row.row.entry.nameStringId)}
                  words={words}
                  badges={badges(names?.get(row.row.entry.nameStringId), row.row.entry.category)}
                  current={row.row.entry.nameStringId === chosen}
                  onChoose={props.onChoose}
                >
                  <CatalogFacts
                    row={row.row}
                    ways={
                      loot === undefined || catalog._tag !== "ready"
                        ? undefined
                        : lootWays(loot, row.row.entry.nameStringId, catalog.catalog)
                    }
                    card={cardTotal(file, row.row.entry.nameStringId)}
                    distinction={distinctionLine(
                      named.of(row.row.entry.nameStringId).distinction,
                      words,
                    )}
                  />
                </BrowseRowButton>
              </li>
            ),
          )}
        </ul>
      )}
      {left <= 0 ? null : (
        <TextButton onClick={() => setPages(pages + 1)} className="justify-self-start">
          {t("items.browse.more", {
            count: Math.min(left, ROWS_PER_PAGE),
            formatted: formatNumber(Math.min(left, ROWS_PER_PAGE), i18n.language),
            left: formatNumber(left, i18n.language),
          })}
        </TextButton>
      )}
    </>
  );
}

function Shell(props: { readonly children: ReactNode }): ReactNode {
  const { t } = useTranslation();
  return (
    <section
      aria-label={t("items.browse.heading")}
      className={`${PANEL_STACK} content-start text-w3-body w3-type-counter`}
    >
      {props.children}
    </section>
  );
}

function ShowOnMap(props: {
  readonly label?: string;
  readonly tooMany: boolean;
  readonly count: number;
  readonly onPress: () => void;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const why = useId();
  return (
    <>
      <TextButton
        onClick={props.onPress}
        disabled={props.tooMany}
        focusableWhenDisabled
        aria-describedby={props.tooMany ? why : undefined}
        className="justify-self-start"
      >
        {props.label ?? t("items.browse.showOnMap")}
      </TextButton>
      {props.tooMany ? (
        <p id={why} className={SUB_TEXT}>
          {t("items.browse.tooMany", {
            count: props.count,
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
  readonly gear?: GearRow;
  readonly stat?: string;
  readonly difference?: StatRange | undefined;
  readonly note?: string | undefined;
  readonly name: RowName;
  readonly words: RowWords;
  readonly file: SearchFile;
  readonly current: boolean;
  readonly owned: Owned | undefined;
  readonly onChoose: (name: StringId) => void;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const { item, name } = props.row;
  const badges = useOwnedBadges().badges(props.owned, item.category);
  const required = props.gear?.required;
  const facts = [
    levelText(
      required
        ? {
            level: required.min,
            levelMax: required.min === required.max ? undefined : required.max,
          }
        : item,
      t,
      i18n.language,
    ),
    props.stat ?? "",
  ]
    .filter(Boolean)
    .join(" · ");
  const sources = [
    distinctionLine(props.name.distinction, props.words),
    ...kindCounts(props.file, item, t, i18n.language, required !== undefined),
  ]
    .filter(Boolean)
    .join(" · ");
  const suffix = facts && sources ? ` · ${sources}` : sources;
  return (
    <BrowseRowButton
      item={item}
      name={name}
      rowName={props.name}
      words={props.words}
      current={props.current}
      badges={badges}
      onChoose={props.onChoose}
      gear={props.gear}
      dim={!!props.note}
    >
      <span className={SUB_TEXT}>
        {facts}
        {props.difference ? <StatDifference beside value={props.difference} /> : null}
        {suffix}
        {props.note ? <span className="block">{props.note}</span> : null}
      </span>
    </BrowseRowButton>
  );
}

// The hook's own type runs too deep for the compiler with this many keys.
type T = TFunction;

// The places of the Gwent card of that name, summed over the regions; undefined for no card.
function cardTotal(file: SearchFile, name: StringId): CardTotal | undefined {
  const found = findSources(file, name);
  if (found?.kind !== "card") return undefined;
  const totals = regionTotals(found);
  const sum = (how: keyof CardTotal) => totals.reduce((total, region) => total + region[how], 0);
  return { won: sum("won"), sold: sum("sold"), found: sum("found"), random: sum("random") };
}

function kindCounts(
  file: SearchFile,
  item: SearchItem,
  t: T,
  language: string,
  gear: boolean,
): Array<string> {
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
  ) => (count === 0 ? [] : [t(key, { count, formatted: formatNumber(count, language) })]);
  return [
    ...(item.ngPlusOf === undefined ? [] : [t("items.browse.kind.ngPlus")]),
    ...part("items.browse.kind.sold", sum("sold")),
    ...part("items.browse.kind.found", sum("found")),
    ...part("items.browse.kind.picked", gear ? 0 : sum("picked")),
    ...part("items.browse.kind.may", gear ? 0 : sum("may")),
    ...part(
      "items.browse.kind.crafted",
      gear ? placedDiagramCount(file.items, item) : (item.crafted?.length ?? 0),
    ),
  ];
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
  readonly catalog: ItemCatalogFile | undefined;
  readonly extraCategories: ReadonlyArray<string>;
  readonly extraSets: ReadonlyArray<ItemSetTag>;
}): ReactNode {
  const { t } = useTranslation();
  const ownedWhy = useId();
  const { file, filters, onChange } = props;
  const word = (id: StringId) => textOf(props.strings, id);
  const categories = [
    { value: ALL_CATEGORIES, label: t("items.browse.allCategories") },
    ...browseCategories(file, word, props.extraCategories, props.catalog).map(
      ({ category, name }) => ({
        value: category,
        label: name ?? categoryName(category, t),
      }),
    ),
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
    <div className={`${PANEL_TOOLS} grid-cols-1`}>
      <FilterField
        label={t("items.browse.filter")}
        placeholder={t("items.browse.filterPlaceholder")}
        value={filters.text}
        onValueChange={(text) => onChange({ text })}
        className="w-full"
      />
      {props.source === undefined ? null : (
        <BrowseChoice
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
      <BrowseChoice
        label={t("items.browse.autoLevel")}
        value={filters.autoLevel ?? "all"}
        options={[
          { value: "all", label: t("items.browse.autoLevelAll") },
          { value: "only", label: t("items.browse.autoLevelOnly") },
          { value: "fixed", label: t("items.browse.autoLevelFixed") },
        ]}
        onChange={(choice) => {
          const { autoLevel: _, ...rest } = filters;
          props.onReplace(isAutoLevel(choice) ? { ...rest, autoLevel: choice } : rest);
        }}
      />
      <div className="grid grid-cols-2 gap-w3-tools">
        <BrowseChoice
          label={t("items.browse.category")}
          value={filters.category}
          options={categories}
          onChange={(category) => onChange({ category })}
        />
        <BrowseChoice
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
        <BrowseChoice
          label={t("items.browse.expansion")}
          value={filters.expansion}
          options={expansions}
          onChange={(expansion) => {
            const choice = EXPANSIONS.find((each) => each === expansion);
            onChange({ expansion: choice ?? "all" });
          }}
        />
        <BrowseChoice
          label={t("items.browse.sort")}
          value={filters.sort}
          options={sorts}
          onChange={(sort) => onChange({ sort: sort === "name" ? "name" : "level" })}
        />
      </div>
      <Levels filters={filters} onReplace={props.onReplace} />
      {props.ownedFilter === "hidden" ? null : (
        <div className="grid">
          <CheckControl
            variant="legend"
            text={t("items.owned")}
            checked={filters.owned === true && props.ownedFilter !== "failed"}
            disabled={props.ownedFilter === "failed"}
            describedBy={props.ownedFilter === "failed" ? ownedWhy : undefined}
            onChange={(owned) => onChange({ owned })}
          />
          {props.ownedFilter === "failed" ? (
            <p id={ownedWhy} className={SUB_TEXT}>
              {t("items.ownedFailed")}
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
}

function withBound(
  filters: BrowseFilters,
  key: "levelFrom" | "levelTo",
  value: number | null,
): BrowseFilters {
  const { [key]: _, ...rest } = filters;
  return value === null ? rest : { ...rest, [key]: Math.round(value) };
}

function Levels(props: {
  readonly filters: BrowseFilters;
  readonly onReplace: (next: BrowseFilters) => void;
}): ReactNode {
  const { t } = useTranslation();
  const { filters } = props;
  const bound = (key: "levelFrom" | "levelTo", label: string): ReactNode => (
    <NumberField
      label={label}
      caption={label}
      value={filters[key] ?? null}
      min={LEVEL_MIN}
      max={LEVEL_MAX}
      className="min-w-0 flex-1"
      onValueChange={(value) => props.onReplace(withBound(filters, key, value))}
    />
  );
  return (
    <div className="flex items-center gap-w3-tools">
      {bound("levelFrom", t("items.browse.levelFrom"))}
      {bound("levelTo", t("items.browse.levelTo"))}
    </div>
  );
}

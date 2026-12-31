import { isDismissKey } from "../shortcuts/escape.ts";
import { RegistryContext, useAtomSet, useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import {
  Autocomplete,
  AutocompleteContent,
  AutocompleteEmpty,
  AutocompleteGroup,
  AutocompleteGroupLabel,
  AutocompleteInput,
  AutocompleteItem,
  AutocompleteList,
  createAutocompleteController,
  type ListData,
} from "@ui-sdk/react/autocomplete";
import {
  type ComponentProps,
  type ReactNode,
  type Ref,
  use,
  useDeferredValue,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import { Effect, Exit } from "effect";
import { memoize } from "effect/Function";
import { Atom, AtomRegistry } from "effect/reactivity";
import { useTranslation } from "react-i18next";
import {
  activeLocaleAtom,
  featuresAtom,
  questsAtom,
  entryAtom,
  isSettledFailure,
  legendAtom,
  pinSymbolsAtom,
  searchAtom,
  stringsAtom,
  successOf,
  useDataAtom,
  useOptionalDataAtom,
} from "../data/atlas-data.ts";
import type { ArtFiles, PinSymbolsFile, RegionId, SavePart, StringId } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import type { Owned } from "../saves/owned.ts";
import { MONSTER_SYMBOL } from "../monsters/symbol.ts";
import { browserIndex, useMatches, type BrowserIndex } from "../search/client.ts";
import {
  EXPANDED_LIMIT,
  GROUP_PREVIEW,
  type ItemTarget,
  type MonsterTarget,
  labelOf,
  type SearchGroup,
  type SearchIcon,
  type SearchRow,
  SEARCH_GROUPS,
  type SearchTarget,
} from "../search/types.ts";
import { itemParam, parseRegionSearch } from "../state/url.ts";
import { leftTabAtom, panelOpenAtom, pickedHerbsAtom } from "../state/preferences.ts";
import { artFile, usePixelRatio } from "./gameUi.tsx";
import { cancelIntent, onIntent, queueIntent } from "../data/prefetch.ts";
import { prepareItem, prepareMonster, prepareRegion } from "./prepare.ts";
import { QUALITY } from "./item-quality.ts";
import { listLine, listRow } from "./ListRow.tsx";

type SearchSupport = typeof import("./search-support.ts");
let loadedSearchSupport: SearchSupport | undefined;
let searchModulePromise: Promise<SearchSupport | null> | undefined;
function loadSearchSupport(): Promise<SearchSupport | null> {
  return (searchModulePromise ??= import("./search-support.ts").then(
    (mod) => {
      loadedSearchSupport = mod;
      return mod;
    },
    () => null,
  ));
}

const EMPTY_OWNED: ReadonlyMap<StringId, Owned> = new Map();
const EMPTY_OWNED_ATOM = Atom.make(EMPTY_OWNED);
const EMPTY_UNREAD: ReadonlySet<SavePart> = new Set();
const EMPTY_UNREAD_ATOM = Atom.make(EMPTY_UNREAD);

const symbolFilesById = memoize(
  (file: PinSymbolsFile): ReadonlyMap<string, ArtFiles> =>
    new Map(file.symbols.map((symbol) => [symbol.id, symbol.legend.files])),
);

const RESULT_ROW = listLine({ kind: "result" });
const RESULT_OPTION = listRow({ kind: "result" });
const RESULT_MORE = listRow({ kind: "result", variant: "more" });
const RESULT_LIMIT = `${RESULT_ROW} cursor-default`;
const RESULT_STATUS = `${RESULT_ROW} absolute inset-x-0 top-full z-1 w3-glass empty:hidden`;
// Wrapped descriptions give rows different heights. Keep the frame below a whole option
// without changing the scroll position when the keyboard moves the highlight.
function fitResults(list: HTMLElement | null) {
  if (list === null) return;
  const measure = () => {
    const style = getComputedStyle(list);
    const limit = parseFloat(style.maxHeight);
    const edge = parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
    const start =
      list.getBoundingClientRect().top + parseFloat(style.borderTopWidth) - list.scrollTop;
    let height = 0;
    for (const row of list.querySelectorAll("[data-result-id]")) {
      const bottom = row.getBoundingClientRect().bottom - start + edge;
      if (bottom > limit) break;
      height = bottom;
    }
    list.style.height = height > 0 ? `${height}px` : "";
  };
  const observer = new ResizeObserver(measure);
  observer.observe(list);
  if (list.firstElementChild) observer.observe(list.firstElementChild);
  window.addEventListener("resize", measure);
  return () => {
    observer.disconnect();
    window.removeEventListener("resize", measure);
  };
}

const MORE = "more:";
const LIMIT = "limit:";
// docs/ui.md section 6.4: the zoom a result in another region opens at, in metres per CSS pixel.
const RESULT_RESOLUTION = 0.5;

const GROUP_NAMES = {
  places: "search.groups.places",
  quests: "search.groups.quests",
  people: "search.groups.people",
  items: "search.groups.items",
  cards: "search.groups.cards",
  monsters: "search.groups.monsters",
} as const satisfies Record<SearchGroup, string>;

const MORE_LABELS = {
  places: "search.more.places",
  quests: "search.more.quests",
  people: "search.more.people",
  items: "search.more.items",
  cards: "search.more.cards",
  monsters: "search.more.monsters",
} as const satisfies Record<SearchGroup, string>;

function SearchInput(
  props: Omit<ComponentProps<typeof AutocompleteInput>, "className">,
): ReactNode {
  const { t } = useTranslation();
  return (
    <div className="flex w3-frame-input w3-sel-map">
      <AutocompleteInput
        aria-label={t("search.label")}
        name="search"
        placeholder={t("search.placeholder")}
        className="h-12.5 min-w-0 flex-1 cursor-text w3-control px-2 text-w3-field transition-colors ease-out placeholder:text-w3-muted"
        {...props}
      />
    </div>
  );
}

export function SearchField(props: {
  readonly value: string;
  readonly readOnly: boolean;
}): ReactNode {
  return (
    <Autocomplete defaultValue={props.value} readOnly={props.readOnly}>
      <SearchInput />
    </Autocomplete>
  );
}

function iconSrc(
  icon: SearchIcon,
  symbols: ReadonlyMap<string, ArtFiles> | undefined,
  ratio: number,
): string | undefined {
  if (icon.kind === "item" || icon.kind === "card") return icon.file;
  if (icon.kind === "monster" && icon.file !== undefined) return icon.file;
  if (icon.kind !== "pin" && icon.kind !== "monster") return undefined;
  const file = symbols?.get(icon.kind === "pin" ? icon.pinType : MONSTER_SYMBOL);
  return file === undefined ? undefined : artFile(file, ratio);
}

function ResultIcon(props: { readonly src: string | undefined }): ReactNode {
  if (props.src === undefined) {
    return <span aria-hidden="true" className="size-8 shrink-0" />;
  }
  return (
    <img
      alt=""
      aria-hidden="true"
      src={`${import.meta.env.BASE_URL}${props.src}`}
      loading="lazy"
      decoding="async"
      width={32}
      height={32}
      className="size-8 shrink-0 object-contain"
    />
  );
}

function ResultRow(props: {
  readonly row: SearchRow;
  readonly owned?: string | undefined;
  readonly iconSrc: string | undefined;
}): ReactNode {
  const { row } = props;
  const quality = row.icon.kind === "item" ? QUALITY.get(row.icon.quality ?? 1) : undefined;
  return (
    <span className="flex items-center gap-2.5">
      <ResultIcon src={props.iconSrc} />
      <span className="flex min-w-0 flex-col">
        <span className={quality}>{row.name}</span>
        <span className="w3-type-counter text-w3-sub">{row.detail}</span>
        {props.owned && <span className="w3-type-counter text-w3-quest">{props.owned}</span>}
      </span>
    </span>
  );
}

// For /design: the list portals into the sample's own box, and its one row shows the highlight
// that typing would give it.
export function SearchListSample(props: { readonly text: string }): ReactNode {
  const { t } = useTranslation();
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const row: SearchRow = {
    key: "sample",
    name: props.text,
    detail: t("search.map"),
    icon: { kind: "region" },
    target: { kind: "region", region: "sample" as RegionId },
  };
  return (
    <div ref={setBox} className="relative">
      <Autocomplete
        open
        defaultValue={props.text}
        items={[{ value: "sample", label: props.text }]}
        filter={false}
        readOnly
      >
        <SearchInput />
        {box === null ? null : (
          <AutocompleteContent
            container={box}
            sideOffset={0}
            collisionPadding={0}
            className="w-(--anchor-width)"
          >
            <AutocompleteList aria-label={t("search.results")}>
              <AutocompleteItem
                value="sample"
                label={props.text}
                aria-label={labelOf(row)}
                className={`${RESULT_OPTION} after:visible`}
              >
                <ResultRow row={row} iconSrc={undefined} />
              </AutocompleteItem>
            </AutocompleteList>
          </AutocompleteContent>
        )}
      </Autocomplete>
    </div>
  );
}

export function SearchBox({
  region,
  onChoose,
  onItem,
  onMonster,
  onChosen,
  ref,
  keyShortcuts,
}: {
  // The page's region: its results go to `onChoose`, the others open their region.
  readonly region?: RegionId | undefined;
  readonly onChoose?: ((target: SearchTarget) => void) | undefined;
  // An item with a source in the page's region; one without opens the region with the most.
  readonly onItem?: ((name: StringId) => void) | undefined;
  readonly onMonster?: ((id: MonsterTarget["monster"]["entry"]) => void) | undefined;
  // Any result chosen, in this region or another.
  readonly onChosen?: (() => void) | undefined;
  readonly ref?: Ref<HTMLInputElement> | undefined;
  readonly keyShortcuts?: string | undefined;
}): ReactNode {
  const { i18n, t } = useTranslation();
  const navigate = useNavigate();
  const setLeftTab = useAtomSet(leftTabAtom);
  const setPanelOpen = useAtomSet(panelOpenAtom);
  const setPickedHerbs = useAtomSet(pickedHerbsAtom);
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [statusDismissed, setStatusDismissed] = useState(false);
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState<ReadonlyArray<SearchGroup>>([]);
  // The index loads on the field's first use, never with the page (docs/ui.md section 6.4).
  const [wanted, setWanted] = useState(false);
  const [searchSupport, setSearchSupport] = useState<SearchSupport | null | undefined>(
    () => loadedSearchSupport,
  );
  useEffect(() => {
    if (!wanted || searchSupport !== undefined) return;
    let active = true;
    void loadSearchSupport().then((mod) => {
      if (active) setSearchSupport(mod);
    });
    return () => {
      active = false;
    };
  }, [wanted, searchSupport]);
  const [controller] = useState(createAutocompleteController);
  const highlighted = useRef<string | null>(null);
  const selectedItem = useRef<string>(undefined);
  const registry = use(RegistryContext);
  const ratio = usePixelRatio();
  const fileResult = useOptionalDataAtom(wanted, searchAtom);
  const strings = successOf(useDataAtom(stringsAtom(useAtomValue(activeLocaleAtom))));
  const legend = successOf(useOptionalDataAtom(wanted, legendAtom));
  const symbolsFile = successOf(useOptionalDataAtom(wanted, pinSymbolsAtom));
  const symbolFiles = symbolsFile === undefined ? undefined : symbolFilesById(symbolsFile);
  const entry = successOf(useDataAtom(entryAtom));
  const file = successOf(fileResult);
  const index =
    file === undefined || searchSupport == null
      ? undefined
      : browserIndex(
          { file, strings, legend, entry, language: i18n.language },
          searchSupport.buildIndex,
        );
  const typed = query.trim() !== "";
  const matched = useMatches(index, deferredQuery, region);
  const results = (matched ?? []).map(
    ([group, rows, total]) => [group, t(GROUP_NAMES[group]), rows, total] as const,
  );
  const moreLabel = (group: SearchGroup, total: number) =>
    t(MORE_LABELS[group], { formatted: formatNumber(total, i18n.resolvedLanguage) });
  const itemsOpen = open && results.some(([group]) => group === "items");
  const owned = useAtomValue(
    itemsOpen && searchSupport != null ? searchSupport.ownedNamesAtom : EMPTY_OWNED_ATOM,
  );
  const unread = useAtomValue(
    itemsOpen && searchSupport != null ? searchSupport.unreadPartsAtom : EMPTY_UNREAD_ATOM,
  );
  const badges = searchSupport?.ownedBadges(unread, t, i18n.language);
  const groups = results.map(([group, label, rows, total]) => {
    const all = expanded.includes(group) || rows.length <= GROUP_PREVIEW;
    const shownCount = all ? Math.min(rows.length, EXPANDED_LIMIT) : GROUP_PREVIEW;
    const more = !all
      ? { value: `${MORE}${group}`, label: moreLabel(group, total), disabled: false }
      : total > EXPANDED_LIMIT
        ? {
            value: `${LIMIT}${group}`,
            label: t("search.limited", {
              shown: formatNumber(EXPANDED_LIMIT, i18n.resolvedLanguage),
              total: formatNumber(total, i18n.resolvedLanguage),
            }),
            disabled: true,
          }
        : undefined;
    const shownSlice = rows.slice(0, shownCount).map((row) => ({
      row,
      optionLabel: labelOf(row),
      mark:
        group === "items" && row.target.kind === "item"
          ? badges?.line(owned.get(row.target.name), file?.items[row.target.item]?.category)
          : undefined,
      iconSrc: iconSrc(row.icon, symbolFiles, ratio),
    }));
    return { group, label, rows: shownSlice, more };
  });
  const items: ListData = groups.map(({ label, rows, more }) => ({
    type: "group" as const,
    label,
    items: [
      ...rows.map(({ row, optionLabel }) => ({ value: row.key, label: optionLabel })),
      ...(more === undefined ? [] : [more]),
    ],
  }));
  const shownRows = groups.flatMap(({ rows }) => rows.map(({ row }) => row));
  // Enter can arrive before the deferred query or its worker results. Only that query may use it.
  const answered = query === deferredQuery && matched !== undefined;
  const enterWaits = useRef(false);
  const chooseWaiting = useEffectEvent(() => {
    if (!enterWaits.current) return;
    enterWaits.current = false;
    const first = shownRows[0];
    if (first !== undefined) choose(first);
  });
  useEffect(() => {
    if (answered) chooseWaiting();
  }, [answered]);
  // What the lists reach: a group's rows past the limit are only counted in its note.
  const count = results.reduce((sum, [, , rows]) => sum + Math.min(rows.length, EXPANDED_LIMIT), 0);
  const shown = open && groups.length > 0 && typed;
  // A settled file with no search entry is an old extract: say so, not "Nothing found".
  const status =
    !typed || statusDismissed || query !== deferredQuery
      ? null
      : matched !== undefined
        ? t("search.noResults")
        : fileResult._tag === "Success" && file === undefined
          ? t("search.unavailable")
          : searchSupport === null || isSettledFailure(fileResult)
            ? t("search.failed")
            : t("search.loading");

  function go(target: SearchTarget): void {
    if (target.region === region && onChoose !== undefined) {
      onChoose(target);
      return;
    }
    const params = { region: target.region };
    if (target.kind === "quest") {
      setLeftTab("quests");
      setPanelOpen(true);
      void navigate({
        to: "/$region",
        params,
        search: parseRegionSearch({ quest: target.quest.id }),
      });
      return;
    }
    if (target.kind === "region") {
      void navigate({ to: "/$region", params, search: parseRegionSearch({}) });
      return;
    }
    const { spot } = target;
    if (spot._tag === "Herb") {
      setPickedHerbs((picked) => (picked.includes(spot.item) ? picked : [...picked, spot.item]));
    }
    void navigate({
      to: "/$region",
      params,
      search: parseRegionSearch({
        sel: spot.sel,
        floor: spot.floor,
        ...(spot.x === undefined || spot.y === undefined
          ? {}
          : { x: spot.x, y: spot.y, res: RESULT_RESOLUTION }),
      }),
    });
  }

  // The page's region when it has a source of the item, else the region with the most; an item
  // only a craft gives stays on the page, and from the world view goes where its diagrams are, else
  // to the first region (docs/ui.md section 6.22).
  function itemRegion(target: ItemTarget, loaded: BrowserIndex): RegionId | undefined {
    const sources = loadedSearchSupport;
    if (sources === undefined) return region;
    const { file: searched } = loaded;
    const found = sources.findSources(searched, target.name);
    const totals = found === undefined ? [] : sources.regionTotals(found);
    const here = region === undefined ? -1 : searched.regions.indexOf(region);
    const busiest = sources.busiestRegion(totals);
    const home = found === undefined ? undefined : sources.itemHome(searched, found);
    return totals.some((total) => total.region === here)
      ? region
      : busiest !== undefined
        ? searched.regions[busiest]
        : (region ?? searched.regions[home ?? 0]);
  }

  function monsterRegion({ monster }: MonsterTarget, { file }: BrowserIndex): RegionId | undefined {
    const spawns = monster.spawns.filter(({ count }) => count > 0);
    const here = spawns.some((each) => file.regions[each.region] === region);
    const busiest = spawns.toSorted((a, b) => b.count - a.count)[0];
    return here || busiest === undefined
      ? (region ?? file.regions[0])
      : file.regions[busiest.region];
  }

  function prepare({ target }: SearchRow): void {
    if (index === undefined) return;
    let goal: RegionId | undefined;
    if (target.kind === "item") {
      prepareItem(registry);
      goal = itemRegion(target, index);
    } else if (target.kind === "monster") {
      prepareMonster(registry);
      goal = monsterRegion(target, index);
    } else {
      goal = target.region;
      if (target.kind === "quest") registry.get(questsAtom(goal));
      if (target.kind === "spot") registry.get(featuresAtom(goal));
    }
    if (goal !== undefined && goal !== region) prepareRegion(registry, goal);
  }

  function openItem(target: ItemTarget, loaded: BrowserIndex): void {
    const goal = itemRegion(target, loaded);
    if (goal === undefined) return;
    if (goal === region && onItem !== undefined) {
      onItem(target.name);
      return;
    }
    void navigate({
      to: "/$region",
      params: { region: goal },
      search: parseRegionSearch({ item: itemParam(target.name) }),
    });
  }

  function choose(row: SearchRow, loaded: BrowserIndex | undefined = index): void {
    setQuery(row.name);
    setOpen(false);
    onChosen?.();
    if (row.target.kind === "item") {
      if (loaded !== undefined) openItem(row.target, loaded);
      return;
    }
    if (row.target.kind === "monster") {
      if (loaded === undefined) return;
      const { monster } = row.target;
      const goal = monsterRegion(row.target, loaded);
      if (goal === undefined) return;
      if (goal === region && onMonster !== undefined) onMonster(monster.entry);
      else
        void navigate({
          to: "/$region",
          params: { region: goal },
          search: parseRegionSearch({ monster: monster.entry }),
        });
      return;
    }
    go(row.target);
  }

  // Show all changes the list in place and keeps it open; the first row it adds takes the
  // highlight, which autoHighlight would send back to the top of the list.
  function expand(value: string): boolean {
    if (!value.startsWith(MORE)) return false;
    const group = groups.find((each) => `${MORE}${each.group}` === value)?.group;
    if (group === undefined) return true;
    const added = results.find(([each]) => each === group)?.[2][GROUP_PREVIEW];
    setExpanded((groups) => [...groups, group]);
    setOpen(true);
    if (added !== undefined) requestAnimationFrame(() => controller.highlight(added.key));
    return true;
  }

  async function loadIndex(): Promise<BrowserIndex | undefined> {
    const read = Effect.all([
      AtomRegistry.getResult(registry, searchAtom),
      Effect.orElseSucceed(AtomRegistry.getResult(registry, legendAtom), () => undefined),
    ]);
    const [exit, support] = await Promise.all([Effect.runPromiseExit(read), loadSearchSupport()]);
    if (Exit.isFailure(exit) || support === null) return undefined;
    const [loaded, loadedLegend] = exit.value;
    return loaded === undefined
      ? undefined
      : browserIndex(
          { file: loaded, strings, legend: loadedLegend, entry, language: i18n.language },
          support.buildIndex,
        );
  }

  // An agent's query lists every result up to the limit: its list has no Show all to choose.
  async function agentChoice(text: string, loaded: BrowserIndex | undefined): Promise<void> {
    const choice =
      shownRows.find((row) => row.key === text || labelOf(row) === text) ??
      loaded?.find(text, region);
    const row = choice instanceof Promise ? await choice : choice;
    if (row !== undefined) {
      choose(row, loaded);
      return;
    }
    setQuery(text);
    setExpanded(SEARCH_GROUPS);
    setOpen(text.trim() !== "");
  }

  return (
    <Autocomplete
      controller={controller}
      value={query}
      open={shown}
      items={items}
      filter={false}
      autoHighlight
      loop={false}
      // The empty status already says when nothing matches.
      announcement={(change) =>
        change.type === "results" && change.count > 0
          ? t("search.resultCount", {
              count,
              formatted: formatNumber(count, i18n.resolvedLanguage),
            })
          : null
      }
      onValueChange={(text, details) => {
        setWanted(true);
        if (details.reason === "item-press" && query !== deferredQuery) {
          details.cancel();
          return;
        }
        selectedItem.current = details.item?.value;
        // Show all keeps the typed text.
        if (expand(details.item?.value ?? "")) {
          details.cancel();
          return;
        }
        // A person's press asks for the option's two-line name; the choice writes the result's own name.
        if (details.reason === "item-press" && details.source !== "agent") {
          details.cancel();
          return;
        }
        enterWaits.current = false;
        if (details.source === "agent") {
          setStatusDismissed(false);
          if (index !== undefined) void agentChoice(text, index);
          // An agent may name a result before the index has loaded, so its choice waits for it.
          else void loadIndex().then((loaded) => agentChoice(text, loaded));
          return;
        }
        setQuery(text);
        setExpanded([]);
      }}
      onHighlight={(id, details) => {
        highlighted.current = id;
        if (details.event instanceof KeyboardEvent && details.event.target instanceof Element) {
          cancelIntent();
          const row = shownRows.find((each) => each.key === id);
          if (row !== undefined)
            queueIntent(details.event.target, () => {
              if (highlighted.current === id) prepare(row);
            });
        }
      }}
      onOpenChange={(next, details) => {
        if (!next) cancelIntent();
        if (details.reason !== "item-press") {
          setOpen(next);
          // The list opens once there are results to show.
          if (next && groups.length === 0) details.cancel();
          return;
        }
        // A quick Enter must never pick the previous query's highlighted result.
        if (query !== deferredQuery) {
          details.cancel();
          return;
        }
        // UI SDK only emits a value change when the suggestion changes the field's text.
        const target = details.event?.target;
        const clicked = target instanceof Element ? target.closest("[data-result-id]") : null;
        const id =
          selectedItem.current ?? clicked?.getAttribute("data-result-id") ?? highlighted.current;
        selectedItem.current = undefined;
        if (id !== null && expand(id)) {
          details.cancel();
          return;
        }
        const row = shownRows.find(({ key }) => key === id);
        setOpen(next);
        if (row !== undefined) choose(row);
      }}
    >
      <div className="relative">
        <SearchInput
          ref={ref}
          aria-keyshortcuts={keyShortcuts}
          onFocus={() => {
            setWanted(true);
            setStatusDismissed(false);
          }}
          onBlur={() => {
            enterWaits.current = false;
            setStatusDismissed(true);
            setOpen(false);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && typed && !answered) {
              // Safari can send the confirming Enter after compositionend with keyCode 229.
              if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
              enterWaits.current = true;
              return;
            }
            if (!isDismissKey(event.nativeEvent)) return;
            enterWaits.current = false;
            if (query === "" && !shown) return;
            event.stopPropagation();
            setQuery("");
            setExpanded([]);
            setOpen(false);
          }}
        />
        {/* Outside the popup so the status is in the page before its message. */}
        <AutocompleteEmpty data-label-cover="" className={RESULT_STATUS}>
          {status}
        </AutocompleteEmpty>
      </div>
      {/* Below 64 rem the list lies over the map and its panels on the glass fill, so they do not
          read through its rows. Place names keep clear of it while it is open. */}
      <AutocompleteContent
        data-label-cover=""
        sideOffset={0}
        collisionPadding={0}
        className="w-(--anchor-width) overflow-visible bg-transparent [--list-height:var(--available-height)] lg:[--list-height:min(var(--available-height),var(--search-results-max-height,100dvh))]"
      >
        <AutocompleteList
          aria-label={t("search.results")}
          ref={fitResults}
          className="max-h-(--list-height) overflow-y-auto overscroll-contain border border-w3-control-edge w3-glass w3-scroll"
        >
          <div>
            {groups.map(({ group, label, rows, more }) => (
              <AutocompleteGroup key={group}>
                <AutocompleteGroupLabel className="px-2.5 pt-1.5 pb-0.5 w3-type-tab text-w3-sub">
                  {label}
                </AutocompleteGroupLabel>
                {rows.map(({ row, optionLabel, iconSrc, mark }) => (
                  <AutocompleteItem
                    key={row.key}
                    value={row.key}
                    data-result-id={row.key}
                    {...onIntent(() => prepare(row))}
                    label={optionLabel}
                    // The name and the detail are two lines, which the content would run together.
                    aria-label={optionLabel}
                    aria-description={mark}
                    className={RESULT_OPTION}
                  >
                    <ResultRow row={row} iconSrc={iconSrc} owned={mark} />
                  </AutocompleteItem>
                ))}
                {more === undefined ? null : (
                  <AutocompleteItem
                    value={more.value}
                    data-result-id={more.value}
                    label={more.label}
                    disabled={more.disabled}
                    className={more.disabled ? RESULT_LIMIT : RESULT_MORE}
                  >
                    {more.label}
                  </AutocompleteItem>
                )}
              </AutocompleteGroup>
            ))}
          </div>
        </AutocompleteList>
      </AutocompleteContent>
    </Autocomplete>
  );
}

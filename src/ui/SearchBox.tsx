import { RegistryContext, useAtom } from "@effect/atom-react";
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
  type ListData,
} from "@ui-sdk/react/autocomplete";
import { type ComponentProps, type ReactNode, type Ref, use, useRef, useState } from "react";
import { Effect, Exit } from "effect";
import { AtomRegistry } from "effect/reactivity";
import { useTranslation } from "react-i18next";
import {
  DEFAULT_LOCALE,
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
import type { RegionId } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import {
  buildIndex,
  GROUP_PREVIEW,
  labelOf,
  type SearchGroup,
  type SearchIcon,
  type SearchIndex,
  type SearchRow,
  SEARCH_GROUPS,
  type SearchTarget,
} from "../search/index.ts";
import { parseRegionSearch } from "../state/url.ts";
import { pickedHerbsAtom, questJournalAtom } from "../state/preferences.ts";
import { artFile, usePixelRatio } from "./gameUi.tsx";
import { QUALITY } from "./ItemList.tsx";

const RESULT_ROW = "bg-w3-row w3-type-row px-2.5 py-1 text-w3-text";
const RESULT_OPTION = `w3-sel-map ${RESULT_ROW} min-h-8.75 cursor-pointer wrap-anywhere transition-colors ease-out hover:bg-w3-row-hover hover:text-w3-bright data-[highlighted]:after:visible`;
const MORE = "more:";
// docs/ui.md section 6.4: the zoom a result in another region opens at, in metres per CSS pixel.
const RESULT_RESOLUTION = 0.5;

const GROUP_NAMES = {
  places: "search.groups.places",
  quests: "search.groups.quests",
  people: "search.groups.people",
  items: "search.groups.items",
  cards: "search.groups.cards",
} as const satisfies Record<SearchGroup, string>;

const MORE_LABELS = {
  places: "search.more.places",
  quests: "search.more.quests",
  people: "search.more.people",
  items: "search.more.items",
  cards: "search.more.cards",
} as const satisfies Record<SearchGroup, string>;

function SearchInput({
  live = false,
  end,
  ...props
}: Omit<ComponentProps<typeof AutocompleteInput>, "className"> & {
  // The live field sits over map tiles, so its placeholder is clearer (docs/ui.md section 6.4).
  readonly live?: boolean;
  readonly end?: ReactNode;
}): ReactNode {
  const { t } = useTranslation();
  return (
    <div className="flex w3-frame-input items-center w3-sel-map bg-w3-input-fill transition-colors ease-out hover:bg-w3-row-hover">
      <AutocompleteInput
        aria-label={t("search.label")}
        name="search"
        placeholder={t("search.placeholder")}
        className={`h-12.5 min-w-0 flex-1 cursor-text px-2.25 text-w3-field text-w3-input transition-colors ease-out hover:text-w3-bright ${live ? "placeholder:text-w3-input/70 hover:placeholder:text-w3-bright" : "placeholder:text-w3-input/40 hover:placeholder:text-w3-bright/70"}`}
        {...props}
      />
      {end}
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

function ResultIcon(props: { readonly icon: SearchIcon }): ReactNode {
  const ratio = usePixelRatio();
  const symbols = successOf(useDataAtom(pinSymbolsAtom));
  const { icon } = props;
  const file =
    icon.kind === "pin"
      ? symbols?.symbols.find((symbol) => symbol.id === icon.pinType)?.legend.files
      : undefined;
  const src =
    icon.kind === "item" || icon.kind === "card"
      ? icon.file
      : file === undefined
        ? undefined
        : artFile(file, ratio);
  if (src === undefined) {
    return <span aria-hidden="true" className="size-8 shrink-0" />;
  }
  return (
    <img
      alt=""
      aria-hidden="true"
      src={`${import.meta.env.BASE_URL}${src}`}
      loading="lazy"
      decoding="async"
      width={32}
      height={32}
      className="size-8 shrink-0 object-contain"
    />
  );
}

function ResultRow(props: { readonly row: SearchRow }): ReactNode {
  const { row } = props;
  const quality = row.icon.kind === "item" ? QUALITY.get(row.icon.quality ?? 1) : undefined;
  return (
    <span className="flex items-center gap-2.5">
      <ResultIcon icon={row.icon} />
      <span className="flex min-w-0 flex-col">
        <span className={quality}>{row.name}</span>
        <span className="w3-type-counter text-w3-sub">{row.detail}</span>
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
                <ResultRow row={row} />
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
  ref,
  keyShortcuts,
}: {
  // The page's region: its results go to `onChoose`, the others open their region.
  readonly region?: RegionId | undefined;
  readonly onChoose?: ((target: SearchTarget) => void) | undefined;
  readonly ref?: Ref<HTMLInputElement> | undefined;
  readonly keyShortcuts?: string | undefined;
}): ReactNode {
  const { i18n, t } = useTranslation();
  const navigate = useNavigate();
  const [, setJournalOpen] = useAtom(questJournalAtom);
  const [, setPickedHerbs] = useAtom(pickedHerbsAtom);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState<ReadonlyArray<SearchGroup>>([]);
  // The index loads on the field's first use, never with the page (docs/ui.md section 6.4).
  const [wanted, setWanted] = useState(false);
  const highlighted = useRef<string | null>(null);
  const selectedItem = useRef<string>(undefined);
  const registry = use(RegistryContext);
  const fileResult = useOptionalDataAtom(wanted, searchAtom);
  const strings = successOf(useDataAtom(stringsAtom(DEFAULT_LOCALE)));
  const legend = successOf(useOptionalDataAtom(wanted, legendAtom));
  const entry = successOf(useDataAtom(entryAtom));
  const file = successOf(fileResult);
  const index = file === undefined ? undefined : buildIndex({ file, strings, legend, entry });
  const typed = query.trim() !== "";
  const results = typed && index !== undefined ? index.search(query, region) : new Map();
  const groups = [...results].map(([group, rows]: [SearchGroup, ReadonlyArray<SearchRow>]) => {
    const all = expanded.includes(group) || rows.length <= GROUP_PREVIEW;
    return { group, rows: all ? rows : rows.slice(0, GROUP_PREVIEW), total: rows.length, all };
  });
  const moreLabel = (group: SearchGroup, total: number) =>
    t(MORE_LABELS[group], { formatted: formatNumber(total, i18n.resolvedLanguage) });
  const items: ListData = groups.map(({ group, rows, total, all }) => ({
    type: "group" as const,
    label: t(GROUP_NAMES[group]),
    items: [
      ...rows.map((row) => ({ value: row.key, label: labelOf(row) })),
      ...(all ? [] : [{ value: `${MORE}${group}`, label: moreLabel(group, total) }]),
    ],
  }));
  const shownRows = groups.flatMap(({ rows }) => rows);
  const count = [...results.values()].reduce(
    (sum: number, rows: ReadonlyArray<SearchRow>) => sum + rows.length,
    0,
  );
  const shown = open && groups.length > 0;
  const status = !typed
    ? null
    : file !== undefined || (fileResult._tag === "Success" && file === undefined)
      ? t("search.noResults")
      : isSettledFailure(fileResult)
        ? t("search.failed")
        : t("search.loading");

  function go(target: SearchTarget): void {
    if (target.region === region && onChoose !== undefined) {
      onChoose(target);
      return;
    }
    const params = { region: target.region };
    if (target.kind === "quest") {
      setJournalOpen(true);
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

  function choose(row: SearchRow): void {
    setQuery(row.name);
    setOpen(false);
    go(row.target);
  }

  function expand(value: string): boolean {
    if (!value.startsWith(MORE)) return false;
    const group = groups.find((each) => `${MORE}${each.group}` === value)?.group;
    if (group === undefined) return true;
    setExpanded((groups) => [...groups, group]);
    setOpen(true);
    return true;
  }

  // An agent names a shown row by its option's name, or by its own name when no other shown row
  // has it; the index finds the rest.
  const rowOf = (value: string, loaded: SearchIndex | undefined) => {
    const named = shownRows.filter((row) => row.name === value);
    return (
      shownRows.find((row) => row.key === value || labelOf(row) === value) ??
      (named.length === 1 ? named[0] : undefined) ??
      loaded?.find(value, region)
    );
  };

  async function loadIndex(): Promise<SearchIndex | undefined> {
    const read = Effect.all([
      AtomRegistry.getResult(registry, searchAtom),
      Effect.orElseSucceed(AtomRegistry.getResult(registry, legendAtom), () => undefined),
    ]);
    const exit = await Effect.runPromiseExit(read);
    if (Exit.isFailure(exit)) return undefined;
    const [loaded, loadedLegend] = exit.value;
    return loaded === undefined
      ? undefined
      : buildIndex({ file: loaded, strings, legend: loadedLegend, entry });
  }

  // An agent's query lists every result: its list has no Show all to choose.
  function agentChoice(text: string, loaded: SearchIndex | undefined): void {
    const row = rowOf(text, loaded);
    if (row !== undefined) {
      choose(row);
      return;
    }
    setQuery(text);
    setExpanded(SEARCH_GROUPS);
    setOpen(text.trim() !== "");
  }

  return (
    <Autocomplete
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
        if (details.source === "agent") {
          if (index !== undefined) agentChoice(text, index);
          // An agent may name a result before the index has loaded, so its choice waits for it.
          else void loadIndex().then((loaded) => agentChoice(text, loaded));
          return;
        }
        setQuery(text);
        setExpanded([]);
      }}
      onHighlight={(id) => {
        highlighted.current = id;
      }}
      onOpenChange={(next, details) => {
        if (details.reason !== "item-press") {
          setOpen(next);
          // The list opens once there are results to show.
          if (next && groups.length === 0) details.cancel();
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
        setOpen(next);
        const row = shownRows.find(({ key }) => key === id);
        if (row !== undefined) choose(row);
      }}
    >
      <div className="relative bg-w3-panel">
        <SearchInput
          ref={ref}
          live
          aria-keyshortcuts={keyShortcuts}
          onFocus={() => setWanted(true)}
          onKeyDown={(event) => {
            if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
            // The list's own Escape keeps the text and reaches the page, whose Escape clears the
            // map's selection. Here Escape clears the field, and while results show it stops there.
            if (shown) event.stopPropagation();
            setQuery("");
            setExpanded([]);
            setOpen(false);
          }}
        />
        {/* Outside the popup, so the status is in the page before its message; it lies over
            what follows the field, as the list does. */}
        <AutocompleteEmpty
          className={`${RESULT_ROW} absolute inset-x-0 top-full z-1 bg-w3-screen text-w3-sub empty:hidden`}
        >
          {status}
        </AutocompleteEmpty>
      </div>
      {/* Below 64 rem the list lies over the column's buttons on the page's fill, so they do not
          show through the translucent rows. Above a fixed map it stops at the map, but keeps three
          rows while the on-screen keyboard shrinks the visual viewport the room is measured in. */}
      <AutocompleteContent
        sideOffset={0}
        collisionPadding={0}
        className="w-(--anchor-width) overflow-visible bg-w3-screen lg:bg-transparent [--list-height:var(--available-height)] phone-map:[--list-height:max(min(var(--available-height),var(--spacing-w3-search-rows)),calc(var(--available-height)-var(--spacing-w3-phone-map)))] lg:[--list-height:min(var(--available-height),var(--search-results-max-height,100dvh))]"
      >
        <AutocompleteList
          aria-label={t("search.results")}
          className="max-h-(--list-height) overflow-y-auto bg-w3-screen"
        >
          {groups.map(({ group, rows, total, all }) => (
            <AutocompleteGroup key={group}>
              <AutocompleteGroupLabel className="bg-w3-panel-solid px-2.5 pt-1.5 pb-0.5 w3-type-tab text-w3-sub">
                {t(GROUP_NAMES[group])}
              </AutocompleteGroupLabel>
              {rows.map((row) => (
                <AutocompleteItem
                  key={row.key}
                  value={row.key}
                  data-result-id={row.key}
                  label={labelOf(row)}
                  // The name and the detail are two lines, which the content would run together.
                  aria-label={labelOf(row)}
                  className={RESULT_OPTION}
                >
                  <ResultRow row={row} />
                </AutocompleteItem>
              ))}
              {all ? null : (
                <AutocompleteItem
                  value={`${MORE}${group}`}
                  data-result-id={`${MORE}${group}`}
                  label={moreLabel(group, total)}
                  className={`${RESULT_OPTION} text-w3-title`}
                >
                  {moreLabel(group, total)}
                </AutocompleteItem>
              )}
            </AutocompleteGroup>
          ))}
        </AutocompleteList>
      </AutocompleteContent>
    </Autocomplete>
  );
}

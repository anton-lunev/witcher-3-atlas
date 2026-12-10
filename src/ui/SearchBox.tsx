import {
  Autocomplete,
  AutocompleteContent,
  AutocompleteEmpty,
  AutocompleteInput,
  AutocompleteItem,
  AutocompleteList,
} from "@ui-sdk/react/autocomplete";
import { type ComponentProps, type ReactNode, type Ref, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatNumber } from "../i18n/numbers.ts";
import { buildIndex, search, type SearchEntry } from "../search/index.ts";

const RESULT_ROW = "bg-w3-row w3-type-row px-2.5 py-1 text-w3-text";
const RESULT_OPTION = `w3-sel-map ${RESULT_ROW} min-h-8.75 cursor-pointer wrap-anywhere transition-colors ease-out hover:bg-w3-row-hover hover:text-w3-bright data-[highlighted]:after:visible`;

function SearchInput({
  className,
  ...props
}: Omit<ComponentProps<typeof AutocompleteInput>, "className"> & {
  readonly className?: string;
}): ReactNode {
  const { t } = useTranslation();
  return (
    <div className="w3-frame-input w3-sel-map bg-w3-input-fill transition-colors ease-out hover:bg-w3-row-hover">
      <AutocompleteInput
        aria-label={t("search.label")}
        name="search"
        placeholder={t("search.placeholder")}
        className={`block h-12.5 w-full min-w-0 cursor-text px-2.25 text-w3-field text-w3-input transition-colors ease-out hover:text-w3-bright placeholder:text-w3-input/40 hover:placeholder:text-w3-bright/70 ${className ?? ""}`}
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

// For /design: the list portals into the sample's own box, and its one row shows the highlight
// that typing would give it.
export function SearchListSample(props: { readonly text: string }): ReactNode {
  const { t } = useTranslation();
  const [box, setBox] = useState<HTMLDivElement | null>(null);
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
                className={`${RESULT_OPTION} after:visible`}
              >
                {props.text}
              </AutocompleteItem>
            </AutocompleteList>
          </AutocompleteContent>
        )}
      </Autocomplete>
    </div>
  );
}

export function SearchBox({
  entries,
  onChoose,
  ref,
  keyShortcuts,
}: {
  readonly entries: ReadonlyArray<SearchEntry>;
  readonly onChoose: (entry: SearchEntry) => void;
  readonly ref?: Ref<HTMLInputElement> | undefined;
  readonly keyShortcuts?: string | undefined;
}): ReactNode {
  const { i18n, t } = useTranslation();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const highlighted = useRef<string | null>(null);
  const selectedItem = useRef<string>(undefined);
  const typed = query.trim() !== "";
  const results = typed ? search(buildIndex(entries), query) : [];
  const names = new Map<string, number>();
  const counts = new Map<string, number>();
  for (const result of results) counts.set(result.text, (counts.get(result.text) ?? 0) + 1);
  const options = results.map((entry) => {
    const number = (names.get(entry.text) ?? 0) + 1;
    names.set(entry.text, number);
    const unique = (counts.get(entry.text) ?? 0) === 1;
    const label = unique
      ? entry.text
      : t("search.numbered", {
          name: entry.text,
          number: formatNumber(number, i18n.resolvedLanguage),
        });
    return { entry, value: unique ? entry.text : entry.id, label };
  });
  const shown = open && results.length > 0;
  const nothing = typed && results.length === 0;

  function choose(entry: SearchEntry): void {
    setQuery(entry.text);
    setOpen(false);
    onChoose(entry);
  }

  return (
    <Autocomplete
      value={query}
      open={shown}
      items={options}
      filter={false}
      autoHighlight
      loop={false}
      // The empty status already says when nothing matches.
      announcement={(change) =>
        change.type === "results" && change.count > 0
          ? t("search.resultCount", {
              count: change.count,
              formatted: formatNumber(change.count, i18n.resolvedLanguage),
            })
          : null
      }
      onValueChange={(text, details) => {
        selectedItem.current = details.item?.value;
        const entry =
          details.source === "agent"
            ? (options.find(({ value }) => value === text)?.entry ??
              entries.find(({ id }) => id === text))
            : undefined;
        if (entry !== undefined) choose(entry);
        else {
          setQuery(text);
          if (details.source === "agent") setOpen(text.trim() !== "");
        }
      }}
      onHighlight={(id) => {
        highlighted.current = id;
      }}
      onOpenChange={(next, details) => {
        setOpen(next);
        if (details.reason !== "item-press") return;
        // UI SDK only emits a value change when the suggestion changes the field's text.
        const target = details.event?.target;
        const clicked = target instanceof Element ? target.closest("[data-result-id]") : null;
        const id =
          selectedItem.current ?? clicked?.getAttribute("data-result-id") ?? highlighted.current;
        selectedItem.current = undefined;
        const option = options.find(({ value }) => value === id);
        if (option !== undefined) choose(option.entry);
      }}
    >
      <div className="relative bg-w3-panel [&_input]:placeholder:text-w3-input/70 [&_input]:hover:placeholder:text-w3-bright">
        <SearchInput
          ref={ref}
          aria-keyshortcuts={keyShortcuts}
          {...(nothing ? { className: "lg:pe-44" } : {})}
          onKeyDown={(event) => {
            if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
            // The list's own Escape keeps the text and reaches the page, whose Escape clears the
            // map's selection. Here Escape clears the field, and while results show it stops there.
            if (shown) event.stopPropagation();
            setQuery("");
            setOpen(false);
          }}
        />
        {/* Outside the popup, so the status is in the page before its message, and the list stays
            closed while nothing matches. From 64 rem it sits at the field's end, clear of the legend. */}
        <AutocompleteEmpty
          className={`${RESULT_ROW} z-10 w-full empty:p-0 lg:pointer-events-none lg:absolute lg:end-3 lg:top-1/2 lg:w-auto lg:-translate-y-1/2 lg:bg-transparent lg:p-0 lg:text-w3-sub`}
        >
          {typed ? t("search.noResults") : null}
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
          className="max-h-(--list-height) overflow-y-auto"
        >
          {options.map(({ entry, value, label }) => (
            <AutocompleteItem
              key={entry.id}
              value={value}
              data-result-id={value}
              label={label}
              className={RESULT_OPTION}
            >
              {label}
            </AutocompleteItem>
          ))}
        </AutocompleteList>
      </AutocompleteContent>
    </Autocomplete>
  );
}

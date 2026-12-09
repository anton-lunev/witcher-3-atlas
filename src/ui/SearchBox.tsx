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

function SearchInput(props: ComponentProps<typeof AutocompleteInput>): ReactNode {
  const { t } = useTranslation();
  return (
    <div className="w3-frame-input w3-sel-map bg-w3-input-fill transition-colors ease-out hover:bg-w3-row-hover">
      <AutocompleteInput
        aria-label={t("search.label")}
        name="search"
        placeholder={t("search.placeholder")}
        className="block h-12.5 w-full min-w-0 px-2.25 text-w3-field text-w3-input transition-colors ease-out hover:cursor-pointer hover:text-w3-bright placeholder:text-w3-input/40 hover:placeholder:text-w3-bright/70"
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
  const shown = open && results.length > 0;

  function choose(entry: SearchEntry): void {
    setQuery(entry.text);
    setOpen(false);
    onChoose(entry);
  }

  return (
    <Autocomplete
      value={query}
      open={shown}
      items={results.map((entry) => ({ value: entry.id, label: entry.text }))}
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
          details.source === "agent" ? entries.find(({ id }) => id === text) : undefined;
        if (entry !== undefined) choose(entry);
        else setQuery(text);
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
        const entry = results.find((entry) => entry.id === id);
        if (entry !== undefined) choose(entry);
      }}
    >
      <div className="relative bg-w3-panel [&_input]:placeholder:text-w3-input/70 [&_input]:hover:placeholder:text-w3-bright">
        <SearchInput
          ref={ref}
          aria-keyshortcuts={keyShortcuts}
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
            closed while nothing matches. */}
        <AutocompleteEmpty
          className={`${RESULT_ROW} z-10 w-full empty:p-0 lg:absolute lg:top-full`}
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
          {results.map((entry) => (
            <AutocompleteItem
              key={entry.id}
              value={entry.id}
              data-result-id={entry.id}
              label={entry.text}
              className={RESULT_OPTION}
            >
              {entry.text}
            </AutocompleteItem>
          ))}
        </AutocompleteList>
      </AutocompleteContent>
    </Autocomplete>
  );
}

import {
  type ComponentProps,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { Input } from "../components/ui/input.tsx";
import { buildIndex, search, type SearchEntry, type SearchIndex } from "../search/index.ts";

// The compiler caches the query and conditional index lookup together. Keep the index lazy
// and reuse it across queries for the same immutable entries array.
const indexes = new WeakMap<ReadonlyArray<SearchEntry>, SearchIndex>();

function indexFor(entries: ReadonlyArray<SearchEntry>): SearchIndex {
  const existing = indexes.get(entries);
  if (existing !== undefined) return existing;
  const index = buildIndex(entries);
  indexes.set(entries, index);
  return index;
}

/** The text input and its frame, shared with the components page. */
export function SearchField(
  props: Pick<
    ComponentProps<typeof Input>,
    | "ref"
    | "readOnly"
    | "value"
    | "onBlur"
    | "onChange"
    | "onKeyDown"
    | "aria-expanded"
    | "aria-controls"
    | "aria-activedescendant"
  >,
): ReactNode {
  const { t } = useTranslation();
  return (
    <div className="w3-frame-input w3-sel-map bg-w3-input-fill">
      <Input
        type="text"
        role="combobox"
        aria-label={t("search.label")}
        aria-autocomplete="list"
        aria-expanded={false}
        autoComplete="off"
        name="search"
        placeholder={t("search.placeholder")}
        className="h-[50px] rounded-none border-transparent px-[10px] py-0 text-[28px] text-w3-text-input transition-none placeholder:text-w3-text-input/40 focus-visible:border-transparent md:text-[28px] dark:bg-transparent"
        {...props}
      />
    </div>
  );
}

/** A result row, shared with the components page. The input owns keyboard focus. */
export function SearchOption(props: {
  readonly id?: string;
  readonly selected: boolean;
  readonly children: string;
  readonly onChoose?: () => void;
}): ReactNode {
  return (
    <li
      id={props.id}
      role="option"
      aria-selected={props.selected}
      className="w3-sel-map bg-w3-row w3-type-row min-h-[35px] cursor-pointer wrap-anywhere px-[10px] py-[4px] text-w3-text"
      onMouseDown={(event) => event.preventDefault()}
      onClick={props.onChoose}
    >
      {props.children}
    </li>
  );
}

export function SearchBox(props: {
  readonly entries: ReadonlyArray<SearchEntry>;
  readonly onChoose: (entry: SearchEntry) => void;
}): ReactNode {
  const { t } = useTranslation();
  const field = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const results = open ? search(indexFor(props.entries), query) : [];
  const activeIndex = Math.min(active, results.length - 1);
  const activeResult = results[activeIndex];
  const optionId = (entry: SearchEntry): string => `${listId}-${entry.id}`;

  useEffect(() => {
    const focusSearch = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.matches("input, textarea") || target.isContentEditable)
      )
        return;
      event.preventDefault();
      field.current?.focus();
    };
    document.addEventListener("keydown", focusSearch);
    return () => document.removeEventListener("keydown", focusSearch);
  }, []);

  function choose(entry: SearchEntry): void {
    setQuery(entry.text);
    setOpen(false);
    props.onChoose(entry);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        if (activeResult !== undefined) setActive(Math.min(activeIndex + 1, results.length - 1));
        break;
      case "ArrowUp":
        event.preventDefault();
        if (activeResult !== undefined) setActive(Math.max(activeIndex - 1, 0));
        break;
      case "Enter":
        event.preventDefault();
        if (activeResult !== undefined) choose(activeResult);
        break;
      case "Escape":
        if (query === "" && !open) break;
        event.preventDefault();
        event.stopPropagation();
        setQuery("");
        setOpen(false);
        break;
    }
  }

  return (
    <div className="relative">
      <SearchField
        ref={field}
        value={query}
        aria-expanded={activeResult !== undefined}
        aria-controls={listId}
        aria-activedescendant={activeResult === undefined ? undefined : optionId(activeResult)}
        onBlur={() => setOpen(false)}
        onChange={(event) => {
          setQuery(event.currentTarget.value);
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={handleKeyDown}
      />
      {activeResult !== undefined ? (
        <ul
          id={listId}
          role="listbox"
          aria-label={t("search.results")}
          className="absolute top-full z-10 w-full"
        >
          {results.map((entry) => (
            <SearchOption
              key={entry.id}
              id={optionId(entry)}
              selected={entry.id === activeResult.id}
              onChoose={() => choose(entry)}
            >
              {entry.text}
            </SearchOption>
          ))}
        </ul>
      ) : null}
      <p
        role="status"
        className="bg-w3-row w3-type-row absolute top-full z-10 w-full px-[10px] py-[4px] text-w3-text empty:p-0"
      >
        {open && activeResult === undefined && query.trim() !== "" ? t("search.noResults") : ""}
      </p>
    </div>
  );
}

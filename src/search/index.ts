import MiniSearch from "minisearch";
import { fold, tokenize } from "./normalize.ts";

export const SEARCH_RESULT_LIMIT = 10;

export interface SearchEntry {
  readonly id: string;
  readonly text: string;
  readonly kind: "feature" | "quest" | "herb";
  readonly aliases?: string;
}

export interface SearchIndex {
  readonly size: number;
}

interface SearchDocument extends SearchEntry {
  readonly length: number;
}

class MiniSearchIndex implements SearchIndex {
  readonly #index = new MiniSearch<SearchDocument>({
    fields: ["text", "aliases"],
    storeFields: ["text", "kind", "length"],
    tokenize: (text) => [...tokenize(text)],
    processTerm: (term) => fold(term) || null,
    searchOptions: {
      prefix: true,
      combineWith: "AND",
      fuzzy: (term) => (term.length < 4 ? false : term.length < 6 ? 1 : 2),
      weights: { fuzzy: 0.2, prefix: 0.6 },
      boost: { aliases: 0.65 },
      boostDocument: (_id, _term, stored) => {
        const length = stored?.length;
        return typeof length === "number" ? 1 + 4 / (4 + length) : 1;
      },
    },
  });

  constructor(entries: ReadonlyArray<SearchEntry>) {
    this.#index.addAll(entries.map((entry) => ({ ...entry, length: entry.text.length })));
  }

  get size(): number {
    return this.#index.documentCount;
  }

  search(query: string): ReadonlyArray<SearchEntry> {
    return this.#index
      .search(query)
      .slice(0, SEARCH_RESULT_LIMIT)
      .flatMap(({ id, text, kind }): ReadonlyArray<SearchEntry> =>
        typeof id === "string" &&
        typeof text === "string" &&
        (kind === "feature" || kind === "quest" || kind === "herb")
          ? [{ id, text, kind }]
          : [],
      );
  }
}

const built = new WeakMap<ReadonlyArray<SearchEntry>, MiniSearchIndex>();

export function buildIndex(entries: ReadonlyArray<SearchEntry>): SearchIndex {
  const existing = built.get(entries);
  if (existing !== undefined) return existing;
  const index = new MiniSearchIndex(entries);
  built.set(entries, index);
  return index;
}

export function search(index: SearchIndex, query: string): ReadonlyArray<SearchEntry> {
  return index instanceof MiniSearchIndex ? index.search(query) : [];
}

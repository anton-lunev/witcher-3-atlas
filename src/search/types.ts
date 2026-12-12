import i18next from "i18next";
import type {
  AtlasEntry,
  BestiaryArtFile,
  GwentArtFile,
  ItemIconFile,
  LegendFile,
  RegionId,
  SearchFile,
  SearchMonster,
  SearchQuest,
  SearchSpot,
  StringId,
  StringsFile,
} from "../data/schema.ts";

// docs/ui.md section 6.4: each group shows this many results until its Show all is chosen.
export const GROUP_PREVIEW = 5;
// Show all stops here and says so: a one-letter query matches nearly every row of the atlas.
export const EXPANDED_LIMIT = 200;

export const SEARCH_GROUPS = ["places", "quests", "people", "items", "cards", "monsters"] as const;
export type SearchGroup = (typeof SEARCH_GROUPS)[number];

export type SearchTarget =
  | { readonly kind: "region"; readonly region: RegionId }
  | { readonly kind: "quest"; readonly region: RegionId; readonly quest: SearchQuest }
  | { readonly kind: "spot"; readonly region: RegionId; readonly spot: SearchSpot };

// An item or card row opens its sources on the map rather than a place (docs/ui.md section 6.22).
export interface ItemTarget {
  readonly kind: "item";
  readonly item: number;
  readonly name: StringId;
}

export interface MonsterTarget {
  readonly kind: "monster";
  readonly monster: SearchMonster;
}

export type SearchIcon =
  | { readonly kind: "pin"; readonly pinType: string }
  | { readonly kind: "item"; readonly file: ItemIconFile | undefined; readonly quality?: number }
  | { readonly kind: "card"; readonly file: GwentArtFile | undefined }
  | { readonly kind: "monster"; readonly file: BestiaryArtFile | undefined }
  | { readonly kind: "region" };

export interface SearchRow {
  // Unique among all rows: the option's value.
  readonly key: string;
  readonly name: string;
  // What the row is, where it is: "Sold by Hattori · near Hierarch Square · Novigrad".
  readonly detail: string;
  readonly icon: SearchIcon;
  readonly target: SearchTarget | ItemTarget | MonsterTarget;
}

export type SearchResults = ReadonlyMap<SearchGroup, ReadonlyArray<SearchRow>>;

export type Matches = ReadonlyArray<readonly [SearchGroup, ReadonlyArray<SearchRow>, number]>;
export function matches(index: SearchIndex, text: string, region?: RegionId): Matches {
  return [...index.search(text, region)].map(
    ([group, rows]) => [group, rows.slice(0, EXPANDED_LIMIT), rows.length] as const,
  );
}

export interface SearchIndex {
  readonly size: number;
  readonly file: SearchFile;
  search(query: string, current?: RegionId): SearchResults;
  // A row by its key, for an agent that names one the list does not show.
  row(key: string): SearchRow | undefined;
  // A row an agent names by its pin id, its key, its option's name, or a name no other row has.
  find(text: string, current?: RegionId): SearchRow | undefined;
}

export interface SearchData {
  readonly file: SearchFile;
  readonly strings: StringsFile | undefined;
  readonly legend: LegendFile | undefined;
  readonly entry: AtlasEntry | undefined;
  // The interface's language, i18next's when absent; given by a component so the compiler sees it.
  readonly language?: string | undefined;
}

// The option's accessible name: what it shows, in reading order.
export const labelOf = (row: SearchRow): string =>
  i18next.t("search.rowLabel", { name: row.name, detail: row.detail });

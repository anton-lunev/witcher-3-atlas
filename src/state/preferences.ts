import { BrowserKeyValueStore } from "@effect/platform-browser";
import { Schema } from "effect";
import { Atom } from "effect/reactivity";
import { containerFilters, type ContainerFilter } from "../data/catalog.ts";
import { Expansion, ItemId, QuestId, QuestType, type RegionId } from "../data/schema.ts";
import { browserLocale, type Locale } from "../i18n/locales.ts";
import { locales } from "../i18n/settings.ts";
import { type BrowseFilters, NO_FILTERS } from "../items/browse.ts";

// `hiddenCategories` is plain strings, so a later version's extra categories still decode.
export const Filters = Schema.Struct({
  hiddenCategories: Schema.Array(Schema.String),
  pinTypeOverrides: Schema.optionalKey(Schema.Record(Schema.String, Schema.Boolean)),
  hiddenExpansions: Schema.Array(Expansion),
  hiddenQuestTypes: Schema.optionalKey(Schema.Array(QuestType)),
  hideFound: Schema.optionalKey(Schema.Boolean),
  // "Show only what my save knows" (docs/ui.md 6.24); applies only while a save is active.
  onlyKnown: Schema.optionalKey(Schema.Boolean),
  // The Monsters group, off until switched on, and the families it hides by script tag
  // (docs/ui.md 6.28).
  monsters: Schema.optionalKey(Schema.Boolean),
  hiddenFamilies: Schema.optionalKey(Schema.Array(Schema.String)),
});
export type Filters = typeof Filters.Type;

export const DEFAULT_FILTERS: Filters = { hiddenCategories: ["hidden"], hiddenExpansions: [] };

export const StoredView = Schema.Struct({
  x: Schema.Finite,
  y: Schema.Finite,
  res: Schema.Finite.check(Schema.isGreaterThan(0)),
});
export type StoredView = typeof StoredView.Type;

const runtime = Atom.runtime(BrowserKeyValueStore.layerLocalStorage);

// Each atom below reads a stored value that is not JSON, or does not decode, as its default.
export const singleKeyShortcutsAtom = Atom.kvs({
  runtime,
  key: "atlas.singleKeyShortcuts",
  schema: Schema.Boolean,
  defaultValue: () => true,
});

export const interiorsOnMapAtom = Atom.kvs({
  runtime,
  key: "atlas.interiorsOnMap",
  schema: Schema.Boolean,
  defaultValue: () => true,
});

export const overviewAtom = Atom.kvs({
  runtime,
  key: "atlas.overview",
  schema: Schema.UndefinedOr(Schema.Boolean),
  defaultValue: () => undefined,
});

export const placeNamesAtom = Atom.kvs({
  runtime,
  key: "atlas.placeNames",
  schema: Schema.Boolean,
  defaultValue: () => true,
});

// The left panel's tab, Filters, Quest journal, Gwent cards or Items, on the desktop and in the
// sheet (docs/ui.md section 9.2).
export const LeftTab = Schema.Literals([
  "filters",
  "quests",
  "gwent",
  "items",
  "bestiary",
  "guide",
]);
export type LeftTab = typeof LeftTab.Type;
export const leftTabAtom = Atom.kvs({
  runtime,
  key: "atlas.leftTab",
  schema: LeftTab,
  defaultValue: (): LeftTab => "filters",
});

// The desktop left panel: until it is first toggled, open only from 90 rem (1440 px), where it
// leaves room for the map (docs/ui.md section 9.2). The key is the legend's, which it replaced.
export const panelOpenAtom = Atom.kvs({
  runtime,
  key: "atlas.legendOpen",
  schema: Schema.Boolean,
  defaultValue: () => typeof matchMedia === "function" && matchMedia("(min-width: 90rem)").matches,
});

// The journal had its own open state before it became a tab of the left panel (2026-12-10): an
// open journal opens on that tab once, and the old key goes.
export function migrateJournalKey(storage: Pick<Storage, "getItem" | "setItem" | "removeItem">) {
  const journal = storage.getItem("atlas.questJournal");
  if (journal === null) return;
  if (journal === "true") {
    storage.setItem("atlas.leftTab", JSON.stringify("quests"));
    storage.setItem("atlas.legendOpen", "true");
  }
  storage.removeItem("atlas.questJournal");
}

export const filtersAtom = Atom.kvs({
  runtime,
  key: "atlas.filters",
  schema: Filters,
  defaultValue: () => DEFAULT_FILTERS,
});

// The catalogue's legend choices, kept like the other filters (docs/ui.md section 6.5).
export const allContainersAtom = Atom.kvs({
  runtime,
  key: "atlas.allContainers",
  schema: Schema.Boolean,
  defaultValue: () => false,
});

export const hiddenContainerKindsAtom = Atom.kvs({
  runtime,
  key: "atlas.hiddenContainerKinds",
  schema: Schema.Array(Schema.Literals(containerFilters)),
  defaultValue: (): ReadonlyArray<ContainerFilter> => [],
});

export const pickedHerbsAtom = Atom.kvs({
  runtime,
  key: "atlas.herbs",
  schema: Schema.Array(ItemId),
  defaultValue: (): ReadonlyArray<ItemId> => [],
});

export const hideLegendCountsAtom = Atom.kvs({
  runtime,
  key: "atlas.hideLegendCounts",
  schema: Schema.Boolean,
  defaultValue: () => false,
});

// Written only when the user picks a language; a locale no longer shipped reads as the browser's.
export const localeAtom = Atom.kvs({
  runtime,
  key: "atlas.locale",
  schema: Schema.Literals(locales),
  defaultValue: (): Locale => browserLocale(),
});

export const lastViewAtom = Atom.family((region: RegionId) =>
  Atom.kvs({
    runtime,
    key: `atlas.view.${region}`,
    schema: Schema.UndefinedOr(StoredView),
    defaultValue: () => undefined,
  }),
);

export const spoilersAtom = Atom.kvs({
  runtime,
  key: "atlas.spoilers",
  schema: Schema.Array(QuestId),
  defaultValue: (): ReadonlyArray<QuestId> => [],
});

export const groupPinsAtom = Atom.kvs({
  runtime,
  key: "atlas.groupPins",
  schema: Schema.Boolean,
  defaultValue: () => true,
});

export const GuideSite = Schema.Literals(["fandom", "fextralife"]);
export type GuideSite = typeof GuideSite.Type;

export const guideSitesAtom = Atom.kvs({
  runtime,
  key: "atlas.guideSites",
  schema: Schema.Array(GuideSite),
  defaultValue: (): ReadonlyArray<GuideSite> => ["fandom"],
});

// The journal's list choices (docs/ui.md §6.13). The filter text is kept for the visit only.
export const JournalView = Schema.Struct({
  order: Schema.Literals(["suggested", "title"]),
  hideDone: Schema.Boolean,
  allRegions: Schema.Boolean,
});
export type JournalView = typeof JournalView.Type;

export const journalViewAtom = Atom.kvs({
  runtime,
  key: "atlas.journalView",
  schema: JournalView,
  defaultValue: (): JournalView => ({ order: "suggested", hideDone: false, allRegions: false }),
});

// Not stored: a new visit opens every place card compact; the choice holds from card to card
// until the page is reloaded (docs/ui.md section 6.8).
export const cardExpandedAtom = Atom.make(false).pipe(Atom.keepAlive);

// Bestiary entries whose spoilers the user revealed, for this visit only (docs/ui.md section 6.28).
const NONE_REVEALED: ReadonlySet<string> = new Set<string>();
export const revealedEntriesAtom = Atom.make(NONE_REVEALED).pipe(Atom.keepAlive);

export const journalFilterAtom = Atom.make("").pipe(Atom.keepAlive);

// The Gwent cards tab's Hide owned (docs/ui.md §6.23). The filter text is kept for the visit only,
// as the journal's.
export const hideOwnedCardsAtom = Atom.kvs({
  runtime,
  key: "atlas.hideOwnedCards",
  schema: Schema.Boolean,
  defaultValue: () => false,
});

export const cardFilterAtom = Atom.make("").pipe(Atom.keepAlive);

// The Bestiary tab's filters, kept for the visit only like the Items tab's (docs/ui.md 6.29).
export interface BestiaryFilters {
  readonly query: string;
  readonly family: string;
  readonly weakness: string;
  readonly region: string;
  readonly from: number | null;
  readonly to: number | null;
  readonly knownOnly: boolean;
}
export const NO_BESTIARY_FILTERS: BestiaryFilters = {
  query: "",
  family: "all",
  weakness: "all",
  region: "all",
  from: null,
  to: null,
  knownOnly: false,
};
export const bestiaryBrowseAtom = Atom.make(NO_BESTIARY_FILTERS).pipe(Atom.keepAlive);

// The Items tab's tools, kept for the visit only (docs/ui.md section 6.25).
export const itemBrowseAtom = Atom.make<BrowseFilters>(NO_FILTERS).pipe(Atom.keepAlive);

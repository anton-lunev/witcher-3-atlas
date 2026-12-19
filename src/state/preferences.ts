import { BrowserKeyValueStore } from "@effect/platform-browser";
import { Effect, Option, Schema } from "effect";
import { KeyValueStore, toSchemaStore } from "effect/persistence/KeyValueStore";
import { Atom, AsyncResult } from "effect/reactivity";
import { containerFilters } from "../data/catalog.ts";
import { Expansion, ItemId, QuestId, QuestType, type RegionId } from "../data/schema.ts";
import { browserLocale } from "../i18n/locales.ts";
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

// Atom.kvs writes the default on its first read, so a default once read was stored as if chosen
// and a later change of default never reached that visitor. This reads as it does and writes only
// on a change.
export const preference = <S extends Schema.ConstraintCodec<unknown>>(
  key: string,
  schema: S,
  defaultValue: () => S["Type"],
): Atom.Writable<S["Type"]> => {
  const read = runtime.atom(
    Effect.flatMap(KeyValueStore, (store) => toSchemaStore(store, schema).get(key)),
  );
  const persisted = Atom.writable(
    (get) => get(read),
    (ctx, value: S["Type"]) => ctx.setSelf(AsyncResult.success(Option.some(value))),
  );
  const write = runtime.fn((value: S["Type"], get) =>
    Effect.flatMap(KeyValueStore, (store) =>
      Effect.map(toSchemaStore(store, schema).set(key, value), () => get.set(persisted, value)),
    ),
  );
  return Atom.writable(
    (get): S["Type"] => {
      get.mount(write);
      const result = get(persisted);
      return AsyncResult.isSuccess(result) && Option.isSome(result.value)
        ? result.value.value
        : defaultValue();
    },
    (ctx, value: S["Type"]) => {
      ctx.set(write, value);
      ctx.setSelf(value);
    },
  );
};

export const singleKeyShortcutsAtom = preference(
  "atlas.singleKeyShortcuts",
  Schema.Boolean,
  () => true,
);

// New keys since both went off by default (docs/ui.md 6.17, 6.5): the old ones mostly held the
// on default that Atom.kvs had stored, not a choice.
export const interiorsOnMapAtom = preference("atlas.interiorsOnMap.2", Schema.Boolean, () => false);

export const overviewAtom = preference(
  "atlas.overview",
  Schema.UndefinedOr(Schema.Boolean),
  () => undefined,
);

export const placeNamesAtom = preference("atlas.placeNames", Schema.Boolean, () => true);

export const LeftTab = Schema.Literals([
  "filters",
  "quests",
  "gwent",
  "items",
  "bestiary",
  "guide",
]);
export type LeftTab = typeof LeftTab.Type;
export const leftTabAtom = preference("atlas.leftTab", LeftTab, (): LeftTab => "filters");

// The desktop panel keeps the old legend key. Its default follows docs/ui.md section 9.2.
export const panelOpenAtom = preference(
  "atlas.legendOpen",
  Schema.Boolean,
  () => typeof matchMedia === "function" && matchMedia("(min-width: 90rem)").matches,
);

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

// Keys no setting reads any more.
const RETIRED_KEYS = ["atlas.interiorsOnMap", "atlas.groupPins"];
export function removeRetiredKeys(storage: Pick<Storage, "removeItem">) {
  for (const key of RETIRED_KEYS) storage.removeItem(key);
}

export const filtersAtom = preference("atlas.filters", Filters, () => DEFAULT_FILTERS);

// The catalogue's legend choices, kept like the other filters (docs/ui.md section 6.5).
export const allContainersAtom = preference("atlas.allContainers", Schema.Boolean, () => false);

export const hiddenContainerKindsAtom = preference(
  "atlas.hiddenContainerKinds",
  Schema.Array(Schema.Literals(containerFilters)),
  () => [],
);

export const pickedHerbsAtom = preference("atlas.herbs", Schema.Array(ItemId), () => []);

// The Filters tab's folded groups (docs/ui.md section 6.5). Herbs starts folded: its rows need a
// file of their own, loaded when the group opens.
export const collapsedFilterGroupsAtom = preference(
  "atlas.collapsedFilterGroups",
  Schema.Array(Schema.String),
  (): ReadonlyArray<string> => ["herbs"],
);

// The Filters tab's invitation to link a save, gone for good once its ✕ is pressed (docs/ui.md 6.24).
export const saveInviteDismissedAtom = preference(
  "atlas.saveInvite.dismissed",
  Schema.Boolean,
  () => false,
);

export const hideLegendCountsAtom = preference(
  "atlas.hideLegendCounts",
  Schema.Boolean,
  () => false,
);

// Written only when the user picks a language; a locale no longer shipped reads as the browser's.
export const localeAtom = preference("atlas.locale", Schema.Literals(locales), browserLocale);

export const lastViewAtom = Atom.family((region: RegionId) =>
  preference(`atlas.view.${region}`, Schema.UndefinedOr(StoredView), () => undefined),
);

export const spoilersAtom = preference("atlas.spoilers", Schema.Array(QuestId), () => []);

export const groupPinsAtom = preference("atlas.groupPins.2", Schema.Boolean, () => false);

export const GuideSite = Schema.Literals(["fandom", "fextralife"]);
export type GuideSite = typeof GuideSite.Type;

export const guideSitesAtom = preference(
  "atlas.guideSites",
  Schema.Array(GuideSite),
  (): ReadonlyArray<GuideSite> => ["fandom"],
);

// The journal's list choices (docs/ui.md §6.13). The filter text is kept for the visit only.
export const JournalView = Schema.Struct({
  order: Schema.Literals(["suggested", "title"]),
  hideDone: Schema.Boolean,
  allRegions: Schema.Boolean,
});
export type JournalView = typeof JournalView.Type;

export const journalViewAtom = preference("atlas.journalView", JournalView, (): JournalView => ({
  order: "suggested",
  hideDone: false,
  allRegions: false,
}));

// Not stored: a new visit opens every place card compact; the choice holds from card to card
// until the page is reloaded (docs/ui.md section 6.8).
export const cardExpandedAtom = Atom.make(false).pipe(Atom.keepAlive);

// Bestiary entries whose spoilers the user revealed, for this visit only (docs/ui.md section 6.28).
const NONE_REVEALED: ReadonlySet<string> = new Set<string>();
export const revealedEntriesAtom = Atom.make(NONE_REVEALED).pipe(Atom.keepAlive);

export const journalFilterAtom = Atom.make("").pipe(Atom.keepAlive);

export const hideOwnedCardsAtom = preference("atlas.hideOwnedCards", Schema.Boolean, () => false);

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
export const gearViewAtom = Atom.make(false).pipe(Atom.keepAlive);

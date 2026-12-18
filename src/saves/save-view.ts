import { BrowserKeyValueStore } from "@effect/platform-browser";
import { Schema } from "effect";
import { Atom } from "effect/reactivity";
import { bestiaryAtom, itemCatalogAtom, lootAtom, successOf } from "../data/atlas-data.ts";
import type { BestiaryId, QuestId, SavePart, StringId } from "../data/schema.ts";
import { saveEvidenceAtom } from "../state/progress-storage.ts";
import type { Filters } from "../state/preferences.ts";
import { questProgressKey } from "../state/progress-model.ts";
import { knownEntries, saveBestiaryOf } from "./bestiary.ts";
import { type Owned, nameIndex, ownedItemsOf, ownedNamesOf, shownSaveOf } from "./owned.ts";
import {
  ACTIVITY_PIN_TYPES,
  recordable,
  type SaveSource,
  type SaveState,
  unreadParts,
} from "./progress.ts";
import { saveChoiceAtom, saveSourceAtom } from "./save-store.ts";

// The chosen save while one is shown; undefined in "Manual marks only" and before any import.
export const shownSaveAtom: Atom.Atom<SaveSource | undefined> = Atom.make((get) => {
  const source = get(saveSourceAtom);
  return shownSaveOf(successOf(source), get(saveChoiceAtom));
});

export const unreadPartsAtom = Atom.map(shownSaveAtom, (source) =>
  source === undefined ? new Set<SavePart>() : unreadParts(source),
);

export const ownedItemsAtom = Atom.map(shownSaveAtom, (source) => ownedItemsOf(source?.snapshot));

const NO_NAMES: ReadonlyMap<StringId, Owned> = new Map();
export const noOwnedNamesAtom = Atom.make(NO_NAMES);

const NO_RECIPES: ReadonlySet<StringId> = new Set();
export const noRecipesAtom = Atom.make(NO_RECIPES);

// Until the saved recipes have names, fitting diagram pins could move the map to a learned one.
export const learnedRecipesAtom: Atom.Atom<ReadonlySet<StringId> | undefined> = Atom.make((get) => {
  if (get(saveChoiceAtom).mode === "manual") return NO_RECIPES;
  const source = get(saveSourceAtom);
  if (source._tag === "Initial") return undefined;
  const recipes = successOf(source)?.snapshot?.knownRecipes;
  if (!recipes?.length) return NO_RECIPES;
  const loot = get(lootAtom);
  if (loot._tag === "Initial") return undefined;
  const names = nameIndex(successOf(loot)?.items ?? []);
  const catalog = recipes.some((id) => !names.has(id)) ? get(itemCatalogAtom) : undefined;
  if (catalog?._tag === "Initial") return undefined;
  const other = catalog && nameIndex(successOf(catalog)?.items ?? []);
  return new Set(recipes.flatMap((id) => names.get(id) ?? other?.get(id) ?? []));
});

// Crafted gear can be absent from loot. Only ask for the catalogue if a saved ID needs it.
export const ownedNamesAtom: Atom.Atom<ReadonlyMap<StringId, Owned>> = Atom.make((get) => {
  const owned = get(ownedItemsAtom);
  if (owned.size === 0) return NO_NAMES;
  const loot = get(lootAtom);
  if (loot._tag === "Initial") return NO_NAMES;
  const names = nameIndex(successOf(loot)?.items ?? []);
  const catalog = [...owned.keys()].some((id) => !names.has(id))
    ? successOf(get(itemCatalogAtom))
    : undefined;
  const other = catalog && nameIndex(catalog.items);
  return ownedNamesOf(owned, (id) => names.get(id) ?? other?.get(id));
});

// The shown save's unlocked journal GUIDs and player level; undefined with no save.
export const saveBestiaryAtom = Atom.map(shownSaveAtom, (source) =>
  saveBestiaryOf(source?.snapshot),
);

// The bestiary entries the shown save knows, for the card's line and the Bestiary tab's "known in
// my save" filter (docs/ui.md 6.28); undefined with no save, empty until the bestiary file loads.
export const knownBestiaryAtom: Atom.Atom<ReadonlySet<BestiaryId> | undefined> = Atom.make(
  (get) => {
    const save = get(saveBestiaryAtom);
    return save?.unlocked === undefined
      ? undefined
      : knownEntries(save.unlocked, successOf(get(bestiaryAtom)));
  },
);

// Stored, so a following view comes back after a reload (save-sync plan, Rulings).
export const followPlayerAtom = Atom.kvs({
  runtime: Atom.runtime(BrowserKeyValueStore.layerLocalStorage),
  key: "atlas.followPlayer",
  schema: Schema.Boolean,
  defaultValue: () => false,
});

const never = (): boolean => false;

// True where the active save decides what shows (docs/ui.md 6.24, Card and rows).
export const saveDecidesAtom: Atom.Atom<(key: string) => boolean> = Atom.make((get) => {
  const source = get(shownSaveAtom);
  return source === undefined ? never : recordable(source, get(saveEvidenceAtom));
});

// True where a save is shown but cannot record the key, so the manual mark decides (D1).
export const saveSkipsAtom: Atom.Atom<(key: string) => boolean> = Atom.make((get) => {
  const source = get(shownSaveAtom);
  if (source === undefined) return never;
  const records = recordable(source, get(saveEvidenceAtom));
  return (key: string) => !records(key);
});

export type SaveStateWord =
  | "progress.done"
  | "progress.notDone"
  | "save.stateFound"
  | "save.stateNotFound"
  | "save.stateActive"
  | "save.stateFailed";

// Of the save states, discovered and completed count as found (docs/ui.md 6.18).
export const saveStateWord = (state: SaveState | undefined, quest = false): SaveStateWord =>
  state === "discovered" || state === "completed"
    ? quest
      ? "progress.done"
      : "save.stateFound"
    : state === "active"
      ? "save.stateActive"
      : state === "failed"
        ? "save.stateFailed"
        : quest
          ? "progress.notDone"
          : "save.stateNotFound";

export const questActive = (source: SaveSource | undefined, quest: QuestId): boolean =>
  source?.entries[questProgressKey(quest)] === "active";

export interface SaveKnows {
  readonly pin: (pin: { readonly pinType: string; readonly sourceTag: string }) => boolean;
  readonly quest: (quest: QuestId) => boolean;
}

export const saveKnowsOf = (
  source: SaveSource | undefined,
  filters: Pick<Filters, "onlyKnown">,
): SaveKnows | undefined => {
  if (source === undefined || filters.onlyKnown !== true) return undefined;
  const unread = unreadParts(source);
  const tags = unread.has("mapPins") ? undefined : new Set(source.knownTags);
  const quests = unread.has("journal") ? undefined : new Set<string>(source.journalQuests);
  return {
    pin: ({ pinType, sourceTag }) =>
      tags === undefined || !ACTIVITY_PIN_TYPES.has(pinType) || tags.has(sourceTag),
    quest: (quest) => quests === undefined || quests.has(quest),
  };
};

import { AsyncResult, Atom } from "effect/reactivity";
import type { QuestId } from "../data/schema.ts";
import { saveEvidenceAtom } from "../state/progress-storage.ts";
import type { Filters } from "../state/preferences.ts";
import { questProgressKey } from "../state/progress-model.ts";
import { ACTIVITY_PIN_TYPES, type SaveSource, type SaveState } from "./progress.ts";
import { saveChoiceAtom, saveSourceAtom } from "./save-store.ts";

// The source that shows: none in "Manual marks only", while it loads, or when none was stored.
export const activeSaveAtom: Atom.Atom<SaveSource | undefined> = Atom.make((get) => {
  if (get(saveChoiceAtom).mode === "manual") return undefined;
  const source = get(saveSourceAtom);
  return AsyncResult.isSuccess(source) ? source.value : undefined;
});

const never = (): boolean => false;

// True where the active save decides what shows (docs/ui.md 6.24, Card and rows).
export const saveDecidesAtom: Atom.Atom<(key: string) => boolean> = Atom.make((get) =>
  get(activeSaveAtom) === undefined ? never : get(saveEvidenceAtom),
);

export type SaveStateWord =
  | "save.stateFound"
  | "save.stateNotFound"
  | "save.stateActive"
  | "save.stateFailed";

// Of the save states, discovered and completed count as found (docs/ui.md 6.18).
export const saveStateWord = (state: SaveState | undefined): SaveStateWord =>
  state === "discovered" || state === "completed"
    ? "save.stateFound"
    : state === "active"
      ? "save.stateActive"
      : state === "failed"
        ? "save.stateFailed"
        : "save.stateNotFound";

export const questActive = (source: SaveSource | undefined, quest: QuestId): boolean =>
  source?.entries[questProgressKey(quest)] === "active";

export interface SaveKnows {
  readonly pin: (pin: { readonly pinType: string; readonly sourceTag: string }) => boolean;
  readonly quest: (quest: QuestId) => boolean;
}

// "Show only what my save knows": activity pins the save has no tag for, and quest starts of quests
// it has no journal entry for, are hidden. Undefined while the filter is off or no save is active.
export const saveKnowsOf = (
  source: SaveSource | undefined,
  filters: Pick<Filters, "onlyKnown">,
): SaveKnows | undefined => {
  if (source === undefined || filters.onlyKnown !== true) return undefined;
  const tags = new Set(source.knownTags);
  const quests = new Set<string>(source.journalQuests);
  return {
    pin: ({ pinType, sourceTag }) => !ACTIVITY_PIN_TYPES.has(pinType) || tags.has(sourceTag),
    quest: (quest) => quests.has(quest),
  };
};

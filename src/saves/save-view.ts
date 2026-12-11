import { BrowserKeyValueStore } from "@effect/platform-browser";
import { Schema } from "effect";
import { AsyncResult, Atom } from "effect/reactivity";
import { ownedItemsOf, shownSaveOf } from "./owned.ts";
import { saveChoiceAtom, saveSourceAtom } from "./save-store.ts";

// The chosen save while one is shown; undefined in "Manual marks only" and before any import.
export const shownSaveAtom = Atom.make((get) => {
  const source = get(saveSourceAtom);
  return shownSaveOf(AsyncResult.isSuccess(source) ? source.value : undefined, get(saveChoiceAtom));
});

export const ownedItemsAtom = Atom.map(shownSaveAtom, (source) => ownedItemsOf(source?.snapshot));

// Stored, so a following view comes back after a reload (save-sync plan, Rulings).
export const followPlayerAtom = Atom.kvs({
  runtime: Atom.runtime(BrowserKeyValueStore.layerLocalStorage),
  key: "atlas.followPlayer",
  schema: Schema.Boolean,
  defaultValue: () => false,
});

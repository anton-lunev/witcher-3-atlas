import { BrowserKeyValueStore } from "@effect/platform-browser";
import { Effect } from "effect";
import { KeyValueStore } from "effect/persistence/KeyValueStore";
import { AsyncResult, Atom } from "effect/reactivity";
import { entryAtom } from "../data/atlas-data.ts";
import {
  saveEvidence,
  showProgress,
  showProgressLoading,
  splitProgress,
} from "../saves/progress.ts";
import {
  pinnedChoiceOf,
  rejoinAtom,
  saveChoiceAtom,
  saveSourceAtom,
  storeProgressFileSave,
} from "../saves/save-store.ts";
import {
  EMPTY_PROGRESS,
  PROGRESS_KEY,
  readStoredProgress,
  type Progress,
  type ProgressSnapshot,
} from "./progress-model.ts";

type EditProgress = "reset" | ((current: Progress) => Progress);

const runtime = Atom.runtime(BrowserKeyValueStore.layerLocalStorage);
const storageFailureAtom = Atom.make(false);
const loading: ProgressSnapshot = { status: "loading", progress: EMPTY_PROGRESS, unreadable: {} };
const unavailable: ProgressSnapshot = { ...loading, status: "unavailable" };
const canReset = (status: ProgressSnapshot["status"]): boolean =>
  status === "ready" || status === "invalid";

const hasSaveEntries = (progress: Progress): boolean =>
  Object.values(progress.entries).some((entry) => entry.save !== undefined);

// Save entries in atlas.progress, which only an import before 2026-12-11 wrote, move to a
// "From a progress file" source once, under the progress lock; the manual parts stay.
// Locks are always taken atlas.progress first, then atlas.saveSource, so two tabs never deadlock.
const migrate = (
  store: KeyValueStore,
  onPinned: (choice: ReturnType<typeof pinnedChoiceOf>) => void,
) =>
  Effect.promise(() =>
    navigator.locks.request(PROGRESS_KEY, () =>
      Effect.runPromise(
        Effect.gen(function* () {
          const current = readStoredProgress(yield* store.get(PROGRESS_KEY));
          if (current.status !== "ready" || !hasSaveEntries(current.progress)) return;
          const { manual, save } = splitProgress(current.progress);
          const { source, activated } = yield* storeProgressFileSave({
            save,
            label: undefined,
            replace: false,
            atlasBuild: "",
            now: Date.now(),
            activate: "if-none",
          });
          if (activated) onPinned(pinnedChoiceOf(source));
          const entries = { ...manual.entries, ...current.unreadable };
          yield* store.set(PROGRESS_KEY, JSON.stringify({ ...manual, entries }));
        }).pipe(Effect.ignore),
      ),
    ),
  );

const readAtom = runtime.atom((get) => {
  // A prerender has no reader's storage: its page shows progress loading, as the first browser
  // render does.
  if (typeof window === "undefined") return Effect.never;
  const onStorage = (event: StorageEvent): void => {
    if (event.key === PROGRESS_KEY || event.key === null) get.refreshSelf();
  };
  window.addEventListener("storage", onStorage);
  get.addFinalizer(() => window.removeEventListener("storage", onStorage));
  return KeyValueStore.use((store) =>
    Effect.gen(function* () {
      const snapshot = readStoredProgress(yield* store.get(PROGRESS_KEY));
      if (snapshot.status !== "ready" || !hasSaveEntries(snapshot.progress)) return snapshot;
      if (navigator.locks !== undefined) {
        yield* migrate(store, (choice) => get.set(saveChoiceAtom, choice));
      }
      return readStoredProgress(yield* store.get(PROGRESS_KEY));
    }),
  );
});

// The manual source: atlas.progress, as it is stored.
export const progressStorageAtom = Atom.make((get) => {
  const result = get(readAtom);
  const snapshot = AsyncResult.isSuccess(result)
    ? result.value
    : AsyncResult.isFailure(result)
      ? unavailable
      : loading;
  return {
    ...snapshot,
    writable: snapshot.status === "ready" && navigator.locks !== undefined,
    resettable: canReset(snapshot.status) && navigator.locks !== undefined,
    writeFailed: get(storageFailureAtom),
  };
});

export const manualProgressAtom = Atom.map(progressStorageAtom, (storage) => storage.progress);

// atlas.json's herbTags flag, read the same way by the join (src/saves/join-index.ts).
export const saveEvidenceAtom = Atom.make((get) => {
  const entry = get(entryAtom);
  return saveEvidence({ regions: AsyncResult.isSuccess(entry) ? entry.value.regions : [] });
});

// What shows: the save decides the kinds it gives evidence for while it is chosen, the manual
// marks decide the rest (save-sync plan, section 8).
export const progressAtom = Atom.make((get) => {
  get.mount(rejoinAtom);
  const source = get(saveSourceAtom);
  const manual = get(manualProgressAtom);
  const choice = get(saveChoiceAtom);
  const evidence = get(saveEvidenceAtom);
  if (AsyncResult.isInitial(source)) return showProgressLoading(manual, choice, evidence);
  // An unreadable IndexedDB shows the manual marks.
  return showProgress(
    manual,
    AsyncResult.isSuccess(source) ? source.value : undefined,
    choice,
    evidence,
  );
});

const editAtom = runtime.atom((get) => {
  const registry = get.registry;
  return Effect.map(KeyValueStore, (store) => async (edit: EditProgress): Promise<boolean> => {
    if (navigator.locks === undefined) return false;
    try {
      // The origin-wide lock covers the read and write, including edits from other tabs.
      const written = await navigator.locks.request(PROGRESS_KEY, () =>
        Effect.runPromise(
          Effect.gen(function* () {
            const current = readStoredProgress(yield* store.get(PROGRESS_KEY));
            if (edit === "reset") {
              if (!canReset(current.status)) return false;
              yield* store.set(PROGRESS_KEY, JSON.stringify(EMPTY_PROGRESS));
              return true;
            }
            if (current.status !== "ready") return false;
            const next = edit(current.progress);
            if (next !== current.progress) {
              const entries = { ...next.entries, ...current.unreadable };
              yield* store.set(PROGRESS_KEY, JSON.stringify({ ...next, entries }));
            }
            return true;
          }),
        ),
      );
      registry.set(storageFailureAtom, false);
      return written;
    } catch {
      registry.set(storageFailureAtom, true);
      return false;
    } finally {
      registry.refresh(readAtom);
    }
  });
});

// Writes the manual source only: setFound, Reset and the manual half of Merge and Replace.
export const editProgressAtom = Atom.map(editAtom, (result) =>
  AsyncResult.isSuccess(result) ? result.value : undefined,
);

import { BrowserKeyValueStore } from "@effect/platform-browser";
import { Effect } from "effect";
import { KeyValueStore } from "effect/persistence/KeyValueStore";
import { AsyncResult, Atom } from "effect/reactivity";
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

const readAtom = runtime.atom((get) => {
  const onStorage = (event: StorageEvent): void => {
    if (event.key === PROGRESS_KEY || event.key === null) get.refreshSelf();
  };
  window.addEventListener("storage", onStorage);
  get.addFinalizer(() => window.removeEventListener("storage", onStorage));
  return KeyValueStore.use((store) => Effect.map(store.get(PROGRESS_KEY), readStoredProgress));
});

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

export const progressAtom = Atom.map(progressStorageAtom, (storage) => storage.progress);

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

export const editProgressAtom = Atom.map(editAtom, (result) =>
  AsyncResult.isSuccess(result) ? result.value : undefined,
);

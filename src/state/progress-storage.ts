import { BrowserKeyValueStore } from "@effect/platform-browser";
import { Clock, Effect, Option, Schema } from "effect";
import { KeyValueStore } from "effect/persistence/KeyValueStore";
import { AsyncResult, Atom } from "effect/reactivity";
import { entryAtom, successOf } from "../data/atlas-data.ts";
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
  found,
  mergeProgress,
  readStoredProgress,
  setFound,
  type Progress,
  type ProgressSnapshot,
} from "./progress-model.ts";

const MARK_PREFIX = `${PROGRESS_KEY}.mark.`;
const BACKUP_KEY = `${PROGRESS_KEY}.unreadable-backup`;
const decodeBackups = Schema.decodeEffect(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)),
);
const Mark = Schema.Struct({
  keys: Schema.Array(Schema.String),
  marked: Schema.Union([Schema.Boolean, Schema.Literal("toggle")]),
});
const decodeMark = Schema.decodeOption(Schema.fromJsonString(Mark));
type ImportEdit = ReturnType<typeof splitProgress> & {
  readonly replace: boolean;
  readonly preserve?: ((key: string) => boolean) | undefined;
};
type EditProgress = "reset" | ImportEdit | typeof Mark.Type;
type StoredEdit = Exclude<EditProgress, typeof Mark.Type> | { readonly key: string };
let sequence = 0;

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

const backUpUnreadable = Effect.fnUntraced(function* (
  store: KeyValueStore,
  unreadable: ProgressSnapshot["unreadable"],
  keys: readonly string[],
) {
  const stored = yield* store.get(BACKUP_KEY);
  const backups = stored === undefined ? {} : yield* decodeBackups(stored);
  const missing = keys.filter((key) => !Object.hasOwn(backups, key));
  if (missing.length === 0) return;
  const backedUpAt = yield* Clock.currentTimeMillis;
  const added = Object.fromEntries(
    missing.map((key) => [key, { raw: unreadable[key], backedUpAt }]),
  );
  yield* store.set(BACKUP_KEY, JSON.stringify({ ...backups, ...added }));
});

// The lock still reads storage every time. Matching bytes let the writer and readers reuse one decode.
const snapshotCacheAtom = Atom.make(() => {
  let latest: ProgressSnapshot | undefined;
  const read = (raw: string | undefined) => {
    if (latest === undefined || latest.raw !== raw) latest = readStoredProgress(raw);
    return latest;
  };
  const write = Effect.fnUntraced(function* (store: KeyValueStore, batch: readonly StoredEdit[]) {
    const current = read(yield* store.get(PROGRESS_KEY));
    let next = current.progress;
    let reset = false;
    const unreadable = { ...current.unreadable };
    const displaced: string[] = [];
    const touch = (key: string) => {
      if (!Object.hasOwn(unreadable, key)) return;
      displaced.push(key);
      delete unreadable[key];
    };
    const written: boolean[] = [];
    for (const edit of batch) {
      const allowed =
        edit === "reset" ? canReset(current.status) : reset || current.status === "ready";
      written.push(allowed);
      if (!allowed) continue;
      if (edit === "reset") {
        reset = true;
        Object.keys(unreadable).forEach(touch);
        next = EMPTY_PROGRESS;
        continue;
      }
      if ("manual" in edit) {
        for (const key of Object.keys(unreadable)) {
          if (Object.hasOwn(edit.manual.entries, key) || Object.hasOwn(edit.save, key)) touch(key);
        }
        if (edit.replace && edit.preserve) {
          const entries = { ...edit.manual.entries };
          for (const [key, entry] of Object.entries(next.entries)) {
            if (edit.preserve(key)) entries[key] = entry;
          }
          next = { version: 1, entries };
        } else next = edit.replace ? edit.manual : mergeProgress(next, edit.manual);
        continue;
      }
      const raw = yield* store.get(edit.key);
      if (raw === undefined) continue;
      const mark = Option.getOrUndefined(decodeMark(raw));
      if (mark === undefined) continue;
      const { keys } = mark;
      keys.forEach(touch);
      const marked =
        mark.marked === "toggle" ? !keys.every((key) => found(next, key)) : mark.marked;
      // A crash after saving but before cleanup must not toggle the same mark twice.
      if (mark.marked === "toggle") yield* store.set(edit.key, JSON.stringify({ keys, marked }));
      next = keys.reduce((progress, key) => setFound(progress, key, marked), next);
    }
    if (displaced.length > 0) yield* backUpUnreadable(store, current.unreadable, displaced);
    if (reset || next !== current.progress || displaced.length > 0) {
      const clean = Object.keys(unreadable).length === 0;
      const raw = JSON.stringify(
        clean ? next : { ...next, entries: { ...next.entries, ...unreadable } },
      );
      yield* store.set(PROGRESS_KEY, raw);
      if (clean) latest = { status: "ready", raw, progress: next, unreadable };
    }
    for (const edit of batch) if (edit !== "reset" && "key" in edit) yield* store.remove(edit.key);
    return written;
  });
  return { read, write };
});

const readAtom = runtime.atom((get) => {
  const snapshots = get(snapshotCacheAtom);
  // A prerender has no reader's storage: its page shows progress loading, as the first browser
  // render does.
  if (typeof window === "undefined") return Effect.never;
  const onStorage = (event: StorageEvent): void => {
    if (
      event.key === PROGRESS_KEY ||
      event.key === null ||
      (event.key.startsWith(MARK_PREFIX) && event.newValue !== null)
    )
      get.refreshSelf();
  };
  const restore = (event: PageTransitionEvent) => {
    if (event.persisted) get.refreshSelf();
  };
  window.addEventListener("pageshow", restore);
  get.addFinalizer(() => window.removeEventListener("pageshow", restore));
  window.addEventListener("storage", onStorage);
  get.addFinalizer(() => window.removeEventListener("storage", onStorage));
  return KeyValueStore.use((store) =>
    Effect.gen(function* () {
      if (navigator.locks !== undefined) {
        const marks = (yield* store.keys)
          .filter((key) => key.startsWith(MARK_PREFIX))
          .toSorted()
          .map((key) => ({ key }));
        if (marks.length > 0) {
          const run = Effect.runSyncWith(yield* Effect.context());
          yield* Effect.tryPromise(() =>
            navigator.locks.request(PROGRESS_KEY, () => run(snapshots.write(store, marks))),
          ).pipe(Effect.catch(() => Effect.sync(() => get.set(storageFailureAtom, true))));
        }
      }
      const snapshot = snapshots.read(yield* store.get(PROGRESS_KEY));
      if (snapshot.status !== "ready" || !hasSaveEntries(snapshot.progress)) return snapshot;
      if (navigator.locks !== undefined) {
        yield* migrate(store, (choice) => get.set(saveChoiceAtom, choice));
      }
      return snapshots.read(yield* store.get(PROGRESS_KEY));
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
  const entry = successOf(get(entryAtom));
  return saveEvidence({ regions: entry?.regions ?? [] });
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
  return showProgress(manual, successOf(source), choice, evidence);
});

type Pending = { readonly edit: StoredEdit; readonly done: (written: boolean) => void };

const editAtom = runtime.atom((get) => {
  const registry = get.registry;
  const snapshots = get(snapshotCacheAtom);
  return Effect.map(KeyValueStore, (store) => {
    let pending: Pending[] = [];
    const drain = async () => {
      let batch: Pending[] = [];
      try {
        const written = await navigator.locks.request(PROGRESS_KEY, () => {
          batch = pending;
          pending = [];
          return Effect.runSync(
            snapshots.write(
              store,
              batch.map(({ edit }) => edit),
            ),
          );
        });
        registry.set(storageFailureAtom, false);
        batch.forEach(({ done }, at) => done(written[at] === true));
      } catch {
        if (batch.length === 0) {
          batch = pending;
          pending = [];
        }
        registry.set(storageFailureAtom, true);
        for (const { done } of batch) done(false);
      } finally {
        registry.refresh(readAtom);
      }
    };
    return (edit: EditProgress): Promise<boolean> =>
      new Promise((done) => {
        if (navigator.locks === undefined) {
          done(false);
          return;
        }
        if (edit !== "reset" && "keys" in edit) {
          // A closing tab can disappear before Web Locks grants its request.
          const key = `${MARK_PREFIX}${Date.now()}.${String(sequence++).padStart(10, "0")}.${crypto.randomUUID()}`;
          try {
            Effect.runSync(store.set(key, JSON.stringify(edit)));
          } catch {
            registry.set(storageFailureAtom, true);
            done(false);
            return;
          }
          pending.push({ edit: { key }, done });
        } else pending.push({ edit, done });
        if (pending.length === 1) void drain();
      });
  });
});

// Writes the manual source only: setFound, Reset and the manual half of Merge and Replace.
export const editProgressAtom = Atom.map(editAtom, successOf);

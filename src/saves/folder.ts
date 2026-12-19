import { del, get as idbGet, set as idbSet } from "idb-keyval";
import {
  Cause,
  Context,
  Data,
  Effect,
  Exit,
  FiberHandle,
  Layer,
  PubSub,
  Queue,
  Result,
  Schedule,
  Schema,
  Scope,
  Semaphore,
  Stream,
  SubscriptionRef,
  type Duration,
} from "effect";
import { AtomRegistry } from "effect/reactivity";
import { entryAtom } from "../data/atlas-data.ts";
import {
  CorruptSave,
  type RegionId,
  type SaveDecodeError,
  type SaveSnapshot,
} from "../data/schema.ts";
import { SaveDecoder } from "./decoder-client.ts";
import { SAVE_FILE_LIMIT } from "./formats/sav3.ts";
import { joinSave } from "./join-worker.ts";
import {
  labelOf,
  PROGRESS_FILE_SOURCE,
  type SaveChoice,
  type SaveJoinIndex,
  type SaveKind,
  type SaveLabel,
  type SaveLabelRead,
  type SaveSource,
  baseLabel,
  saveKindOf,
} from "./progress.ts";
import {
  addImportedSave,
  atlasBuildAtom,
  forgetSaveSources,
  joinIndexAtom,
  pinnedChoiceOf,
  readImportedSaves,
  readSaveLabels,
  readSaveSource,
  saveChoiceAtom,
  saveLabelKey,
  type SaveFileInfo,
  supersedesLabel,
  writeSaveLabels,
  writeSaveSource,
} from "./save-store.ts";
import { regionsByWorld } from "./worlds.ts";

// The parts of the File System Access API the atlas uses. TypeScript's DOM library leaves them
// out: Chromium ships them, Firefox and Safari do not (save-sync plan, section 6).
interface ReadPermission {
  readonly mode: "read";
}
interface FileSystemObserverLike {
  observe(handle: FileSystemHandle, options: { readonly recursive: boolean }): Promise<void>;
  disconnect(): void;
}
declare global {
  interface FileSystemHandle {
    queryPermission?(descriptor: ReadPermission): Promise<PermissionState>;
    requestPermission?(descriptor: ReadPermission): Promise<PermissionState>;
  }
  interface FileSystemDirectoryHandle {
    values(): AsyncIterableIterator<FileSystemFileHandle | FileSystemDirectoryHandle>;
  }
  var showDirectoryPicker:
    | ((options: {
        readonly mode: "read";
        readonly id: string;
      }) => Promise<FileSystemDirectoryHandle>)
    | undefined;
  var FileSystemObserver:
    | (new (callback: (records: ReadonlyArray<unknown>) => void) => FileSystemObserverLike)
    | undefined;
}

// IndexedDB key of the directory handle (save-sync plan, section 8).
export const SAVE_FOLDER_KEY = "atlas.saveFolder";
const READ: ReadPermission = { mode: "read" };

export interface FolderTimings {
  readonly debounce: Duration.Input;
  readonly retryDelay: Duration.Input;
  readonly retryCount: number;
  readonly pollInterval: Duration.Input;
  readonly fallbackLimit: number;
}
// Save-sync plan, section 5, Timing. Tests shorten them.
export const FolderTimings = Context.Reference<FolderTimings>("atlas/saves/FolderTimings", {
  defaultValue: () => ({
    debounce: "2 seconds",
    retryDelay: "1 second",
    retryCount: 3,
    pollInterval: "5 seconds",
    fallbackLimit: 5,
  }),
});

export class FolderAccessDenied extends Schema.TaggedError<
  FolderAccessDenied,
  { readonly brand: unique symbol }
>()("FolderAccessDenied", { reason: Schema.Literals(["dismissed", "denied", "unsupported"]) }) {}

export class FileTooLarge extends Schema.TaggedError<
  FileTooLarge,
  { readonly brand: unique symbol }
>()("FileTooLarge", { size: Schema.Int }) {}

// A listed file that left the folder before it was read.
class FileGone extends Data.TaggedError("FileGone")<{}> {}
class ScanFailed extends Data.TaggedError("ScanFailed")<{ readonly cause: unknown }> {}

export type FolderStatus =
  | { readonly _tag: "Unsupported" }
  | { readonly _tag: "Unlinked" }
  | { readonly _tag: "NeedsPermission"; readonly name: string }
  | { readonly _tag: "Watching"; readonly name: string; readonly mode: "observe" | "poll" };

interface Entry extends SaveFileInfo {
  readonly kind: SaveKind;
}

export interface SaveListing extends Entry {
  readonly read: { readonly _tag: "Pending" } | SaveLabelRead;
}

export type SyncEvent =
  | { readonly _tag: "Empty" }
  | { readonly _tag: "Synced"; readonly source: SaveSource }
  | {
      readonly _tag: "Skipped";
      readonly file: string;
      readonly error: SaveDecodeError;
    }
  | {
      readonly _tag: "KeptLast";
      readonly reason: "other-playthrough" | "no-valid-save" | "pinned-file-gone";
    }
  // Manual marks only or a Forget: an earlier Skipped or KeptLast no longer applies.
  | { readonly _tag: "Cleared" };

// The persisted half: the choice in localStorage, the sources and labels in IndexedDB.
export class SaveStore extends Context.Service<
  SaveStore,
  {
    readonly choice: Effect.Effect<SaveChoice>;
    readonly choices: Stream.Stream<SaveChoice>;
    readonly setChoice: (choice: SaveChoice) => Effect.Effect<void>;
    readonly source: Effect.Effect<SaveSource | undefined>;
    readonly writeSource: (source: SaveSource) => Effect.Effect<void>;
    readonly imported: Effect.Effect<ReadonlyArray<SaveSource>>;
    readonly addImported: (source: SaveSource) => Effect.Effect<void>;
    readonly labels: Effect.Effect<Readonly<Record<string, SaveLabelRead>>>;
    readonly writeLabels: (
      labels: Readonly<Record<string, SaveLabelRead>>,
      removed?: ReadonlyArray<string>,
    ) => Effect.Effect<void>;
    readonly forget: Effect.Effect<void>;
  }
>()("atlas/saves/SaveStore") {}

// An unreadable IndexedDB is a defect here: the sync logs it and tries again on the next change.
export const SaveStoreLive = Layer.effect(
  SaveStore,
  Effect.gen(function* () {
    const registry = yield* AtomRegistry.AtomRegistry;
    return SaveStore.of({
      choice: Effect.sync(() => registry.get(saveChoiceAtom)),
      choices: AtomRegistry.toStream(registry, saveChoiceAtom),
      setChoice: (choice) => Effect.sync(() => registry.set(saveChoiceAtom, choice)),
      source: Effect.orDie(readSaveSource),
      writeSource: (source) => Effect.orDie(writeSaveSource(source)),
      imported: Effect.orDie(readImportedSaves),
      addImported: (source) => Effect.orDie(addImportedSave(source)),
      labels: Effect.orDie(readSaveLabels),
      writeLabels: (labels, removed) => Effect.orDie(writeSaveLabels(labels, removed)),
      forget: Effect.orDie(forgetSaveSources),
    });
  }),
);

// What a join needs from the atlas data.
export class SaveJoin extends Context.Service<
  SaveJoin,
  {
    readonly index: Effect.Effect<SaveJoinIndex>;
    readonly regions: Effect.Effect<ReadonlyMap<string, RegionId>>;
    readonly atlasBuild: Effect.Effect<string>;
  }
>()("atlas/saves/SaveJoin") {}

export const SaveJoinLive = Layer.effect(
  SaveJoin,
  Effect.gen(function* () {
    const registry = yield* AtomRegistry.AtomRegistry;
    return SaveJoin.of({
      index: Effect.orDie(AtomRegistry.getResult(registry, joinIndexAtom)),
      regions: Effect.orDie(
        Effect.map(AtomRegistry.getResult(registry, entryAtom), regionsByWorld),
      ),
      atlasBuild: Effect.orDie(AtomRegistry.getResult(registry, atlasBuildAtom)),
    });
  }),
);

export class SaveFolder extends Context.Service<
  SaveFolder,
  {
    readonly status: Stream.Stream<FolderStatus>;
    // On a click: showDirectoryPicker({ mode: "read", id: "w3-saves" }).
    readonly link: Effect.Effect<void, FolderAccessDenied>;
    // A folder the page picked within its own click, before the save code loaded.
    readonly linkPicked: (folder: FileSystemDirectoryHandle) => Effect.Effect<void>;
    // On a click: requestPermission.
    readonly reconnect: Effect.Effect<void, FolderAccessDenied>;
    // Stops watching and forgets the handle; the save source stays.
    readonly unlink: Effect.Effect<void>;
    // Newest first, grouped by playthrough; again on every change and label read. Empty unlinked.
    readonly list: Stream.Stream<ReadonlyArray<SaveListing>>;
    readonly choose: (
      choice: SaveListing | "latest" | "manual",
    ) => Effect.Effect<void, SaveDecodeError>;
    readonly importFile: (file: File) => Effect.Effect<SaveSource, SaveDecodeError | FileTooLarge>;
    readonly syncs: Stream.Stream<SyncEvent>;
    // Forget save progress: unlinks, drops the source, the imported saves and the labels, and goes
    // back to Latest. Manual marks stay.
    readonly forget: Effect.Effect<void>;
  }
>()("atlas/saves/SaveFolder") {}

const PENDING = { _tag: "Pending" } as const;

const sameFile = (a: SaveFileInfo, b: SaveFileInfo): boolean =>
  a.file === b.file && a.size === b.size && a.modified === b.modified;

const fingerprint = (entries: ReadonlyArray<Entry>): string => entries.map(saveLabelKey).join("\n");

export const playthroughOf = (listing: SaveListing): string | undefined =>
  listing.read._tag === "Read" ? listing.read.label.playthrough : undefined;

// Groups follow their newest save; a save whose playthrough is not read yet is a group of its own,
// so the list stays newest first while labels arrive.
export function groupListings(listings: ReadonlyArray<SaveListing>): ReadonlyArray<SaveListing> {
  const newest = new Map<string, number>();
  for (const listing of listings) {
    const playthrough = playthroughOf(listing);
    if (playthrough === undefined) continue;
    newest.set(
      playthrough,
      Math.max(newest.get(playthrough) ?? listing.modified, listing.modified),
    );
  }
  const groupOf = (listing: SaveListing): string => playthroughOf(listing) ?? `\0${listing.file}`;
  const rankOf = (listing: SaveListing): number =>
    newest.get(playthroughOf(listing) ?? "") ?? listing.modified;
  return listings.toSorted(
    (a, b) =>
      rankOf(b) - rankOf(a) ||
      groupOf(a).localeCompare(groupOf(b)) ||
      b.modified - a.modified ||
      a.file.localeCompare(b.file),
  );
}

export const importedListing = (source: SaveSource): SaveListing => ({
  file: source.label.file,
  size: source.label.size,
  modified: source.label.modified,
  kind: source.label.kind,
  read: { _tag: "Read", label: source.label },
});

const readOf = (error: SaveDecodeError): SaveLabelRead => {
  switch (error._tag) {
    case "UnsupportedSaveVersion":
      return { _tag: "Unsupported", saveVersion: error.saveVersion };
    case "SaveFromNewerGame":
      return { _tag: "NewerGame" };
    case "CorruptSave":
      return { _tag: "Corrupt" };
  }
};

const isDomError = (cause: unknown, name: string): boolean =>
  cause instanceof DOMException && cause.name === name;

const tooLarge = () =>
  new CorruptSave({ offset: 0, reason: "the file is larger than 64 MiB", truncated: false });

const visible = (): boolean => document.visibilityState === "visible";

export const SaveFolderLive: Layer.Layer<SaveFolder, never, SaveDecoder | SaveStore | SaveJoin> =
  Layer.effect(
    SaveFolder,
    Effect.gen(function* () {
      const decoder = yield* SaveDecoder;
      const store = yield* SaveStore;
      const join = yield* SaveJoin;
      const timings = yield* FolderTimings;
      const scope = yield* Effect.scope;
      const supported = typeof globalThis.showDirectoryPicker === "function";

      const status = yield* SubscriptionRef.make<FolderStatus>(
        supported ? { _tag: "Unlinked" } : { _tag: "Unsupported" },
      );
      const list = yield* SubscriptionRef.make<ReadonlyArray<SaveListing>>([]);
      const syncs = yield* PubSub.unbounded<SyncEvent>();
      // The debounced refresh: a newer change interrupts it. A decode the worker has started still
      // runs to its end (decoder-client.ts) and only its result is dropped, as section 5 asks.
      const work = yield* FiberHandle.make();
      // A sync or a choose holds this, so a pin never races a sync of the latest save.
      const syncLock = yield* Semaphore.make(1);
      // Syncs and chooses waiting or running; label reads wait for none before each decode.
      const priority = yield* SubscriptionRef.make(0);

      let handle: FileSystemDirectoryHandle | undefined;
      // The observer, the poll and the visibility listener of the linked folder.
      let session: Scope.Closeable | undefined;
      let entries: ReadonlyArray<Entry> = [];
      // The listing the last latest-mode sync saw; a refresh with the same listing does not sync.
      let synced: string | undefined;
      let pinnedPresent = true;
      const labels = new Map(Object.entries(yield* store.labels));
      // Label reads tried in this page that gave no label (truncated, gone, or changed meanwhile).
      const attempted = new Set<string>();
      // An app update may have fixed the decoder. Keep the stored failure visible until it does.
      const staleFailures = new Set<string>();
      for (const [key, read] of labels) {
        if (read._tag !== "Read") staleFailures.add(key);
      }

      const emit = (event: SyncEvent) => PubSub.publish(syncs, event);
      const publish = Effect.suspend(() =>
        SubscriptionRef.set(
          list,
          handle === undefined || session === undefined
            ? []
            : groupListings(
                entries.map((entry) => ({
                  ...entry,
                  read: labels.get(saveLabelKey(entry)) ?? PENDING,
                })),
              ),
        ),
      );
      const record = (file: SaveFileInfo, read: SaveLabelRead) =>
        Effect.gen(function* () {
          const key = saveLabelKey(file);
          // A missing or half-written file can return. Retire its old label with the replacement.
          const removed = [...labels.keys()].filter((other) => supersedesLabel(file, other));
          yield* store.writeLabels({ [key]: read }, removed);
          for (const other of removed) {
            labels.delete(other);
            staleFailures.delete(other);
          }
          labels.set(key, read);
          staleFailures.delete(key);
          yield* publish;
        });

      // A truncated save gets no label: it is still being written, and its next size reads again.
      const recordFailure = (file: SaveFileInfo, error: SaveDecodeError) =>
        Effect.gen(function* () {
          const key = saveLabelKey(file);
          if (error._tag === "CorruptSave" && error.truncated) {
            if (!staleFailures.delete(key)) attempted.add(key);
            return;
          }
          const read = readOf(error);
          // A changed label stays retryable until record finishes writing it.
          if (staleFailures.has(key) && labels.get(key)?._tag === read._tag) {
            staleFailures.delete(key);
            return;
          }
          yield* record(file, read);
        });

      const withPriority = <A, E>(effect: Effect.Effect<A, E>) =>
        Effect.acquireUseRelease(
          SubscriptionRef.update(priority, (n) => n + 1),
          () => effect,
          () => SubscriptionRef.update(priority, (n) => n - 1),
        );
      const idle = SubscriptionRef.changes(priority).pipe(
        Stream.filter((n) => n === 0),
        Stream.take(1),
        Stream.runDrain,
      );

      // Chromium's handles have both methods; a handle without them needs no permission. A call
      // that throws asks for Reconnect rather than forgetting the folder.
      const permission = (folder: FileSystemDirectoryHandle, request: boolean) =>
        Effect.tryPromise(async (): Promise<PermissionState> => {
          if (request) return folder.requestPermission?.(READ) ?? "granted";
          return folder.queryPermission?.(READ) ?? "granted";
        }).pipe(Effect.orElseSucceed((): PermissionState => "prompt"));

      const scan = (folder: FileSystemDirectoryHandle) =>
        Effect.tryPromise({
          try: async () => {
            const found: Array<Entry> = [];
            for await (const item of folder.values()) {
              if (item.kind !== "file" || !item.name.toLowerCase().endsWith(".sav")) continue;
              try {
                const file = await item.getFile();
                found.push({
                  file: item.name,
                  size: file.size,
                  modified: file.lastModified,
                  kind: saveKindOf(item.name),
                });
              } catch (cause) {
                // Deleted between the listing and the read.
                if (!isDomError(cause, "NotFoundError")) throw cause;
              }
            }
            return found.toSorted(
              (a, b) => b.modified - a.modified || a.file.localeCompare(b.file),
            );
          },
          catch: (cause) => new ScanFailed({ cause }),
        });

      const fileOf = (folder: FileSystemDirectoryHandle, name: string) =>
        Effect.tryPromise({
          try: async () => (await folder.getFileHandle(name)).getFile(),
          catch: () => new FileGone(),
        });

      // The size is checked before `arrayBuffer()` (section 5). A file that changed after
      // `getFile()` fails to read in Chromium: it is still being written, so it counts as truncated.
      const decodeFile = (file: File) =>
        Effect.gen(function* () {
          if (file.size > SAVE_FILE_LIMIT) return yield* tooLarge();
          const buffer = yield* Effect.tryPromise({
            try: () => file.arrayBuffer(),
            catch: () =>
              new CorruptSave({
                offset: 0,
                reason: "the file changed while read",
                truncated: true,
              }),
          });
          const start = performance.now();
          const snapshot = yield* decoder.decode(new Uint8Array(buffer));
          performance.measure("atlas:save-decode", { start });
          return snapshot;
        });

      const readEntry = (
        folder: FileSystemDirectoryHandle,
        entry: SaveFileInfo,
        retry: boolean,
      ): Effect.Effect<
        { readonly file: File; readonly snapshot: SaveSnapshot },
        SaveDecodeError | FileGone
      > => {
        const once = Effect.gen(function* () {
          const file = yield* fileOf(folder, entry.file);
          // A replacement belongs to the next scan, even if the observer has yet to fire.
          if (file.size !== entry.size || file.lastModified !== entry.modified) {
            return yield* new FileGone();
          }
          const snapshot = yield* decodeFile(file);
          return { file, snapshot };
        });
        return retry
          ? Effect.retry(once, {
              while: (error) => error._tag === "CorruptSave" && error.truncated,
              times: timings.retryCount,
              schedule: Schedule.spaced(timings.retryDelay),
            })
          : once;
      };

      const recordRead = (file: File, snapshot: SaveSnapshot) =>
        Effect.flatMap(join.regions, (regions) => {
          const label = labelOf(snapshot, file, { regionsByWorld: regions });
          return record(label, { _tag: "Read", label });
        });

      const sourceOf = (file: File, snapshot: SaveSnapshot, imported: boolean) =>
        Effect.gen(function* () {
          const waited = performance.now();
          const index = yield* join.index;
          const atlasBuild = yield* join.atlasBuild;
          const start = performance.now();
          performance.measure("atlas:save-join-wait", { start: waited, end: start });
          const source = yield* joinSave(snapshot, baseLabel(file, imported), index, atlasBuild);
          performance.measure("atlas:save-join", { start });
          return source;
        });

      const fromFolder = (label: SaveLabel): boolean =>
        label.imported !== true && label.file !== PROGRESS_FILE_SOURCE;

      // The latest-valid rule of section 3.
      const syncLatest = (folder: FileSystemDirectoryHandle) =>
        Effect.gen(function* () {
          const stored = yield* store.source;
          const candidates = entries.slice(0, timings.fallbackLimit);
          for (const [position, entry] of candidates.entries()) {
            if (stored !== undefined && fromFolder(stored.label) && sameFile(stored.label, entry)) {
              return;
            }
            // Reported when it was first read; its label still says why.
            const key = saveLabelKey(entry);
            const known = labels.get(key);
            const reported = known !== undefined && known._tag !== "Read";
            if (reported && !staleFailures.has(key)) continue;
            const read = yield* Effect.result(readEntry(folder, entry, !reported));
            if (Result.isFailure(read)) {
              const error = read.failure;
              if (error._tag === "FileGone") continue;
              yield* recordFailure(entry, error);
              if (!reported) yield* emit({ _tag: "Skipped", file: entry.file, error });
              continue;
            }
            const { file, snapshot } = read.success;
            yield* recordRead(file, snapshot);
            // A fallback never crosses playthroughs (ruling I1).
            if (
              position > 0 &&
              stored !== undefined &&
              snapshot.playthrough !== stored.label.playthrough
            ) {
              return yield* emit({ _tag: "KeptLast", reason: "other-playthrough" });
            }
            const source = yield* sourceOf(file, snapshot, false);
            // A written source always reports, even when a newer change interrupts the sync.
            return yield* Effect.uninterruptible(
              Effect.andThen(store.writeSource(source), emit({ _tag: "Synced", source })),
            );
          }
          if (candidates.length === 0 && stored === undefined) yield* emit({ _tag: "Empty" });
          if (candidates.length > 0) yield* emit({ _tag: "KeptLast", reason: "no-valid-save" });
        });

      const syncByChoice = (folder: FileSystemDirectoryHandle) =>
        Effect.gen(function* () {
          const choice = yield* store.choice;
          if (choice.mode === "latest") {
            const seen = fingerprint(entries);
            if (seen === synced) return;
            yield* syncLatest(folder);
            synced = seen;
          } else if (choice.mode === "pinned" && choice.imported !== true) {
            const present = entries.some((entry) => sameFile(entry, choice));
            if (!present && pinnedPresent) {
              yield* emit({ _tag: "KeptLast", reason: "pinned-file-gone" });
            }
            pinnedPresent = present;
          }
        });

      const nextLabel = () => {
        let stale: Entry | undefined;
        for (const entry of entries) {
          const key = saveLabelKey(entry);
          if (attempted.has(key)) continue;
          if (!labels.has(key)) return entry;
          if (stale === undefined && staleFailures.has(key)) stale = entry;
        }
        return stale;
      };

      // A choose can finish a label while we wait, so pick the next one only once idle.
      const readLabels = (folder: FileSystemDirectoryHandle) =>
        Effect.gen(function* () {
          for (;;) {
            yield* idle;
            const next = nextLabel();
            if (next === undefined) return;
            const read = yield* Effect.result(readEntry(folder, next, false));
            if (Result.isSuccess(read)) {
              yield* recordRead(read.success.file, read.success.snapshot);
            } else if (read.failure._tag !== "FileGone") {
              yield* recordFailure(next, read.failure);
            }
            // An interruption during the join or label write must leave the entry retryable.
            attempted.add(saveLabelKey(next));
          }
        });

      // Runs in a fiber of its own: stopping interrupts `work`, which may be the caller.
      const loseAccess = (next: FolderStatus) =>
        Effect.forkIn(
          Effect.gen(function* () {
            yield* stopWatching;
            if (next._tag === "Unlinked") {
              handle = undefined;
              yield* Effect.promise(() => del(SAVE_FOLDER_KEY));
            }
            yield* SubscriptionRef.set(status, next);
          }),
          scope,
        );

      // Permission first: `denied` forgets the handle, `prompt` waits for Reconnect.
      const access = (folder: FileSystemDirectoryHandle) =>
        Effect.gen(function* () {
          const state = yield* permission(folder, false);
          if (state === "granted") return true;
          yield* loseAccess(
            state === "prompt"
              ? { _tag: "NeedsPermission", name: folder.name }
              : { _tag: "Unlinked" },
          );
          return false;
        });

      const listFolder = (folder: FileSystemDirectoryHandle) =>
        Effect.gen(function* () {
          const scanned = yield* Effect.result(scan(folder));
          if (Result.isSuccess(scanned)) return scanned.success;
          if (isDomError(scanned.failure.cause, "NotFoundError")) {
            yield* loseAccess({ _tag: "Unlinked" });
          } else if (isDomError(scanned.failure.cause, "NotAllowedError")) {
            yield* access(folder);
          } else {
            return yield* Effect.die(scanned.failure);
          }
          return undefined;
        });

      const refresh = Effect.gen(function* () {
        const folder = handle;
        if (folder === undefined || !(yield* access(folder))) return;
        const scanned = yield* listFolder(folder);
        if (scanned === undefined) return;
        // Autosaves reuse filenames, but each write has a different size or timestamp.
        const current = new Set(scanned.map(saveLabelKey));
        for (const key of attempted) if (!current.has(key)) attempted.delete(key);
        entries = scanned;
        yield* publish;
        yield* withPriority(syncLock.withPermits(1)(syncByChoice(folder)));
        yield* readLabels(folder);
      }).pipe(
        Effect.catchCause((cause) =>
          Cause.hasInterruptsOnly(cause) ? Effect.void : Effect.logError("save folder sync", cause),
        ),
      );

      const refreshNow = FiberHandle.run(work)(refresh);
      const refreshLater = FiberHandle.run(work)(
        Effect.gen(function* () {
          yield* Effect.sleep(timings.debounce);
          // The interrupted scan may have published its listing before reading all the labels.
          if (!visible()) yield* Stream.runDrain(Stream.take(becameVisible, 1));
          yield* refresh;
        }),
      );

      // A poll or a visibility check: a changed listing starts the debounced refresh.
      const check = Effect.gen(function* () {
        const folder = handle;
        if (folder === undefined || !(yield* access(folder))) return;
        const scanned = yield* listFolder(folder);
        if (scanned !== undefined && fingerprint(scanned) !== fingerprint(entries)) {
          yield* refreshLater;
        }
      }).pipe(
        Effect.catchCause((cause) =>
          Cause.hasInterruptsOnly(cause)
            ? Effect.void
            : Effect.logError("save folder check", cause),
        ),
      );

      // Focus covers a game on a second screen: the atlas stays visible while the game saves.
      const becameVisible = Stream.mergeAll(
        [
          Stream.fromEventListener(document, "visibilitychange"),
          Stream.fromEventListener<PageTransitionEvent>(window, "pageshow").pipe(
            Stream.filter((event) => event.persisted),
          ),
          Stream.fromEventListener(window, "focus"),
        ],
        { concurrency: "unbounded" },
      ).pipe(Stream.filter(visible));

      // FileSystemObserver is experimental (section 6): a missing or failing one means polling.
      const observe = (folder: FileSystemDirectoryHandle, into: Scope.Scope) =>
        Effect.gen(function* () {
          const Observer = globalThis.FileSystemObserver;
          if (typeof Observer !== "function") return false;
          // A single pending scan covers a burst. The visibility listener checks missed changes.
          const changes = yield* Queue.dropping<void>(1);
          const observer = new Observer(() => {
            if (visible()) Queue.offerUnsafe(changes, undefined);
          });
          yield* Scope.addFinalizer(
            into,
            Effect.sync(() => observer.disconnect()),
          );
          const observing = yield* Effect.tryPromise(() =>
            observer.observe(folder, { recursive: false }),
          ).pipe(
            Effect.as(true),
            Effect.orElseSucceed(() => false),
          );
          if (!observing) return false;
          yield* Effect.forkIn(
            Effect.forever(Effect.andThen(Queue.take(changes), refreshLater)),
            into,
          );
          return true;
        });

      // No poll while the tab is hidden; becoming visible checks at once.
      const poll = Effect.forever(
        Effect.gen(function* () {
          if (!visible()) yield* Stream.runDrain(Stream.take(becameVisible, 1));
          yield* Effect.sleep(timings.pollInterval);
          if (visible()) yield* check;
        }),
      );

      const stopWatching = Effect.gen(function* () {
        const closing = session;
        session = undefined;
        if (closing !== undefined) yield* Scope.close(closing, Exit.void);
        yield* FiberHandle.clear(work);
        entries = [];
        yield* publish;
      });

      const startWatching = (folder: FileSystemDirectoryHandle) =>
        Effect.gen(function* () {
          yield* stopWatching;
          handle = folder;
          const opened = yield* Scope.fork(scope);
          session = opened;
          const observing = yield* observe(folder, opened);
          yield* Effect.forkIn(
            Stream.runForEach(becameVisible, () => check),
            opened,
          );
          if (!observing) yield* Effect.forkIn(poll, opened);
          yield* SubscriptionRef.set(status, {
            _tag: "Watching",
            name: folder.name,
            mode: observing ? "observe" : "poll",
          });
          synced = undefined;
          yield* refreshNow;
        });

      const linkPicked = Effect.fnUntraced(function* (folder: FileSystemDirectoryHandle) {
        yield* Effect.tryPromise(() => idbSet(SAVE_FOLDER_KEY, folder)).pipe(
          Effect.catchCause((cause) => Effect.logWarning("save folder handle not stored", cause)),
        );
        // Linking says "use my saves": a new folder follows its newest save. Reconnect and a
        // restored handle keep the stored choice.
        yield* store.setChoice({ mode: "latest" });
        yield* startWatching(folder);
      });

      const link = Effect.gen(function* () {
        const picker = globalThis.showDirectoryPicker;
        if (picker === undefined) return yield* new FolderAccessDenied({ reason: "unsupported" });
        const folder = yield* Effect.tryPromise({
          try: () => picker({ mode: "read", id: "w3-saves" }),
          catch: (cause) =>
            new FolderAccessDenied({
              reason: isDomError(cause, "AbortError") ? "dismissed" : "denied",
            }),
        });
        yield* linkPicked(folder);
      });

      const reconnect = Effect.gen(function* () {
        const folder = handle;
        if (folder === undefined) return yield* new FolderAccessDenied({ reason: "denied" });
        const state = yield* permission(folder, true);
        if (state === "granted") return yield* startWatching(folder);
        if (state === "denied") yield* loseAccess({ _tag: "Unlinked" });
        return yield* new FolderAccessDenied({
          reason: state === "denied" ? "denied" : "dismissed",
        });
      });

      const unlink = Effect.gen(function* () {
        yield* stopWatching;
        handle = undefined;
        yield* Effect.promise(() => del(SAVE_FOLDER_KEY));
        yield* SubscriptionRef.set(status, { _tag: "Unlinked" });
      });

      const pinImported = (listing: SaveListing) =>
        Effect.gen(function* () {
          const source = (yield* store.imported).find(({ label }) => sameFile(label, listing));
          if (source === undefined) {
            return yield* emit({ _tag: "KeptLast", reason: "pinned-file-gone" });
          }
          yield* store.writeSource(source);
          yield* store.setChoice(pinnedChoiceOf(source));
        });

      const pinFolderSave = (folder: FileSystemDirectoryHandle, listing: SaveListing) =>
        Effect.gen(function* () {
          const read = yield* Effect.result(readEntry(folder, listing, true));
          if (Result.isFailure(read)) {
            const error = read.failure;
            if (error._tag === "FileGone") {
              return yield* emit({ _tag: "KeptLast", reason: "pinned-file-gone" });
            }
            yield* recordFailure(listing, error);
            return yield* error;
          }
          const { file, snapshot } = read.success;
          yield* recordRead(file, snapshot);
          const source = yield* sourceOf(file, snapshot, false);
          yield* Effect.uninterruptible(
            Effect.gen(function* () {
              yield* store.writeSource(source);
              pinnedPresent = true;
              yield* store.setChoice(pinnedChoiceOf(source));
              yield* emit({ _tag: "Synced", source });
            }),
          );
          // Priority is raised before waiting for the lock, so queued label reads already yield.
        }).pipe(syncLock.withPermits(1), withPriority);

      const choose = (choice: SaveListing | "latest" | "manual") =>
        Effect.gen(function* () {
          if (choice === "latest" || choice === "manual") {
            return yield* store.setChoice({ mode: choice });
          }
          const folder = handle;
          const imported = choice.read._tag === "Read" && choice.read.label.imported === true;
          if (folder === undefined || session === undefined || imported) {
            return yield* pinImported(choice);
          }
          yield* pinFolderSave(folder, choice);
        });

      const importFile = (file: File) =>
        Effect.gen(function* () {
          if (file.size > SAVE_FILE_LIMIT) return yield* new FileTooLarge({ size: file.size });
          const snapshot = yield* withPriority(decodeFile(file));
          const source = yield* sourceOf(file, snapshot, true);
          yield* store.addImported(source);
          yield* store.writeSource(source);
          yield* store.setChoice(pinnedChoiceOf(source));
          yield* emit({ _tag: "Synced", source });
          return source;
        });

      // Unlinks first, so no sync starts; one already writing finishes before the store is cleared.
      const forget = Effect.gen(function* () {
        yield* unlink;
        yield* syncLock.withPermits(1)(
          Effect.gen(function* () {
            labels.clear();
            attempted.clear();
            staleFailures.clear();
            synced = undefined;
            pinnedPresent = true;
            yield* store.forget;
            yield* store.setChoice({ mode: "latest" });
            yield* emit({ _tag: "Cleared" });
          }),
        );
      });

      // A choice made anywhere (this service, Forget save progress, a progress file) applies here.
      let mode: SaveChoice["mode"] | undefined;
      yield* Effect.forkIn(
        Stream.runForEach(store.choices, (choice) =>
          Effect.gen(function* () {
            const previous = mode;
            mode = choice.mode;
            if (previous === undefined || previous === choice.mode) return;
            if (choice.mode === "latest") {
              synced = undefined;
              yield* refreshNow;
            } else if (choice.mode === "pinned") {
              pinnedPresent = true;
            } else {
              yield* emit({ _tag: "Cleared" });
            }
          }),
        ),
        scope,
      );

      // A handle from an earlier visit: `granted` watches, `prompt` waits for Reconnect while the
      // stored source shows, `denied` forgets it.
      if (supported) {
        yield* Effect.forkIn(
          Effect.gen(function* () {
            const stored = yield* Effect.promise(() => idbGet<unknown>(SAVE_FOLDER_KEY));
            // A Link made meanwhile wins over the handle of the earlier visit.
            if (
              handle !== undefined ||
              typeof FileSystemDirectoryHandle === "undefined" ||
              !(stored instanceof FileSystemDirectoryHandle)
            ) {
              return;
            }
            const state = yield* permission(stored, false);
            if (handle !== undefined) return;
            if (state === "granted") return yield* startWatching(stored);
            if (state === "prompt") {
              handle = stored;
              return yield* SubscriptionRef.set(status, {
                _tag: "NeedsPermission",
                name: stored.name,
              });
            }
            yield* Effect.promise(() => del(SAVE_FOLDER_KEY));
          }).pipe(
            Effect.catchCause((cause) =>
              Effect.logWarning("save folder handle not restored", cause),
            ),
          ),
          scope,
        );
      }

      return SaveFolder.of({
        status: SubscriptionRef.changes(status),
        link,
        linkPicked,
        reconnect,
        unlink,
        list: SubscriptionRef.changes(list),
        choose,
        importFile,
        syncs: Stream.fromPubSub(syncs),
        forget,
      });
    }),
  );

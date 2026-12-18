import { BrowserKeyValueStore } from "@effect/platform-browser";
import { del, get as idbGet, set as idbSet } from "idb-keyval";
import { Effect, Option, Schema } from "effect";
import { AsyncResult, Atom, type AtomRegistry } from "effect/reactivity";
import {
  AtlasData,
  atlasRuntime,
  completionKeysAtom,
  questsAtom,
  containersAtom,
  herbsAtom,
  featuresAtom,
  featuredContainersAtom,
  readManifest,
} from "../data/atlas-data.ts";
import { gwentAtom } from "../gwent/gwent-data.ts";
import { atlasBuildOf } from "../state/progress-model.ts";
import { buildJoinIndex, type JoinSources } from "./join-index.ts";
import { joinSave } from "./join-worker.ts";
import {
  isProgressFileSource,
  fillUntracked,
  needsContainerKeys,
  unreadParts,
  PROGRESS_FILE_SOURCE,
  progressFileSource,
  SaveChoice,
  SaveLabel,
  SaveSource,
  type SaveLabelRead,
} from "./progress.ts";

// IndexedDB keys, store `keyval` (save-sync plan, section 8).
export const SAVE_SOURCE_KEY = "atlas.saveSource";
export const IMPORTED_SAVES_KEY = "atlas.importedSaves";
export const SAVE_LABELS_KEY = "atlas.saveLabels";
export const IMPORTED_LIMIT = 10;
// IndexedDB has no `storage` event: writers post here so other tabs read again.
const CHANNEL = "atlas.saveSource";
const LOCK = "atlas.saveSource";

export class SaveStoreError extends Schema.TaggedError<
  SaveStoreError,
  { readonly brand: unique symbol }
>()("SaveStoreError", { cause: Schema.Defect() }) {}

const SaveLabelReadSchema = Schema.Union([
  Schema.TaggedStruct("Read", { label: SaveLabel }),
  Schema.TaggedStruct("Unsupported", { saveVersion: Schema.Int }),
  Schema.TaggedStruct("NewerGame", {}),
  Schema.TaggedStruct("Corrupt", {}),
]);
const StoredLabels = Schema.Record(Schema.String, SaveLabelReadSchema);

const decodeSource = Schema.decodeUnknownOption(SaveSource);
const encodeSource = Schema.encodeSync(SaveSource);
const decodeImported = Schema.decodeUnknownOption(Schema.Array(Schema.Unknown));
const decodeLabels = Schema.decodeUnknownOption(StoredLabels);
const encodeLabels = Schema.encodeSync(StoredLabels);

const attempt = <A>(evaluate: () => Promise<A>) =>
  Effect.tryPromise({ try: evaluate, catch: (cause) => new SaveStoreError({ cause }) });

// An unreadable stored value reads as absent; it is replaced by the next write.
const readSource = attempt(() => idbGet(SAVE_SOURCE_KEY)).pipe(
  Effect.map((value) => Option.getOrUndefined(decodeSource(value))),
);
const readImported = attempt(() => idbGet(IMPORTED_SAVES_KEY)).pipe(
  Effect.map((value) =>
    Option.match(decodeImported(value), {
      onNone: () => [],
      onSome: (rows) => rows.flatMap((row) => Option.toArray(decodeSource(row))),
    }),
  ),
);
const readLabels = attempt(() => idbGet(SAVE_LABELS_KEY)).pipe(
  Effect.map((value) => Option.getOrElse(decodeLabels(value), () => ({}))),
);

export const readSaveSource: Effect.Effect<SaveSource | undefined, SaveStoreError> = readSource;
export const readImportedSaves: Effect.Effect<
  ReadonlyArray<SaveSource>,
  SaveStoreError
> = readImported;

// Every write holds the origin-wide lock across its reads and writes, then tells the other tabs.
const locked = <A>(write: Effect.Effect<A, SaveStoreError>): Effect.Effect<A, SaveStoreError> =>
  attempt(() => navigator.locks.request(LOCK, () => Effect.runPromise(write))).pipe(
    Effect.ensuring(
      Effect.sync(() => {
        const channel = new BroadcastChannel(CHANNEL);
        channel.postMessage("changed");
        channel.close();
      }),
    ),
  );

const sameSave = (a: SaveSource["label"], b: SaveSource["label"]): boolean =>
  a.file === b.file &&
  (a.file === PROGRESS_FILE_SOURCE || (a.size === b.size && a.modified === b.modified));

// A playthrough switch is just a new source: the whole value is replaced, never merged.
export const writeSaveSource = (source: SaveSource) =>
  locked(attempt(() => idbSet(SAVE_SOURCE_KEY, encodeSource(source))));

// Newest first; the same save imported again moves to the front, and past 10 the oldest goes.
// Runs inside `locked`: Web Locks are not re-entrant.
const putImported = (imported: ReadonlyArray<SaveSource>, source: SaveSource) => {
  const kept = imported.filter(({ label }) => !sameSave(label, source.label));
  const rows = [source, ...kept].slice(0, IMPORTED_LIMIT).map((row) => encodeSource(row));
  return attempt(() => idbSet(IMPORTED_SAVES_KEY, rows));
};

export const addImportedSave = (source: SaveSource) =>
  locked(Effect.flatMap(readImported, (imported) => putImported(imported, source)));

export const forgetSaveSources = locked(
  attempt(() => Promise.all([del(SAVE_SOURCE_KEY), del(IMPORTED_SAVES_KEY), del(SAVE_LABELS_KEY)])),
);

export type SaveFileInfo = Pick<SaveLabel, "file" | "size" | "modified">;

export const saveLabelKey = ({ file, size, modified }: SaveFileInfo): string =>
  `${file}|${size}|${modified}`;

export function supersedesLabel(entry: SaveFileInfo, key: string): boolean {
  if (!key.startsWith(`${entry.file}|`)) return false;
  const parts = key.slice(entry.file.length + 1).split("|");
  if (parts.length !== 2) return false;
  const modified = Number(parts[1]);
  return (
    modified < entry.modified || (modified === entry.modified && Number(parts[0]) !== entry.size)
  );
}

// The folder rechecks cached failures once per visit in case the decoder has changed.
export const readSaveLabels: Effect.Effect<
  Readonly<Record<string, SaveLabelRead>>,
  SaveStoreError
> = readLabels;

export const writeSaveLabels = (
  labels: Readonly<Record<string, SaveLabelRead>>,
  removed: ReadonlyArray<string> = [],
) =>
  locked(
    Effect.flatMap(readLabels, (stored) => {
      const next = { ...stored, ...labels };
      for (const key of removed) delete next[key];
      return attempt(() => idbSet(SAVE_LABELS_KEY, encodeLabels(next)));
    }),
  );

const listen = (get: Atom.AtomContext): void => {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = () => get.refreshSelf();
  get.addFinalizer(() => channel.close());
};

export const saveSourceAtom: Atom.Atom<
  AsyncResult.AsyncResult<SaveSource | undefined, SaveStoreError>
> = Atom.make((get) => {
  listen(get);
  return readSource;
});

export const importedSavesAtom: Atom.Atom<
  AsyncResult.AsyncResult<ReadonlyArray<SaveSource>, SaveStoreError>
> = Atom.make((get) => {
  listen(get);
  return readImported;
});

const localStorageRuntime = Atom.runtime(BrowserKeyValueStore.layerLocalStorage);

export const saveChoiceAtom = Atom.kvs({
  runtime: localStorageRuntime,
  key: "atlas.saveChoice",
  schema: SaveChoice,
  defaultValue: (): SaveChoice => ({ mode: "latest" }),
});

export const writeSaveSourceAtom = Atom.fn((source: SaveSource) => writeSaveSource(source));

// Keeps manual marks: only the save source and the imported saves go.
// Every region's quests, containers and herbs: a save's opened containers and journal reach
// across the whole game. Pin tags come from the completion-keys file where it has them.
const loadJoinSources = (registry: AtomRegistry.AtomRegistry) =>
  Effect.gen(function* () {
    const data = yield* AtlasData;
    const entry = yield* data.entry;
    const read = readManifest(registry);
    const [completionKeys, gwent] = yield* Effect.all([read(completionKeysAtom), read(gwentAtom)], {
      concurrency: "unbounded",
    });
    const tagged = new Set(
      (completionKeys?.regions ?? []).flatMap(({ region, tags }) =>
        tags === undefined ? [] : [region],
      ),
    );
    const regions = yield* Effect.forEach(
      entry.regions,
      ({ id }) =>
        Effect.gen(function* () {
          const [quests, containers, herbs, features, featured] = yield* Effect.all(
            [
              read(questsAtom(id)),
              read(containersAtom(id)),
              read(herbsAtom(id)),
              tagged.has(id) ? Effect.undefined : read(featuresAtom(id)),
              tagged.has(id) ? Effect.undefined : read(featuredContainersAtom(id)),
            ],
            { concurrency: "unbounded" },
          );
          return { id, quests, containers, herbs, features, featured };
        }),
      { concurrency: 2 },
    );
    return { entry, completionKeys, gwent, regions } satisfies JoinSources;
  });

// Read only while a save is joined or a stored source needs a re-join.
export const joinIndexAtom = atlasRuntime.atom((get) =>
  Effect.map(loadJoinSources(get.registry), (sources) => {
    const start = performance.now();
    const index = buildJoinIndex(sources);
    performance.measure("atlas:save-join-index", { start });
    return index;
  }),
);

export const atlasBuildAtom = atlasRuntime.atom(
  Effect.gen(function* () {
    const data = yield* AtlasData;
    return atlasBuildOf(yield* data.entry);
  }),
);

// A source joined under another build is joined again from its snapshot and written back.
// Progress files keep their entries but need the current build's untracked keys, as do older
// stored sources without a list.
export const rejoinAtom = atlasRuntime.atom((get) =>
  Effect.gen(function* () {
    const source = yield* get.result(saveSourceAtom);
    if (source === undefined) return;
    const atlasBuild = yield* get.result(atlasBuildAtom);
    const current = source.atlasBuild === atlasBuild;
    if (
      current &&
      source.untracked !== undefined &&
      (source.unreadContainers !== undefined || !needsContainerKeys(unreadParts(source)))
    )
      return;
    const index = yield* get.result(joinIndexAtom);
    const next =
      current || source.snapshot === undefined
        ? fillUntracked({ ...source, atlasBuild }, index)
        : yield* joinSave(source.snapshot, source.label, index, atlasBuild, source.syncedAt);
    yield* locked(
      Effect.flatMap(readSource, (stored) =>
        // Another tab or a sync may have written a newer source meanwhile.
        stored !== undefined &&
        stored.syncedAt === source.syncedAt &&
        sameSave(stored.label, source.label)
          ? attempt(() => idbSet(SAVE_SOURCE_KEY, encodeSource(next)))
          : Effect.void,
      ),
    );
  }),
);

export const pinnedChoiceOf = (source: SaveSource): SaveChoice => ({
  mode: "pinned",
  file: source.label.file,
  modified: source.label.modified,
  size: source.label.size,
  ...(source.label.imported === undefined ? {} : { imported: source.label.imported }),
});

// A progress file's save entries become the "From a progress file" source among the imported
// saves. `activate`: "always" for an import, "if-none" for the migration of old stored entries.
export const storeProgressFileSave = (
  options: Omit<Parameters<typeof progressFileSource>[0], "previous"> & {
    readonly activate: "always" | "if-none";
  },
) =>
  locked(
    Effect.gen(function* () {
      const imported = yield* readImported;
      const source = progressFileSource({
        ...options,
        previous: imported.find(isProgressFileSource),
      });
      yield* putImported(imported, source);
      const activated = options.activate === "always" || (yield* readSource) === undefined;
      if (activated) yield* attempt(() => idbSet(SAVE_SOURCE_KEY, encodeSource(source)));
      return { source, activated };
    }),
  );

// Stores a progress file's save entries and pins that source.
export const storeProgressFileAtom = Atom.fn(
  (options: Omit<Parameters<typeof storeProgressFileSave>[0], "activate">, get) =>
    Effect.tap(storeProgressFileSave({ ...options, activate: "always" }), ({ source }) =>
      Effect.sync(() => get.set(saveChoiceAtom, pinnedChoiceOf(source))),
    ),
);

// What an import changes, read before it writes and put back if the marks cannot be written.
export interface SavedSources {
  readonly source: SaveSource | undefined;
  readonly imported: ReadonlyArray<SaveSource>;
  readonly choice: SaveChoice;
}

export const snapshotSavesAtom = Atom.fn((_: void, get) =>
  Effect.map(Effect.all([readSource, readImported]), ([source, imported]): SavedSources => ({
    source,
    imported,
    choice: get(saveChoiceAtom),
  })),
);

export const restoreSavesAtom = Atom.fn((prior: SavedSources, get) =>
  locked(
    attempt(() =>
      Promise.all([
        prior.source === undefined
          ? del(SAVE_SOURCE_KEY)
          : idbSet(SAVE_SOURCE_KEY, encodeSource(prior.source)),
        idbSet(
          IMPORTED_SAVES_KEY,
          prior.imported.map((row) => encodeSource(row)),
        ),
      ]),
    ),
  ).pipe(Effect.tap(() => Effect.sync(() => get.set(saveChoiceAtom, prior.choice)))),
);

// Replace with a file that has no save entries: the "From a progress file" source goes, and if it
// was the one shown the choice falls back to the latest save.
export const clearProgressFileSave = locked(
  Effect.gen(function* () {
    const imported = yield* readImported;
    const rows = imported
      .filter((row) => !isProgressFileSource(row))
      .map((row) => encodeSource(row));
    if (rows.length !== imported.length) yield* attempt(() => idbSet(IMPORTED_SAVES_KEY, rows));
    const active = yield* readSource;
    const cleared = active !== undefined && isProgressFileSource(active);
    if (cleared) yield* attempt(() => del(SAVE_SOURCE_KEY));
    return cleared;
  }),
);

export const clearProgressFileAtom = Atom.fn((_: void, get) =>
  Effect.tap(clearProgressFileSave, (cleared) =>
    Effect.sync(() => {
      if (cleared) get.set(saveChoiceAtom, { mode: "latest" });
    }),
  ),
);

// A stand-in SaveFolder for the interface tests: the test sets the status, the listings and the
// sync events, and reads which actions were called.
import { Effect, Layer, PubSub, Schema, Stream, SubscriptionRef } from "effect";
import { AtomRegistry } from "effect/reactivity";
import { clear } from "idb-keyval";
import { folderRuntime } from "../../src/saves/folder-atoms.ts";
import {
  SaveFolder,
  type FolderStatus,
  type SaveListing,
  type SyncEvent,
} from "../../src/saves/folder.ts";
import { SaveSource } from "../../src/saves/progress.ts";
import {
  addImportedSave,
  forgetSaveSources,
  pinnedChoiceOf,
  saveChoiceAtom,
  writeSaveSource,
} from "../../src/saves/save-store.ts";

export const PLAYTHROUGH = "0123456789abcdef";
export const EARLIER = "fedcba9876543210";
// 9 Dec 2026, 22:29 local time, as the docs' example.
export const SAVED_AT = new Date(2026, 11, 9, 22, 29).getTime();

export const saveSource = (
  overrides: Partial<typeof SaveSource.Encoded> = {},
  label: Partial<typeof SaveSource.Encoded.label> = {},
): SaveSource =>
  Schema.decodeSync(SaveSource)({
    version: 1,
    atlasBuild: "fixture",
    label: {
      file: "QuickSave_1.sav",
      size: 1000,
      modified: SAVED_AT,
      kind: "quick",
      playthrough: PLAYTHROUGH,
      level: 20,
      region: "fixture-land",
      saveVersion: 68,
      ...label,
    },
    syncedAt: Date.now(),
    entries: {},
    unmatched: { quests: 1, objectives: 2, pins: 0, containers: 3 },
    player: { x: 0, y: 0, z: 0, yaw: 0 },
    knownTags: [],
    journalQuests: [],
    ...overrides,
  });

export const listing = (
  file: string,
  modified: number,
  read: SaveListing["read"],
  kind: SaveListing["kind"] = "auto",
): SaveListing => ({ file, size: 1000 + (modified % 1000), modified, kind, read });

export const readListing = (source: SaveSource, kind = source.label.kind): SaveListing => ({
  file: source.label.file,
  size: source.label.size,
  modified: source.label.modified,
  kind,
  read: { _tag: "Read", label: source.label },
});

export const resetSaves = async (): Promise<void> => {
  await clear();
  localStorage.removeItem("atlas.saveChoice");
};

export interface FolderStub {
  readonly layer: Layer.Layer<SaveFolder, never, AtomRegistry.AtomRegistry>;
  readonly setStatus: (status: FolderStatus) => void;
  readonly setList: (list: ReadonlyArray<SaveListing>) => void;
  readonly emit: (event: SyncEvent) => void;
  // A failing Forget, as an unreadable IndexedDB gives.
  readonly failForget: (fails: boolean) => void;
  readonly calls: {
    link: number;
    readonly linkPicked: Array<FileSystemDirectoryHandle>;
    reconnect: number;
    unlink: number;
    forget: number;
    readonly choose: Array<SaveListing | "latest" | "manual">;
    readonly imported: Array<File>;
  };
}

// `sources` answers a choice of a listing and an import with the source the real service would write.
export const folderStub = (
  initial: FolderStatus,
  sources: (file: string) => SaveSource | undefined = () => undefined,
): FolderStub => {
  const status = Effect.runSync(SubscriptionRef.make<FolderStatus>(initial));
  const list = Effect.runSync(SubscriptionRef.make<ReadonlyArray<SaveListing>>([]));
  const syncs = Effect.runSync(PubSub.unbounded<SyncEvent>());
  const calls: FolderStub["calls"] = {
    link: 0,
    linkPicked: [],
    reconnect: 0,
    unlink: 0,
    forget: 0,
    choose: [],
    imported: [],
  };
  let forgetFails = false;
  const layer = Layer.effect(
    SaveFolder,
    Effect.gen(function* () {
      const registry = yield* AtomRegistry.AtomRegistry;
      const pin = (source: SaveSource | undefined) =>
        Effect.gen(function* () {
          if (source === undefined) return;
          yield* Effect.orDie(writeSaveSource(source));
          registry.set(saveChoiceAtom, pinnedChoiceOf(source));
        });
      return SaveFolder.of({
        status: SubscriptionRef.changes(status),
        list: SubscriptionRef.changes(list),
        syncs: Stream.fromPubSub(syncs),
        link: Effect.sync(() => {
          calls.link += 1;
        }),
        linkPicked: (folder) =>
          Effect.sync(() => {
            calls.linkPicked.push(folder);
          }),
        reconnect: Effect.sync(() => {
          calls.reconnect += 1;
        }),
        unlink: Effect.sync(() => {
          calls.unlink += 1;
        }),
        choose: (choice) =>
          Effect.suspend(() => {
            calls.choose.push(choice);
            if (choice === "latest" || choice === "manual") {
              return Effect.andThen(
                Effect.sync(() => registry.set(saveChoiceAtom, { mode: choice })),
                choice === "manual" ? PubSub.publish(syncs, { _tag: "Cleared" }) : Effect.void,
              );
            }
            return pin(sources(choice.file));
          }),
        importFile: (file) =>
          Effect.suspend(() => {
            calls.imported.push(file);
            const source =
              sources(file.name) ?? saveSource({}, { file: file.name, imported: true });
            return Effect.as(
              Effect.andThen(
                Effect.andThen(Effect.orDie(addImportedSave(source)), pin(source)),
                PubSub.publish(syncs, { _tag: "Synced", source }),
              ),
              source,
            );
          }),
        forget: Effect.suspend(() => {
          calls.forget += 1;
          if (forgetFails) return Effect.die(new Error("IndexedDB unavailable"));
          return Effect.gen(function* () {
            yield* Effect.orDie(forgetSaveSources);
            registry.set(saveChoiceAtom, { mode: "latest" });
            yield* SubscriptionRef.set(status, { _tag: "Unlinked" });
            yield* PubSub.publish(syncs, { _tag: "Cleared" });
          });
        }),
      });
    }),
  );
  return {
    layer,
    setStatus: (next) => Effect.runSync(SubscriptionRef.set(status, next)),
    setList: (next) => Effect.runSync(SubscriptionRef.set(list, next)),
    emit: (event) => Effect.runSync(PubSub.publish(syncs, event)),
    failForget: (fails) => {
      forgetFails = fails;
    },
    calls,
  };
};

export const stubbedRegistry = (stub: FolderStub) =>
  AtomRegistry.make({ initialValues: [[folderRuntime.layer, stub.layer]] });

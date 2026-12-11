import { type Cause, Effect, Layer, Stream } from "effect";
import { AsyncResult, Atom } from "effect/reactivity";
import { SaveDecoderLive } from "./decoder-client.ts";
import {
  type FolderStatus,
  importedListing,
  SaveFolder,
  SaveFolderLive,
  type SaveListing,
  SaveJoinLive,
  SaveStoreLive,
  type SyncEvent,
} from "./folder.ts";
import { importedSavesAtom, saveLabelKey } from "./save-store.ts";

export const folderLayer = SaveFolderLive.pipe(
  Layer.provide(Layer.mergeAll(SaveDecoderLive, SaveStoreLive, SaveJoinLive)),
);

// The folder service lives while any of these atoms is mounted.
export const folderRuntime = Atom.runtime(folderLayer);

const withFolder = <A, E>(use: (folder: SaveFolder["Service"]) => Effect.Effect<A, E>) =>
  Effect.flatMap(SaveFolder, use);
const folderStream = <A>(pick: (folder: SaveFolder["Service"]) => Stream.Stream<A>) =>
  Stream.unwrap(withFolder((folder) => Effect.succeed(pick(folder))));

export const folderStatusAtom: Atom.Atom<
  AsyncResult.AsyncResult<FolderStatus, Cause.NoSuchElementError>
> = folderRuntime.atom(folderStream((folder) => folder.status));

const folderListAtom = folderRuntime.atom(folderStream((folder) => folder.list));

// The folder's listings while it is watched, otherwise the imported saves, so the picker works
// without folder access.
export const saveListAtom: Atom.Atom<ReadonlyArray<SaveListing>> = Atom.make((get) => {
  const status = get(folderStatusAtom);
  if (AsyncResult.isSuccess(status) && status.value._tag === "Watching") {
    const listed = get(folderListAtom);
    return AsyncResult.isSuccess(listed) ? listed.value : [];
  }
  const imported = get(importedSavesAtom);
  return AsyncResult.isSuccess(imported) ? imported.value.map(importedListing) : [];
});

// While a folder is watched, the imported saves it does not hold: the picker lists them apart.
export const importedApartAtom: Atom.Atom<ReadonlyArray<SaveListing>> = Atom.make((get) => {
  const status = get(folderStatusAtom);
  if (!AsyncResult.isSuccess(status) || status.value._tag !== "Watching") return [];
  const imported = get(importedSavesAtom);
  if (!AsyncResult.isSuccess(imported)) return [];
  const listed = get(folderListAtom);
  const inFolder = new Set(
    (AsyncResult.isSuccess(listed) ? listed.value : []).map((each) =>
      saveLabelKey(each.file, each.size, each.modified),
    ),
  );
  return imported.value
    .map(importedListing)
    .filter((each) => !inFolder.has(saveLabelKey(each.file, each.size, each.modified)));
});

const syncsAtom = folderRuntime.atom(folderStream((folder) => folder.syncs));

export const lastSyncAtom: Atom.Atom<SyncEvent | undefined> = Atom.make((get) => {
  const last = get(syncsAtom);
  return AsyncResult.isSuccess(last) ? last.value : undefined;
});

export const linkFolderAtom = folderRuntime.fn(() => withFolder((folder) => folder.link));
export const reconnectFolderAtom = folderRuntime.fn(() => withFolder((folder) => folder.reconnect));
export const unlinkFolderAtom = folderRuntime.fn(() => withFolder((folder) => folder.unlink));
export const chooseSaveAtom = folderRuntime.fn((choice: SaveListing | "latest" | "manual") =>
  withFolder((folder) => folder.choose(choice)),
);
export const forgetSaveProgressAtom = folderRuntime.fn(() => withFolder((folder) => folder.forget));
export const importSaveAtom = folderRuntime.fn((file: File) =>
  withFolder((folder) => folder.importFile(file)),
);

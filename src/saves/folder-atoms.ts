import { type Cause, Effect, Layer, Stream } from "effect";
import { type AsyncResult, Atom } from "effect/reactivity";
import { successOf } from "../data/atlas-data.ts";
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
  if (successOf(get(folderStatusAtom))?._tag === "Watching") {
    return successOf(get(folderListAtom)) ?? [];
  }
  return successOf(get(importedSavesAtom))?.map(importedListing) ?? [];
});

// While a folder is watched, the imported saves it does not hold: the picker lists them apart.
export const importedApartAtom: Atom.Atom<ReadonlyArray<SaveListing>> = Atom.make((get) => {
  if (successOf(get(folderStatusAtom))?._tag !== "Watching") return [];
  const imported = successOf(get(importedSavesAtom));
  if (imported === undefined) return [];
  const inFolder = new Set(successOf(get(folderListAtom))?.map(saveLabelKey));
  return imported.map(importedListing).filter((each) => !inFolder.has(saveLabelKey(each)));
});

const syncsAtom = folderRuntime.atom(folderStream((folder) => folder.syncs));

export const lastSyncAtom: Atom.Atom<SyncEvent | undefined> = Atom.make((get) => {
  return successOf(get(syncsAtom));
});

export const linkFolderAtom = folderRuntime.fn(() => withFolder((folder) => folder.link));
export const linkPickedFolderAtom = folderRuntime.fn((picked: FileSystemDirectoryHandle) =>
  withFolder((folder) => folder.linkPicked(picked)),
);
export const reconnectFolderAtom = folderRuntime.fn(() => withFolder((folder) => folder.reconnect));
export const unlinkFolderAtom = folderRuntime.fn(() => withFolder((folder) => folder.unlink));
export const chooseSaveAtom = folderRuntime.fn((choice: SaveListing | "latest" | "manual") =>
  withFolder((folder) => folder.choose(choice)),
);
export const forgetSaveProgressAtom = folderRuntime.fn(() => withFolder((folder) => folder.forget));
export const importSaveAtom = folderRuntime.fn((file: File) =>
  withFolder((folder) => folder.importFile(file)),
);

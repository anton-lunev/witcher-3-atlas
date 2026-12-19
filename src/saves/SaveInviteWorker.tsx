import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { importSaveAtom, lastSyncAtom, linkPickedFolderAtom } from "./folder-atoms.ts";
import type { ImportState } from "./save-import-context.ts";
import { joinIndexAtom } from "./save-store.ts";
import { importStatus, notReadReason, readSaveFile } from "./SaveStatus.tsx";

export type PickedSave =
  | { readonly kind: "folder"; readonly folder: FileSystemDirectoryHandle }
  | { readonly kind: "file"; readonly file: File };

// Strict Mode runs an effect twice; a pick is handed over once.
const handled = new WeakSet<PickedSave>();

// The invitation's pick, handed to the save code once it has loaded: the folder or the file was
// chosen within the click, as the pickers require. While mounted it keeps the folder watched.
export function SaveInviteWorker(props: { readonly picked: PickedSave }): ReactNode {
  const { t, i18n } = useTranslation();
  const link = useAtomSet(linkPickedFolderAtom, { mode: "promiseExit" });
  const importSave = useAtomSet(importSaveAtom, { mode: "promiseExit" });
  const last = useAtomValue(lastSyncAtom);
  useAtomValue(joinIndexAtom);
  const [state, setState] = useState<ImportState | { readonly kind: "linked" }>({
    kind: "importing",
  });
  useEffect(() => {
    const { picked } = props;
    if (handled.has(picked)) return;
    handled.add(picked);
    if (picked.kind === "folder") void link(picked.folder).then(() => setState({ kind: "linked" }));
    else void readSaveFile(importSave, picked.file).then(setState);
  }, [props, link, importSave]);
  // A linked folder reads its newest save; until that sync reports, the save is being read.
  const text =
    state.kind === "linked"
      ? (notReadReason(last, t) ?? (last === undefined ? t("save.syncing") : undefined))
      : importStatus(state, t, i18n.language);
  return text === undefined ? null : (
    <p role="status" className="text-w3-sub">
      {text}
    </p>
  );
}

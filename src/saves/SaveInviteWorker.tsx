import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { Exit } from "effect";
import { successOf } from "../data/atlas-data.ts";
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  folderStatusAtom,
  importSaveAtom,
  lastSyncAtom,
  linkPickedFolderAtom,
} from "./folder-atoms.ts";
import type { ImportState } from "./save-import-context.ts";
import { joinIndexAtom } from "./save-store.ts";
import { importStatus, notReadReason, readSaveFile } from "./SaveStatus.tsx";

export type PickedSave =
  | { readonly kind: "folder"; readonly folder: FileSystemDirectoryHandle }
  | { readonly kind: "file"; readonly file: File };

// Strict Mode runs an effect twice; a pick is handed over once.
const handled = new WeakSet<PickedSave>();

export function SaveInviteWorker(props: {
  readonly picked: PickedSave;
  readonly onHandled: () => void;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const link = useAtomSet(linkPickedFolderAtom, { mode: "promiseExit" });
  const importSave = useAtomSet(importSaveAtom, { mode: "promiseExit" });
  const status = successOf(useAtomValue(folderStatusAtom));
  const last = useAtomValue(lastSyncAtom);
  useAtomValue(joinIndexAtom);
  const [state, setState] = useState<
    ImportState | { readonly kind: "linked" } | { readonly kind: "denied" }
  >({
    kind: "importing",
  });
  useEffect(() => {
    const { picked } = props;
    if (handled.has(picked)) return;
    handled.add(picked);
    const task =
      picked.kind === "folder"
        ? link(picked.folder).then((exit) =>
            setState({ kind: Exit.isSuccess(exit) ? "linked" : "denied" }),
          )
        : readSaveFile(importSave, picked.file).then(setState);
    void task.then(props.onHandled);
  }, [props, link, importSave]);
  if (state.kind === "denied") return t("save.folderDenied");
  if (state.kind === "linked") {
    if (status?._tag === "Unlinked" || status?._tag === "NeedsPermission")
      return t("save.folderDenied");
    if (last?._tag === "KeptLast") return t("save.noReadableSave");
    return notReadReason(last, t) ?? t("save.syncing");
  }
  return importStatus(state, t, i18n.language);
}

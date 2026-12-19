import { useAtom, useAtomValue } from "@effect/atom-react";
import { FileInput, FileInputTrigger } from "@ui-sdk/react/file-input";
import { AsyncResult } from "effect/reactivity";
import { HardDriveDownloadIcon, XIcon } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
import { saveInviteDismissedAtom } from "../state/preferences.ts";
import { PRIMARY_ACTION } from "../ui/classes.ts";
import { warm } from "../ui/prepare.ts";
import { saveSourceAtom } from "./save-store.ts";
import type { PickedSave } from "./SaveInviteWorker.tsx";
import { loadSaveUi, useSaveUi } from "./use-save-ui.ts";

// "Fill this in from your game", under the Completion row while no save is linked (docs/ui.md
// 6.24). The pickers need the click's user activation, so the folder or the file is picked here
// and handed to the save code, which loads only then.
export function SaveInvite(): ReactNode {
  const { t } = useTranslation();
  const source = useAtomValue(saveSourceAtom);
  const [dismissed, setDismissed] = useAtom(saveInviteDismissedAtom);
  const [picked, setPicked] = useState<PickedSave>();
  const saveUi = useSaveUi(picked !== undefined);
  const title = useId();
  // While the store is read, a visitor with a save would see the invitation flash.
  if (dismissed || !AsyncResult.isSuccess(source) || source.value !== undefined) return null;
  const picker = globalThis.showDirectoryPicker;
  const linkLabel = t("save.invite.linkLabel");
  return (
    <div
      role="group"
      aria-labelledby={title}
      className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 border border-w3-frame bg-w3-list-band ps-3.25 pe-1 pt-1 pb-2 w3-type-counter"
    >
      <HardDriveDownloadIcon aria-hidden="true" className="size-4 shrink-0 text-w3-title" />
      <p id={title} className="pt-px text-w3-title">
        {t("save.invite.title")}
      </p>
      <Button
        variant="header"
        className="size-10 pointer-coarse:size-11"
        aria-label={t("save.invite.dismiss")}
        onClick={() => setDismissed(true)}
      >
        <XIcon aria-hidden="true" className="size-4" />
      </Button>
      <div className="col-span-2 col-start-2 grid justify-items-start gap-2 pe-1.75">
        <p className="text-w3-sub">{t("save.invite.text")}</p>
        {picker === undefined ? (
          <FileInput
            aria-label={t("save.invite.file")}
            accept=".sav"
            value={[]}
            onValueChange={([file], details) => {
              // The input never holds the file: the save code reads it at once.
              details.cancel();
              if (file === undefined) return;
              warm(loadSaveUi());
              setPicked({ kind: "file", file });
            }}
          >
            <FileInputTrigger render={<Button className={PRIMARY_ACTION} aria-label={linkLabel} />}>
              {t("save.invite.link")}
            </FileInputTrigger>
          </FileInput>
        ) : (
          <Button
            className={PRIMARY_ACTION}
            aria-label={linkLabel}
            onClick={() => {
              warm(loadSaveUi());
              void picker({ mode: "read", id: "w3-saves" }).then(
                (folder) => setPicked({ kind: "folder", folder }),
                // Dismissed: nothing to link.
                () => undefined,
              );
            }}
          >
            {t("save.invite.link")}
          </Button>
        )}
        {picked === undefined ? null : saveUi === undefined ? (
          <p role="status" className="text-w3-sub">
            {t("save.syncing")}
          </p>
        ) : (
          <saveUi.SaveInviteWorker picked={picked} />
        )}
      </div>
    </div>
  );
}

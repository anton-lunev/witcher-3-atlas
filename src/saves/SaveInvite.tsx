import { useAtomSet, useAtomValue } from "@effect/atom-react";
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

export function SaveInvite(): ReactNode {
  const source = useAtomValue(saveSourceAtom);
  const dismissed = useAtomValue(saveInviteDismissedAtom);
  // Wait for IndexedDB so a returning visitor never sees the invitation flash.
  if (dismissed || !AsyncResult.isSuccess(source) || source.value !== undefined) return null;
  return <Invitation />;
}

function Invitation(): ReactNode {
  const { t } = useTranslation();
  const setDismissed = useAtomSet(saveInviteDismissedAtom);
  const [picked, setPicked] = useState<PickedSave>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<"folderDenied" | "notSave" | "loadFailed">();
  const saveUi = useSaveUi(picked !== undefined);
  const failure = {
    notSave: t("save.notSave"),
    folderDenied: t("save.folderDenied"),
    loadFailed: t("save.loadFailed"),
  };
  const title = useId();
  const picker = globalThis.showDirectoryPicker;
  const linkLabel = t("save.invite.linkLabel");
  const linkClass = `${PRIMARY_ACTION} lg:px-1.5 lg:tracking-tight`;
  async function read(pick: PickedSave) {
    setBusy(true);
    setError(undefined);
    setPicked(undefined);
    try {
      await loadSaveUi();
      setPicked(pick);
    } catch {
      setError("loadFailed");
      setBusy(false);
    }
  }
  return (
    <div
      role="group"
      aria-labelledby={title}
      className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 border border-w3-frame bg-w3-list-band ps-3.25 pe-1 pt-1 pb-2 w3-type-counter lg:grid-cols-[auto_minmax(0,1fr)_auto_auto]"
    >
      <HardDriveDownloadIcon aria-hidden="true" className="size-4 text-w3-title" />
      <p
        id={title}
        className="pt-px text-w3-title lg:tracking-tight lg:max-2xl:[&:lang(ru)]:text-base"
      >
        {t("save.invite.title")}
      </p>
      <p className="col-start-2 -col-end-1 row-start-2 pe-1.75 text-w3-sub lg:text-base/5 lg:max-2xl:[&:lang(ru)]:text-sm/5 lg:max-2xl:[&:lang(ru)]:tracking-tight">
        {t("save.invite.text")}
      </p>
      <div className="col-span-2 col-start-2 mt-2 justify-self-start lg:col-span-1 lg:col-start-3 lg:row-start-1 lg:mt-0">
        {picker === undefined ? (
          <FileInput
            aria-label={t("save.invite.file")}
            accept=".sav"
            disabled={busy}
            value={[]}
            onReject={() => {
              setPicked(undefined);
              setError("notSave");
            }}
            onValueChange={([file], details) => {
              // Keep the input empty so choosing the same file retries a failed read.
              details.cancel();
              if (file !== undefined) void read({ kind: "file", file });
            }}
          >
            <FileInputTrigger render={<Button className={linkClass} aria-label={linkLabel} />}>
              {t("save.invite.link")}
            </FileInputTrigger>
          </FileInput>
        ) : (
          <Button
            className={linkClass}
            aria-label={linkLabel}
            disabled={busy}
            onClick={async () => {
              setError(undefined);
              // Directory pickers need the click's activation, even on a cold chunk load.
              try {
                const selection = picker({ mode: "read", id: "w3-saves" });
                warm(loadSaveUi());
                await read({ kind: "folder", folder: await selection });
              } catch (cause) {
                if (!(cause instanceof DOMException && cause.name === "AbortError")) {
                  setPicked(undefined);
                  setError("folderDenied");
                }
              }
            }}
          >
            {t("save.invite.link")}
          </Button>
        )}
      </div>
      <Button
        variant="header"
        className="col-start-3 row-start-1 size-10 self-start lg:col-start-4 pointer-coarse:size-11"
        aria-label={t("save.invite.dismiss")}
        onClick={() => setDismissed(true)}
      >
        <XIcon aria-hidden="true" className="size-4" />
      </Button>
      <div className="col-start-2 -col-end-1 pe-1.75 text-w3-sub empty:hidden" role="status">
        {error !== undefined ? (
          failure[error]
        ) : picked !== undefined && saveUi !== undefined ? (
          <saveUi.SaveInviteWorker picked={picked} onHandled={() => setBusy(false)} />
        ) : busy ? (
          t("save.syncing")
        ) : null}
      </div>
    </div>
  );
}

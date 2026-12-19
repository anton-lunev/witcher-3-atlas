import { useAtomValue } from "@effect/atom-react";
import { FileInput, FileInputTrigger } from "@ui-sdk/react/file-input";
import { AsyncResult } from "effect/reactivity";
import { HardDriveDownloadIcon } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
import { PRIMARY_ACTION } from "../ui/classes.ts";
import { warm } from "../ui/prepare.ts";
import { ProgressButton } from "../ui/ProgressButton.tsx";
import { saveSourceAtom } from "./save-store.ts";
import type { PickedSave } from "./SaveInviteWorker.tsx";
import { loadSaveUi, useSaveUi } from "./use-save-ui.ts";

// The main way to link a save, so it has no dismiss (owner, 2026-12-18; docs/ui.md 6.24).
export function SaveInvite(props: { readonly onOpenSettings: () => void }): ReactNode {
  const source = useAtomValue(saveSourceAtom);
  // Wait for IndexedDB so a returning visitor never sees the invitation flash.
  if (!AsyncResult.isSuccess(source) || source.value !== undefined) return null;
  return <Invitation onOpenSettings={props.onOpenSettings} />;
}

function Invitation(props: { readonly onOpenSettings: () => void }): ReactNode {
  const { t } = useTranslation();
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
  const linkClass = `${PRIMARY_ACTION} max-lg:w-full lg:px-1.5 lg:tracking-tight`;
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
      className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 border border-w3-frame bg-w3-list-band ps-3.25 pe-1 pt-1 pb-2 w3-type-counter lg:grid-cols-[auto_minmax(0,1fr)_auto_auto] lg:py-2"
    >
      <HardDriveDownloadIcon aria-hidden="true" className="size-4 text-w3-title" />
      <p
        id={title}
        className="pt-px text-w3-title lg:tracking-tight lg:max-2xl:[&:lang(ru)]:text-base"
      >
        {t("save.invite.title")}
      </p>
      <p className="col-start-2 -col-end-1 row-start-2 pe-1.75 text-w3-sub lg:col-end-3 lg:pe-0 lg:text-base/5 lg:max-2xl:[&:lang(ru)]:text-sm/5 lg:max-2xl:[&:lang(ru)]:tracking-tight">
        {t("save.invite.text")}
      </p>
      {/* Phones: full width under the text; from 64 rem centred across both lines of text. */}
      <div className="col-span-2 col-start-2 row-start-3 mt-2 lg:col-span-1 lg:col-start-3 lg:row-span-2 lg:row-start-1 lg:mt-0">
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
      <ProgressButton
        className="col-start-3 row-start-1 size-10 self-start lg:col-start-4 lg:row-span-2 lg:self-center"
        onOpen={props.onOpenSettings}
      />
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

import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { FileInput, FileInputDropzone, FileInputTrigger } from "@ui-sdk/react/file-input";
import { AsyncResult } from "effect/reactivity";
import { useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "../components/ui/dialog.tsx";
import type { AtlasEntry } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { progressFileOf, splitProgress } from "../saves/progress.ts";
import { SaveImportContext, type ImportState } from "../saves/save-import-context.ts";
import { onIntent } from "../data/prefetch.ts";
import { warm } from "./prepare.ts";
import { loadSaveUi, useSaveUi } from "../saves/use-save-ui.ts";
import {
  clearProgressFileAtom,
  restoreSavesAtom,
  saveSourceAtom,
  snapshotSavesAtom,
  storeProgressFileAtom,
} from "../saves/save-store.ts";
import { validateImportAtom } from "../state/progress-import.ts";
import { atlasBuildOf, decodeProgressFile, mergeProgress } from "../state/progress-model.ts";
import { editProgressAtom, progressStorageAtom } from "../state/progress-storage.ts";
import { CONTROL, DIALOG_MESSAGE, TOOLBAR_INSET, DIALOG_TITLE, TEXT_BUTTON } from "./classes.ts";
import { DialogFooter, GameDialogPanel } from "./GameDialog.tsx";
import { ProgressNotice } from "./ProgressNotice.tsx";

const IMPORT_LIMIT_MIB = 4;
const IMPORT_LIMIT = IMPORT_LIMIT_MIB * 1024 * 1024;

export function ProgressSettings(props: {
  readonly atlas: AtlasEntry | undefined;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}): ReactNode {
  const { t } = useTranslation();
  const [pending, setPending] = useState(false);
  const atlasBuild = props.atlas === undefined ? undefined : atlasBuildOf(props.atlas);
  return (
    <Dialog
      open={props.open}
      container={props.open ? document.body : null}
      onOpenChange={(open) => {
        if (!pending) props.onOpenChange(open);
      }}
    >
      <DialogTrigger
        {...onIntent(() => warm(loadSaveUi()))}
        aria-label={t("progress.settings")}
        className={`${CONTROL} w3-sel-map relative w-full cursor-pointer ${TOOLBAR_INSET} transition-colors ease-out`}
      >
        <span className="max-lg:hidden">{t("progress.settings")}</span>
        <span className="lg:hidden">{t("progress.settingsLabel")}</span>
      </DialogTrigger>
      {props.open ? (
        <ProgressDialog
          atlasBuild={atlasBuild}
          pending={pending}
          setPending={setPending}
          onLeave={() => props.onOpenChange(false)}
        />
      ) : null}
    </Dialog>
  );
}

type ImportStatus =
  | { readonly kind: "invalid" | "unavailable" | "reset" | "tooLarge" }
  | {
      readonly kind: "imported";
      readonly imported: number;
      readonly skipped: ReadonlyArray<string>;
      readonly skippedCount: number;
      readonly differentBuild: boolean;
    };

function ProgressDialog({
  atlasBuild,
  pending,
  setPending,
  onLeave,
}: {
  readonly atlasBuild: string | undefined;
  readonly pending: boolean;
  readonly setPending: (pending: boolean) => void;
  readonly onLeave: () => void;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const storage = useAtomValue(progressStorageAtom);
  const edit = useAtomValue(editProgressAtom);
  const writable = edit !== undefined && storage.writable;
  const resettable = edit !== undefined && storage.resettable;
  const validate = useAtomSet(validateImportAtom, { mode: "promise" });
  const storeSave = useAtomSet(storeProgressFileAtom, { mode: "promise" });
  const clearProgressFile = useAtomSet(clearProgressFileAtom, { mode: "promise" });
  const snapshotSaves = useAtomSet(snapshotSavesAtom, { mode: "promise" });
  const restoreSaves = useAtomSet(restoreSavesAtom, { mode: "promise" });
  const sourceResult = useAtomValue(saveSourceAtom);
  const source = AsyncResult.isSuccess(sourceResult) ? sourceResult.value : undefined;
  const fileHint = useId();
  const [files, setFiles] = useState<Array<File>>([]);
  const [status, setStatus] = useState<ImportStatus>();
  const [confirmReset, setConfirmReset] = useState(false);
  const [saveImportState, setSaveImportState] = useState<ImportState>({ kind: "idle" });
  const [queuedSave, setQueuedSave] = useState<File>();
  const saveUi = useSaveUi(true);
  const [file] = files;
  const exportRaw =
    storage.status === "future" || storage.status === "invalid" ? storage.raw : undefined;
  const exportFile = (): void => {
    if (atlasBuild === undefined && exportRaw === undefined) return;
    const text =
      exportRaw ??
      (atlasBuild === undefined
        ? undefined
        : JSON.stringify(progressFileOf(storage.progress, source, atlasBuild)));
    if (text === undefined) return;
    const data = new Blob([text], { type: "application/json" });
    const url = URL.createObjectURL(data);
    const link = document.createElement("a");
    link.href = url;
    link.download = "witcher-3-atlas-progress.json";
    link.click();
    // Let the download read the object URL before releasing it.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };
  const applyImport = async (
    file: File,
    replace: boolean,
    write: NonNullable<typeof edit>,
  ): Promise<void> => {
    try {
      const incoming = decodeProgressFile(await file.text());
      if (incoming === undefined) {
        setStatus({ kind: "invalid" });
        return;
      }
      const result = await validate(incoming);
      // Each source takes its own half of the file; neither touches the other source. The save,
      // the larger write, goes first, and a marks write that fails puts the saves and the pin back.
      const { manual, save } = splitProgress(result.progress);
      const prior = await snapshotSaves();
      const putBack = () => restoreSaves(prior).catch(() => undefined);
      let written = false;
      try {
        if (Object.keys(save).length > 0) {
          await storeSave({
            save,
            label: incoming.save,
            replace,
            atlasBuild: incoming.atlasBuild,
            now: Date.now(),
          });
        } else if (replace) await clearProgressFile();
        written = await write((current) => (replace ? manual : mergeProgress(current, manual)));
      } catch {
        // The throw is shown below, once the saves are back.
      }
      if (!written) {
        await putBack();
        setStatus({ kind: "unavailable" });
        return;
      }
      setFiles([]);
      setStatus({
        kind: "imported",
        imported: result.imported,
        skipped: result.skipped,
        skippedCount: result.skippedCount,
        differentBuild: atlasBuild !== undefined && incoming.atlasBuild !== atlasBuild,
      });
    } catch {
      setStatus({ kind: "unavailable" });
    }
  };
  const importFile = async (replace: boolean): Promise<void> => {
    if (!(file instanceof File) || pending || !writable) return;
    if (file.size > IMPORT_LIMIT) {
      setStatus({ kind: "tooLarge" });
      return;
    }
    setPending(true);
    setStatus(undefined);
    await applyImport(file, replace, edit).finally(() => setPending(false));
  };
  const clear = async (): Promise<void> => {
    if (!resettable || pending) return;
    setPending(true);
    setStatus(undefined);
    const cleared = await edit("reset");
    setPending(false);
    setConfirmReset(false);
    if (cleared) setStatus({ kind: "reset" });
  };
  const message =
    status?.kind === "imported"
      ? t("progress.imported", {
          count: status.imported,
          number: formatNumber(status.imported, i18n.language),
        })
      : status?.kind === "tooLarge"
        ? t("progress.tooLarge", { size: formatNumber(IMPORT_LIMIT_MIB, i18n.language) })
        : status?.kind === "invalid"
          ? t("progress.invalid")
          : status?.kind === "unavailable"
            ? t("progress.unavailable")
            : status?.kind === "reset"
              ? t("progress.resetDone")
              : pending && !confirmReset
                ? t("progress.importing")
                : undefined;
  const savePending = saveImportState.kind === "importing";
  return (
    <DialogContent
      initialFocus="content"
      showCloseButton={false}
      className="z-50 w-auto max-w-none gap-0 rounded-none bg-transparent p-0 ring-0 sm:max-w-none data-open:animate-none data-closed:animate-none"
    >
      <GameDialogPanel
        className="max-h-w3-dialog-height w-w3-viewport-inner max-w-w3-dialog overflow-y-auto"
        title={<DialogTitle className={DIALOG_TITLE}>{t("progress.title")}</DialogTitle>}
      >
        <FileInput
          aria-label={t("save.importFile")}
          accept=".sav"
          disabled={savePending}
          value={[]}
          onValueChange={([dropped], details) => {
            // The input never holds the file: the import reads it at once.
            details.cancel();
            if (dropped !== undefined) setQueuedSave(dropped);
          }}
          onReject={(rejected) => {
            const progress = rejected.find(({ file: each }) => /\.json$/iu.test(each.name));
            if (progress === undefined) {
              setSaveImportState({ kind: "notSave" });
              return;
            }
            setSaveImportState({ kind: "idle" });
            if (!writable || pending || confirmReset) return;
            setFiles([progress.file]);
            setStatus(undefined);
          }}
        >
          <FileInputDropzone className="contents">
            <SaveImportContext value={{ state: saveImportState, pending: savePending }}>
              {saveUi === undefined ? null : (
                <saveUi.SaveImportWorker
                  file={queuedSave}
                  onStateChange={setSaveImportState}
                  onHandled={() => setQueuedSave(undefined)}
                />
              )}
              <div className="grid gap-3 px-3 pb-3 sm:px-6 sm:pb-5">
                <DialogDescription className={DIALOG_MESSAGE}>
                  {t("progress.description")}
                </DialogDescription>
                <ProgressNotice />
                <div className="flex flex-wrap gap-2.5">
                  <Button
                    className={TEXT_BUTTON}
                    disabled={
                      storage.status === "loading" ||
                      storage.status === "unavailable" ||
                      (atlasBuild === undefined && exportRaw === undefined)
                    }
                    onClick={exportFile}
                  >
                    {t("progress.export")}
                  </Button>
                  <FileInput
                    aria-label={t("progress.importFile")}
                    accept=".json,application/json"
                    maxSize={IMPORT_LIMIT}
                    disabled={!writable || pending || confirmReset}
                    value={files}
                    onValueChange={(next) => {
                      setFiles(next);
                      setStatus(undefined);
                    }}
                    onReject={(rejected) => {
                      setFiles([]);
                      setStatus({
                        kind: rejected.some(({ reasons }) => reasons.includes("file-too-large"))
                          ? "tooLarge"
                          : "invalid",
                      });
                    }}
                  >
                    <FileInputTrigger render={<Button className={TEXT_BUTTON} />}>
                      {t("progress.chooseFile")}
                    </FileInputTrigger>
                  </FileInput>
                </div>
                {file === undefined ? null : (
                  <p className="break-all w3-type-counter">{file.name}</p>
                )}
                <div className="flex flex-wrap gap-2.5">
                  <Button
                    className={TEXT_BUTTON}
                    disabled={!writable || file === undefined || pending || confirmReset}
                    aria-describedby={file === undefined ? fileHint : undefined}
                    onClick={() => void importFile(false)}
                  >
                    {t("progress.merge")}
                  </Button>
                  <Button
                    className={TEXT_BUTTON}
                    disabled={!writable || file === undefined || pending || confirmReset}
                    data-agent-confirm={t("progress.confirmReplace")}
                    aria-describedby={file === undefined ? fileHint : undefined}
                    onClick={() => void importFile(true)}
                  >
                    {t("progress.replace")}
                  </Button>
                </div>
                {file === undefined && writable ? (
                  <p id={fileHint} className="text-w3-sub w3-type-counter">
                    {t("progress.chooseFirst")}
                  </p>
                ) : null}
                <div role="status" className="grid gap-1 w3-type-counter">
                  {message === undefined ? null : <p>{message}</p>}
                  {status?.kind === "imported" && status.differentBuild ? (
                    <p>{t("progress.differentBuild")}</p>
                  ) : null}
                  {status?.kind === "imported" && status.skippedCount > 0 ? (
                    <p>
                      {t("progress.skipped", {
                        count: status.skippedCount,
                        number: formatNumber(status.skippedCount, i18n.language),
                      })}
                    </p>
                  ) : null}
                </div>
                {status?.kind === "imported" && status.skipped.length > 0 ? (
                  <ul className="max-h-24 overflow-y-auto break-all w3-type-counter">
                    {status.skipped.map((id) => (
                      <li key={id}>{id}</li>
                    ))}
                  </ul>
                ) : null}
                {saveUi === undefined ? null : (
                  <>
                    <saveUi.SaveSection />
                    <saveUi.CharacterPanel onLeave={onLeave} />
                  </>
                )}
                <DialogFooter
                  note={
                    confirmReset ? (
                      <p className="w3-type-counter">{t("progress.confirmReset")}</p>
                    ) : undefined
                  }
                  actions={
                    confirmReset ? (
                      <>
                        <Button
                          className={TEXT_BUTTON}
                          disabled={pending}
                          onClick={() => setConfirmReset(false)}
                        >
                          {t("progress.keep")}
                        </Button>
                        <Button
                          className={TEXT_BUTTON}
                          data-agent-confirm={t("progress.confirmReset")}
                          disabled={!resettable || pending}
                          onClick={() => void clear()}
                        >
                          {t("progress.clear")}
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button
                          className={TEXT_BUTTON}
                          disabled={!resettable || pending}
                          onClick={() => setConfirmReset(true)}
                        >
                          {t("progress.reset")}
                        </Button>
                        {saveUi === undefined ? null : (
                          <saveUi.ForgetSaveProgress
                            disabled={pending}
                            onDone={() => setStatus(undefined)}
                          />
                        )}
                      </>
                    )
                  }
                  close={
                    <DialogClose
                      className={TEXT_BUTTON}
                      disabled={pending}
                      aria-label={t("progress.closeLabel")}
                    >
                      {t("progress.close")}
                    </DialogClose>
                  }
                />
              </div>
            </SaveImportContext>
          </FileInputDropzone>
        </FileInput>
      </GameDialogPanel>
    </DialogContent>
  );
}

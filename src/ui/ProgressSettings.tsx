import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { FileInput, FileInputDropzone, FileInputTrigger } from "@ui-sdk/react/file-input";
import { successOf } from "../data/atlas-data.ts";
import { useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button, buttonVariants } from "../components/ui/button.tsx";
import {
  DialogClose,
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
import { atlasBuildOf, decodeProgressFile } from "../state/progress-model.ts";
import { editProgressAtom, progressStorageAtom } from "../state/progress-storage.ts";
import { DESTRUCTIVE_ACTION, DIALOG_TITLE, SECTION_HEADING } from "./classes.ts";
import { DialogFooter, GameDialog, GameDialogPanel } from "./GameDialog.tsx";
import { ProgressNotice } from "./ProgressNotice.tsx";

const IMPORT_LIMIT_MIB = 4;
const IMPORT_LIMIT = IMPORT_LIMIT_MIB * 1024 * 1024;
const SECTION = `${SECTION_HEADING} uppercase`;
const BODY = "text-w3-text w3-type-counter";

export function ProgressSettings(props: {
  readonly atlas: AtlasEntry | undefined;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}): ReactNode {
  const { t } = useTranslation();
  const [pending, setPending] = useState(false);
  const atlasBuild = props.atlas === undefined ? undefined : atlasBuildOf(props.atlas);
  return (
    <GameDialog
      open={props.open}
      mount="body"
      onOpenChange={(open, details) => {
        if (pending) details.cancel();
        else props.onOpenChange(open);
      }}
      trigger={
        <DialogTrigger
          {...onIntent(() => warm(loadSaveUi()))}
          aria-label={t("progress.settings")}
          className={buttonVariants({ variant: "toolbar", className: "w-full" })}
        >
          <span className="max-lg:hidden">{t("progress.settings")}</span>
          <span className="lg:hidden">{t("progress.settingsLabel")}</span>
        </DialogTrigger>
      }
      initialFocus="content"
    >
      <ProgressDialog
        atlasBuild={atlasBuild}
        pending={pending}
        setPending={setPending}
        onLeave={() => props.onOpenChange(false)}
      />
    </GameDialog>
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
  const source = successOf(useAtomValue(saveSourceAtom));
  const saveHeading = useId();
  const marksHeading = useId();
  const [files, setFiles] = useState<Array<File>>([]);
  const [status, setStatus] = useState<ImportStatus>();
  const [confirmReset, setConfirmReset] = useState(false);
  const [saveImportState, setSaveImportState] = useState<ImportState>({ kind: "idle" });
  const [queuedSave, setQueuedSave] = useState<File>();
  // A progress import can roll back the save list, so the two imports must not overlap.
  const busy = pending || queuedSave !== undefined;
  const saveUi = useSaveUi(true);
  const [file] = files;
  const exportRaw =
    storage.status === "future" || storage.status === "invalid" ? storage.raw : undefined;
  const exportFile = (): void => {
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
  ): Promise<ImportStatus> => {
    try {
      const incoming = decodeProgressFile(await file.text());
      if (incoming === undefined) return { kind: "invalid" };
      const result = await validate(incoming);
      // Each source takes its own half of the file; neither touches the other source. The save,
      // the larger write, goes first, and a marks write that fails puts the saves and the pin back.
      const { manual, save } = splitProgress(result.progress);
      const prior = await snapshotSaves();
      const putBack = () => restoreSaves(prior).catch(() => undefined);
      let written = false;
      try {
        // A partial save can have no positive entries and still carry unread parts.
        if (Object.keys(save).length > 0 || result.preserve !== undefined) {
          await storeSave({
            save,
            label: incoming.save,
            index: result.index,
            replace,
            atlasBuild: incoming.atlasBuild,
            now: Date.now(),
          });
        } else if (replace) await clearProgressFile();
        written = await write({ manual, save, replace, preserve: result.preserve });
      } catch {
        // The throw is shown below, once the saves are back.
      }
      if (!written) {
        await putBack();
        return { kind: "unavailable" };
      }
      return {
        kind: "imported",
        imported: result.imported,
        skipped: result.skipped,
        skippedCount: result.skippedCount,
        differentBuild: atlasBuild !== undefined && incoming.atlasBuild !== atlasBuild,
      };
    } catch {
      return { kind: "unavailable" };
    }
  };
  const importFile = async (replace: boolean): Promise<void> => {
    if (!(file instanceof File) || busy || !writable) return;
    if (file.size > IMPORT_LIMIT) {
      setStatus({ kind: "tooLarge" });
      return;
    }
    setPending(true);
    setStatus(undefined);
    const next = await applyImport(file, replace, edit);
    // A promise callback between these updates can show the result with Close still disabled.
    if (next.kind === "imported") setFiles([]);
    setPending(false);
    setStatus(next);
  };
  const clear = async (): Promise<void> => {
    if (!resettable || busy) return;
    setPending(true);
    setStatus(undefined);
    const cleared = await edit("reset");
    setPending(false);
    setConfirmReset(false);
    if (cleared) setStatus({ kind: "reset" });
  };
  function importMessage() {
    switch (status?.kind) {
      case "imported":
        return t("progress.imported", {
          count: status.imported,
          number: formatNumber(status.imported, i18n.language),
        });
      case "tooLarge":
        return t("progress.tooLarge", { size: formatNumber(IMPORT_LIMIT_MIB, i18n.language) });
      case "invalid":
        return t("progress.invalid");
      case "unavailable":
        return t("progress.unavailable");
      case "reset":
        return t("progress.resetDone");
      default:
        return pending && !confirmReset && saveImportState.kind !== "importing"
          ? t("progress.importing")
          : undefined;
    }
  }
  const message = importMessage();
  return (
    <GameDialogPanel
      size="message"
      title={<DialogTitle className={DIALOG_TITLE}>{t("progress.title")}</DialogTitle>}
    >
      <FileInput
        aria-label={t("save.importFile")}
        accept=".sav"
        disabled={busy}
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
          <SaveImportContext value={{ state: saveImportState, pending: busy }}>
            {saveUi === undefined ? null : (
              <saveUi.SaveImportWorker
                file={queuedSave}
                onStateChange={(next) => {
                  setPending(next.kind === "importing");
                  setSaveImportState(next);
                }}
                onHandled={() => setQueuedSave(undefined)}
              />
            )}
            <div className="grid gap-3 px-3 pb-3 sm:px-6 sm:pb-5">
              <section aria-labelledby={saveHeading} className="grid gap-2">
                <h3 id={saveHeading} className={SECTION}>
                  {t("save.section")}
                </h3>
                <DialogDescription className={BODY}>{t("save.intro")}</DialogDescription>
                {saveUi === undefined ? null : (
                  <>
                    <saveUi.SaveSection />
                    <saveUi.CharacterPanel onLeave={onLeave} />
                  </>
                )}
              </section>
              <section
                aria-labelledby={marksHeading}
                className="grid gap-2 border-t border-w3-frame pt-3"
              >
                <h3 id={marksHeading} className={SECTION}>
                  {t("progress.marksHeading")}
                </h3>
                <p className={BODY}>{t("progress.marksDescription")}</p>
                <ProgressNotice />
                <div className="flex flex-wrap gap-2.5">
                  <Button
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
                    <FileInputTrigger render={<Button />}>
                      {t("progress.chooseFile")}
                    </FileInputTrigger>
                  </FileInput>
                </div>
                {/* Merge and Replace need a file, so they wait for one. */}
                {file === undefined ? null : (
                  <>
                    <p className="break-all w3-type-counter">{file.name}</p>
                    <div className="flex flex-wrap gap-2.5">
                      <Button
                        disabled={!writable || busy || confirmReset}
                        onClick={() => void importFile(false)}
                      >
                        {t("progress.merge")}
                      </Button>
                      <Button
                        disabled={!writable || busy || confirmReset}
                        data-agent-confirm={t("progress.confirmReplace")}
                        onClick={() => void importFile(true)}
                      >
                        {t("progress.replace")}
                      </Button>
                    </div>
                  </>
                )}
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
              </section>
              <DialogFooter
                note={
                  confirmReset ? (
                    <p className="w3-type-counter">{t("progress.confirmReset")}</p>
                  ) : undefined
                }
                actions={
                  confirmReset ? (
                    <>
                      <Button disabled={pending} onClick={() => setConfirmReset(false)}>
                        {t("progress.keep")}
                      </Button>
                      <Button
                        className={DESTRUCTIVE_ACTION}
                        data-agent-confirm={t("progress.confirmReset")}
                        disabled={!resettable || busy}
                        onClick={() => void clear()}
                      >
                        {t("progress.clear")}
                      </Button>
                    </>
                  ) : (
                    <Button
                      className={DESTRUCTIVE_ACTION}
                      disabled={!resettable || busy}
                      onClick={() => setConfirmReset(true)}
                    >
                      {t("progress.reset")}
                    </Button>
                  )
                }
                close={
                  <DialogClose
                    className={buttonVariants()}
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
  );
}

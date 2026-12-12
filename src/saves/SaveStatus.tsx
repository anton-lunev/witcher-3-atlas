import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { FileInput, FileInputDropzone, FileInputTrigger } from "@ui-sdk/react/file-input";
import { Exit, Option } from "effect";
import { AsyncResult } from "effect/reactivity";
import { HardDriveDownloadIcon } from "lucide-react";
import { use, useEffect, useId, useState, useSyncExternalStore, type ReactNode } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
import { formatNumber } from "../i18n/numbers.ts";
import { CATALOG_ACTION } from "../ui/CatalogDetails.tsx";
import { TEXT_BUTTON } from "../ui/classes.ts";
import { ExpanderArrow } from "../ui/ExpanderArrow.tsx";
import { FILTER_CONTROL } from "../ui/FilterRow.tsx";
import {
  folderStatusAtom,
  forgetSaveProgressAtom,
  importSaveAtom,
  importedApartAtom,
  lastSyncAtom,
  linkFolderAtom,
  reconnectFolderAtom,
  saveListAtom,
  unlinkFolderAtom,
} from "./folder-atoms.ts";
import type { SyncEvent } from "./folder.ts";
import { SAVE_FILE_LIMIT } from "./formats/sav3.ts";
import type { SaveSource } from "./progress.ts";
import { joinIndexAtom, saveSourceAtom } from "./save-store.ts";
import { SaveImportContext, type ImportState } from "./save-import-context.ts";
import { SavePicker } from "./SavePicker.tsx";

const SAVE_FILE_LIMIT_MIB = SAVE_FILE_LIMIT / 1024 / 1024;
const MINUTE = 60_000;

const useSource = (): SaveSource | undefined => {
  const result = useAtomValue(saveSourceAtom);
  return AsyncResult.isSuccess(result) ? result.value : undefined;
};

const clocks = new Set<() => void>();
let now = Date.now();
let timer: ReturnType<typeof setInterval> | undefined;
const readNow = () => now;
function tick(): void {
  now = Date.now();
  for (const change of clocks) change();
}

function syncClock(): void {
  clearInterval(timer);
  if (document.visibilityState !== "visible") return;
  tick();
  timer = setInterval(tick, MINUTE / 2);
}

function subscribeClock(change: () => void): () => void {
  if (clocks.size === 0) {
    document.addEventListener("visibilitychange", syncClock);
    window.addEventListener("pageshow", syncClock);
    syncClock();
  }
  clocks.add(change);
  return () => {
    clocks.delete(change);
    if (clocks.size > 0) return;
    document.removeEventListener("visibilitychange", syncClock);
    window.removeEventListener("pageshow", syncClock);
    clearInterval(timer);
  };
}

const noClock = () => () => {};
const useNow = (shown: boolean) =>
  useSyncExternalStore(shown ? subscribeClock : noClock, readNow, readNow);

const relativeFormats = new Map<string, Intl.RelativeTimeFormat>();
const relativeTime = (then: number, now: number, language: string): string => {
  let format = relativeFormats.get(language);
  if (format === undefined) {
    format = new Intl.RelativeTimeFormat(language, { numeric: "auto" });
    relativeFormats.set(language, format);
  }
  const elapsed = Math.max(0, now - then);
  if (elapsed < MINUTE) return format.format(0, "second");
  if (elapsed < 60 * MINUTE) return format.format(-Math.floor(elapsed / MINUTE), "minute");
  if (elapsed < 24 * 60 * MINUTE) return format.format(-Math.floor(elapsed / 60 / MINUTE), "hour");
  return format.format(-Math.floor(elapsed / 24 / 60 / MINUTE), "day");
};

// Why the last sync read no save, or undefined when it did.
function useNotRead(): string | undefined {
  const { t } = useTranslation();
  const last = useAtomValue(lastSyncAtom);
  return notReadReason(last, t);
}

const notReadReason = (last: SyncEvent | undefined, t: TFunction): string | undefined => {
  if (last === undefined || last._tag === "Synced" || last._tag === "Cleared") return undefined;
  if (last._tag === "Skipped") {
    return last.error._tag === "UnsupportedSaveVersion"
      ? t("save.unsupported", { version: last.error.saveVersion })
      : t("save.corrupt");
  }
  return last.reason === "pinned-file-gone" ? t("save.goneFromFolder") : t("save.keptLast");
};

// Runs the worker-backed save import for a file chosen or dropped in ProgressSettings while keeping
// folder-atoms out of the initial Region chunk.
export function SaveImportWorker(props: {
  readonly file: File | undefined;
  readonly onStateChange: (state: ImportState) => void;
  readonly onHandled: () => void;
}): null {
  const importSave = useAtomSet(importSaveAtom, { mode: "promiseExit" });
  // Warmed while the dialog shows, so choosing a file fetches nothing.
  useAtomValue(joinIndexAtom);
  useEffect(() => {
    const file = props.file;
    if (file === undefined) return;
    props.onHandled();
    if (file.size > SAVE_FILE_LIMIT) {
      props.onStateChange({ kind: "tooLarge" });
      return;
    }
    props.onStateChange({ kind: "importing" });
    void importSave(file).then((exit) => {
      if (Exit.isSuccess(exit)) {
        props.onStateChange({ kind: "imported" });
        return;
      }
      const error = Option.getOrUndefined(Exit.findErrorOption(exit));
      props.onStateChange(
        error?._tag === "UnsupportedSaveVersion"
          ? { kind: "unsupported", version: error.saveVersion }
          : error?._tag === "FileTooLarge"
            ? { kind: "tooLarge" }
            : { kind: "corrupt" },
      );
    });
  }, [props, importSave]);
  return null;
}

// The save file input: the "Import a save" trigger in the save section, and the whole dialog as
// its drop target (docs/ui.md 6.24). The decode never leaves the page. A dropped progress file
// goes to `onProgressFile`.
export function SaveImport(props: {
  readonly children: ReactNode;
  readonly onProgressFile: (file: File) => void;
}): ReactNode {
  const { t } = useTranslation();
  const importSave = useAtomSet(importSaveAtom, { mode: "promiseExit" });
  // Warmed while the dialog shows, so choosing a file fetches nothing.
  useAtomValue(joinIndexAtom);
  const [state, setState] = useState<ImportState>({ kind: "idle" });
  const pending = state.kind === "importing";
  const run = async (file: File): Promise<void> => {
    if (file.size > SAVE_FILE_LIMIT) {
      setState({ kind: "tooLarge" });
      return;
    }
    setState({ kind: "importing" });
    const exit = await importSave(file);
    if (Exit.isSuccess(exit)) {
      setState({ kind: "imported" });
      return;
    }
    const error = Option.getOrUndefined(Exit.findErrorOption(exit));
    setState(
      error?._tag === "UnsupportedSaveVersion"
        ? { kind: "unsupported", version: error.saveVersion }
        : error?._tag === "FileTooLarge"
          ? { kind: "tooLarge" }
          : { kind: "corrupt" },
    );
  };
  return (
    <FileInput
      aria-label={t("save.importFile")}
      accept=".sav"
      disabled={pending}
      value={[]}
      onValueChange={([file], details) => {
        // The input never holds the file: the import reads it at once.
        details.cancel();
        if (file !== undefined) void run(file);
      }}
      onReject={(rejected) => {
        const progress = rejected.find(({ file }) => /\.json$/iu.test(file.name));
        if (progress === undefined) {
          setState({ kind: "notSave" });
          return;
        }
        setState({ kind: "idle" });
        props.onProgressFile(progress.file);
      }}
    >
      <FileInputDropzone className="contents">
        <SaveImportContext value={{ state, pending }}>{props.children}</SaveImportContext>
      </FileInputDropzone>
    </FileInput>
  );
}

// "Your save", below Import in Progress settings (docs/ui.md 6.24).
export function SaveSection(): ReactNode {
  const { t, i18n } = useTranslation();
  const statusResult = useAtomValue(folderStatusAtom);
  const status = AsyncResult.isSuccess(statusResult) ? statusResult.value : undefined;
  const listings = useAtomValue(saveListAtom);
  const source = useSource();
  const notRead = useNotRead();
  const link = useAtomSet(linkFolderAtom, { mode: "promiseExit" });
  const reconnect = useAtomSet(reconnectFolderAtom, { mode: "promiseExit" });
  const unlink = useAtomSet(unlinkFolderAtom, { mode: "promiseExit" });
  const { state, pending } = use(SaveImportContext);
  const now = useNow(source !== undefined);
  // A new source of another playthrough replaced the stored one (save-sync plan, section 3).
  const playthrough = source?.label.playthrough;
  const apart = useAtomValue(importedApartAtom);
  const [order, setOrder] = useState<ReadonlyArray<string>>([]);
  const ids = new Set<string>();
  for (const listing of [...listings, ...apart]) {
    if (listing.read._tag === "Read" && listing.read.label.playthrough)
      ids.add(listing.read.label.playthrough);
  }
  if (playthrough) ids.add(playthrough);
  const added = [...ids].filter((id) => !order.includes(id));
  if (added.length > 0) setOrder([...order, ...added]);
  const [seen, setSeen] = useState(playthrough);
  const [switched, setSwitched] = useState(false);
  if (playthrough !== seen) {
    setSwitched(seen !== undefined && playthrough !== undefined);
    setSeen(playthrough);
  }
  const unmatched = source?.unmatched;
  const unmatchedTotal =
    unmatched === undefined
      ? 0
      : unmatched.quests + unmatched.objectives + unmatched.pins + unmatched.containers;
  const number = (value: number) => formatNumber(value, i18n.language);
  const importMessage =
    state.kind === "importing"
      ? t("save.syncing")
      : state.kind === "unsupported"
        ? t("save.unsupported", { version: state.version })
        : state.kind === "corrupt"
          ? t("save.corrupt")
          : state.kind === "notSave"
            ? t("save.notSave")
            : state.kind === "tooLarge"
              ? t("save.tooLarge", { size: number(SAVE_FILE_LIMIT_MIB) })
              : undefined;
  const watching = status?._tag === "Watching";
  const heading = useId();
  return (
    <section aria-labelledby={heading} className="grid gap-2 border-t border-w3-frame pt-3">
      <h3 id={heading} className="text-w3-title uppercase w3-type-counter">
        {t("save.section")}
      </h3>
      {status?._tag === "Unsupported" ? (
        <p className="text-w3-sub w3-type-counter">{t("save.noFolderAccess")}</p>
      ) : null}
      {status?._tag === "Watching" || status?._tag === "NeedsPermission" ? (
        <p className="break-all w3-type-counter">{t("save.folder", { name: status.name })}</p>
      ) : null}
      <div className="flex flex-wrap gap-2.5">
        {status?._tag === "Unlinked" ? (
          <Button className={TEXT_BUTTON} disabled={pending} onClick={() => void link()}>
            {t("save.link")}
          </Button>
        ) : null}
        {status?._tag === "NeedsPermission" ? (
          <Button className={TEXT_BUTTON} disabled={pending} onClick={() => void reconnect()}>
            {t("save.reconnect")}
          </Button>
        ) : null}
        {status?._tag === "Watching" || status?._tag === "NeedsPermission" ? (
          <Button className={TEXT_BUTTON} disabled={pending} onClick={() => void unlink()}>
            {t("save.unlink")}
          </Button>
        ) : null}
        <FileInputTrigger render={<Button className={TEXT_BUTTON} />}>
          {t("save.import")}
        </FileInputTrigger>
      </div>
      {watching || listings.length > 0 || source !== undefined ? <SavePicker /> : null}
      <div role="status" className="grid gap-1 w3-type-counter">
        {importMessage === undefined ? null : <p>{importMessage}</p>}
        {switched ? <p>{t("save.switched")}</p> : null}
        {notRead === undefined ? null : <p>{notRead}</p>}
      </div>
      {source === undefined ? null : (
        <p className="text-w3-text w3-type-counter">
          {[
            t("save.synced", { when: relativeTime(source.syncedAt, now, i18n.language) }),
            source.label.level === undefined
              ? undefined
              : t("save.level", { level: number(source.label.level) }),
            ids.size < 2 || source.label.playthrough === ""
              ? undefined
              : t("save.playthrough", {
                  number: number(order.indexOf(source.label.playthrough) + 1),
                }),
          ]
            .filter((part) => part !== undefined)
            .join(" · ")}
        </p>
      )}
      {unmatched === undefined || unmatchedTotal === 0 ? null : (
        <Collapsible>
          <CollapsibleTrigger className={CATALOG_ACTION}>
            {t("save.unmatched", { count: unmatchedTotal, number: number(unmatchedTotal) })}
            <ExpanderArrow />
          </CollapsibleTrigger>
          <CollapsiblePanel>
            <dl aria-label={t("save.unmatchedDetails")} className="mt-1 grid gap-y-0.5 px-2">
              {[
                { key: "quests", word: t("save.unmatchedQuests"), count: unmatched.quests },
                {
                  key: "objectives",
                  word: t("save.unmatchedObjectives"),
                  count: unmatched.objectives,
                },
                { key: "pins", word: t("save.unmatchedPins"), count: unmatched.pins },
                {
                  key: "containers",
                  word: t("save.unmatchedContainers"),
                  count: unmatched.containers,
                },
              ].map(({ key, word, count }) => (
                <div key={key} className="flex items-baseline gap-2 w3-type-counter">
                  <dt className="min-w-0 text-w3-body">{word}</dt>
                  <dd className="ms-auto text-w3-title tabular-nums">{number(count)}</dd>
                </div>
              ))}
            </dl>
          </CollapsiblePanel>
        </Collapsible>
      )}
    </section>
  );
}

// "Forget save progress", beside Reset: the folder is unlinked, the save source and the imported saves
// go, manual marks stay.
export function ForgetSaveProgress(props: {
  readonly disabled: boolean;
  readonly onDone: () => void;
}): ReactNode {
  const { t } = useTranslation();
  const source = useSource();
  const forget = useAtomSet(forgetSaveProgressAtom, { mode: "promiseExit" });
  const [confirming, setConfirming] = useState(false);
  const [failed, setFailed] = useState(false);
  if (source === undefined && !confirming) return null;
  return confirming ? (
    <span className="flex basis-full flex-wrap items-center gap-2">
      <span className="basis-full w3-type-counter">{t("save.confirmForget")}</span>
      {failed ? (
        <span role="alert" className="basis-full w3-type-counter">
          {t("save.forgetFailed")}
        </span>
      ) : null}
      <Button
        className={TEXT_BUTTON}
        onClick={() => {
          setConfirming(false);
          setFailed(false);
        }}
      >
        {t("progress.keep")}
      </Button>
      <Button
        className={TEXT_BUTTON}
        data-agent-confirm={t("save.confirmForget")}
        disabled={props.disabled}
        onClick={() =>
          void forget().then((exit) => {
            setFailed(Exit.isFailure(exit));
            if (Exit.isFailure(exit)) return;
            setConfirming(false);
            props.onDone();
          })
        }
      >
        {t("save.forgetConfirmed")}
      </Button>
    </span>
  ) : (
    <Button className={TEXT_BUTTON} disabled={props.disabled} onClick={() => setConfirming(true)}>
      {t("save.forget")}
    </Button>
  );
}

// Beside Progress settings while a save source exists; at the top of the Filters tab below 64 rem.
export function SaveStatusChip(props: { readonly onOpenSettings: () => void }): ReactNode {
  return useSource() === undefined ? null : <SaveChip onOpenSettings={props.onOpenSettings} />;
}

export function SaveChip(props: { readonly onOpenSettings: () => void }): ReactNode {
  const { t, i18n } = useTranslation();
  const source = useSource();
  const statusResult = useAtomValue(folderStatusAtom);
  const notRead = useNotRead();
  const needsPermission =
    AsyncResult.isSuccess(statusResult) && statusResult.value._tag === "NeedsPermission";
  const now = useNow(source !== undefined && !needsPermission && notRead === undefined);
  return (
    <div
      role="group"
      aria-label={t("save.statusChip")}
      className={`${FILTER_CONTROL} flex min-h-8.75 max-w-full min-w-0 flex-wrap items-center gap-1.5 rounded-sm border border-w3-frame ps-3.25 pe-2 w3-type-counter`}
    >
      <HardDriveDownloadIcon aria-hidden="true" className="size-4 shrink-0 text-w3-title" />
      <SavePicker compact />
      {needsPermission ? (
        <Button
          className={`${TEXT_BUTTON} text-w3-accent`}
          aria-label={t("save.reconnectOpen")}
          onClick={props.onOpenSettings}
        >
          {t("save.reconnect")}
        </Button>
      ) : notRead !== undefined ? (
        <span title={notRead} aria-description={notRead} className="pt-px text-w3-sub">
          {t("save.notRead")}
        </span>
      ) : source === undefined ? null : (
        <span className="pt-px text-w3-sub">
          {t("save.synced", { when: relativeTime(source.syncedAt, now, i18n.language) })}
        </span>
      )}
    </div>
  );
}

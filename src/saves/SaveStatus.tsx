import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { FileInputTrigger } from "@ui-sdk/react/file-input";
import { Exit, Option } from "effect";
import { HardDriveDownloadIcon } from "lucide-react";
import { use, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
import { successOf } from "../data/atlas-data.ts";
import type { UnreadPart } from "../data/schema.ts";
import { formatList, formatNumber } from "../i18n/numbers.ts";
import { Disclosure, DisclosurePanel, DisclosureTrigger } from "../ui/Disclosure.tsx";
import { PRIMARY_ACTION } from "../ui/classes.ts";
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
import { playthroughOf, type SyncEvent } from "./folder.ts";
import { SAVE_FILE_LIMIT } from "./formats/sav3.ts";
import { joinIndexAtom, saveSourceAtom } from "./save-store.ts";
import { SaveImportContext, type ImportState } from "./save-import-context.ts";
import { shownSaveAtom } from "./save-view.ts";
import { SavePicker } from "./SavePicker.tsx";
import { ProgressButton } from "../ui/ProgressButton.tsx";

const SAVE_FILE_LIMIT_MIB = SAVE_FILE_LIMIT / 1024 / 1024;
const MINUTE = 60_000;

const useSource = () => successOf(useAtomValue(saveSourceAtom));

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
const relativeTime = (
  then: number,
  now: number,
  language: string,
  style: "long" | "short" = "long",
): string => {
  const key = `${language} ${style}`;
  let format = relativeFormats.get(key);
  if (format === undefined) {
    format = new Intl.RelativeTimeFormat(language, { numeric: "auto", style });
    relativeFormats.set(key, format);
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

export const notReadReason = (last: SyncEvent | undefined, t: TFunction): string | undefined => {
  if (last === undefined || last._tag === "Synced" || last._tag === "Cleared") return undefined;
  if (last._tag === "Empty") return t("save.emptyFolder");
  if (last._tag === "Skipped") {
    switch (last.error._tag) {
      case "UnsupportedSaveVersion":
        return t("save.unsupported", { version: last.error.saveVersion });
      case "SaveFromNewerGame":
        return t("save.newerGameNotRead");
      case "CorruptSave":
        return t("save.corrupt");
    }
  }
  return last.reason === "pinned-file-gone" ? t("save.goneFromFolder") : t("save.keptLast");
};

const useImportSave = () => useAtomSet(importSaveAtom, { mode: "promiseExit" });

// Reads a chosen or dropped save into the save source and says how it went.
export async function readSaveFile(
  importSave: ReturnType<typeof useImportSave>,
  file: File,
): Promise<ImportState> {
  if (file.size > SAVE_FILE_LIMIT) return { kind: "tooLarge" };
  const exit = await importSave(file);
  if (Exit.isSuccess(exit)) return { kind: "imported" };
  const error = Option.getOrUndefined(Exit.findErrorOption(exit));
  return error?._tag === "UnsupportedSaveVersion"
    ? { kind: "unsupported", version: error.saveVersion }
    : error?._tag === "SaveFromNewerGame"
      ? { kind: "newerGame" }
      : error?._tag === "FileTooLarge"
        ? { kind: "tooLarge" }
        : { kind: "corrupt" };
}

// Runs the worker-backed save import for a file chosen or dropped in the progress dialog while
// keeping folder-atoms out of the initial Region chunk.
export function SaveImportWorker(props: {
  readonly file: File | undefined;
  readonly onStateChange: (state: ImportState) => void;
  readonly onHandled: () => void;
}): null {
  const importSave = useImportSave();
  // Warmed while the dialog shows, so choosing a file fetches nothing.
  useAtomValue(joinIndexAtom);
  useEffect(() => {
    const file = props.file;
    if (file === undefined) return;
    props.onHandled();
    if (file.size <= SAVE_FILE_LIMIT) props.onStateChange({ kind: "importing" });
    void readSaveFile(importSave, file).then(props.onStateChange);
  }, [props, importSave]);
  return null;
}

export function importStatus(
  state: ImportState,
  t: TFunction,
  language: string,
): string | undefined {
  switch (state.kind) {
    case "importing":
      return t("save.syncing");
    case "unsupported":
      return t("save.unsupported", { version: state.version });
    case "newerGame":
      return t("save.newerGameNotRead");
    case "corrupt":
      return t("save.corrupt");
    case "notSave":
      return t("save.notSave");
    case "tooLarge":
      return t("save.tooLarge", { size: formatNumber(SAVE_FILE_LIMIT_MIB, language) });
    case "idle":
    case "imported":
      return undefined;
  }
}

const PART_NAMES = {
  player: "save.part.player",
  mapPins: "save.part.mapPins",
  journal: "save.part.journal",
  trackedQuest: "save.part.trackedQuest",
  containers: "save.part.containers",
  gwent: "save.part.gwent",
  recipes: "save.part.recipes",
  inventory: "save.part.inventory",
  facts: "save.part.facts",
} as const satisfies Record<UnreadPart["part"], string>;

function partialStatus(unread: ReadonlyArray<UnreadPart>, t: TFunction, language: string) {
  if (unread.length === 0) return undefined;
  const list = (reason: UnreadPart["reason"]) =>
    formatList(
      unread.filter((part) => part.reason === reason).map(({ part }) => t(PART_NAMES[part])),
      language,
    );
  const newer = list("newerGame");
  const damaged = list("damaged");
  if (newer && damaged) return t("save.partialMixed", { newer, damaged });
  const count = unread.length;
  const number = formatNumber(count, language);
  return newer
    ? t("save.partialNewer", { count, number, parts: newer })
    : t("save.partialDamaged", { count, number, parts: damaged });
}

// The body of "From your Witcher 3 save", first in Your progress (docs/ui.md 6.24).
export function SaveSection(props: { readonly confirmReset: boolean }): ReactNode {
  const { t, i18n } = useTranslation();
  const status = successOf(useAtomValue(folderStatusAtom));
  const listings = useAtomValue(saveListAtom);
  const source = useSource();
  const notRead = useNotRead();
  const link = useAtomSet(linkFolderAtom, { mode: "promiseExit" });
  const reconnect = useAtomSet(reconnectFolderAtom, { mode: "promiseExit" });
  const unlink = useAtomSet(unlinkFolderAtom, { mode: "promiseExit" });
  const [denied, setDenied] = useState(false);
  const connect = async (pick: typeof link) => {
    setDenied(false);
    const exit = await pick();
    setDenied(Option.getOrUndefined(Exit.findErrorOption(exit))?.reason === "denied");
  };
  const { state, pending } = use(SaveImportContext);
  const now = useNow(source !== undefined);
  // A new source of another playthrough replaced the stored one (save-sync plan, section 3).
  const playthrough = source?.label.playthrough;
  const apart = useAtomValue(importedApartAtom);
  const [order, setOrder] = useState<ReadonlyArray<string>>([]);
  const ids = new Set<string>();
  for (const listing of [...listings, ...apart]) {
    const id = playthroughOf(listing);
    if (id) ids.add(id);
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
  const shown = useAtomValue(shownSaveAtom);
  const unread = source?.snapshot?.unread ?? source?.label.unread ?? [];
  const partial = shown && partialStatus(unread, t, i18n.language);
  const missing = new Set<string>(unread.map(({ part }) => part));
  const unmatched = source?.unmatched;
  const unmatchedTotal =
    unmatched === undefined
      ? 0
      : unmatched.quests + unmatched.objectives + unmatched.pins + unmatched.containers;
  const number = (value: number) => formatNumber(value, i18n.language);
  const importMessage = importStatus(state, t, i18n.language);
  const watching = status?._tag === "Watching";
  const linked = watching || status?._tag === "NeedsPermission";
  return (
    <>
      {status?._tag === "Unsupported" ? (
        <p className="text-w3-sub w3-type-counter">{t("save.noFolderAccess")}</p>
      ) : null}
      {linked ? (
        <p className="break-all w3-type-counter">{t("save.folder", { name: status.name })}</p>
      ) : null}
      <div className="flex flex-wrap gap-2.5">
        {status?._tag === "Unlinked" ? (
          <Button className={PRIMARY_ACTION} disabled={pending} onClick={() => connect(link)}>
            {t("save.link")}
          </Button>
        ) : null}
        {status?._tag === "NeedsPermission" ? (
          <Button disabled={pending} onClick={() => connect(reconnect)}>
            {t("save.reconnect")}
          </Button>
        ) : null}
        {linked ? (
          <Button disabled={pending} onClick={() => void unlink()}>
            {t("save.unlink")}
          </Button>
        ) : null}
        <FileInputTrigger render={<Button />}>{t("save.import")}</FileInputTrigger>
        {props.confirmReset ? null : <ForgetSaveProgress disabled={pending} />}
      </div>
      {linked ? null : <p className="text-w3-sub w3-type-counter">{t("save.whereKept")}</p>}
      {watching || listings.length > 0 || source !== undefined ? <SavePicker /> : null}
      <div role="status" className="grid gap-1 w3-type-counter">
        {importMessage === undefined ? null : <p>{importMessage}</p>}
        {switched ? <p>{t("save.switched")}</p> : null}
        {denied ? (
          <p>{t("save.folderDenied")}</p>
        ) : (linked || source !== undefined) && notRead !== undefined ? (
          <p>{notRead}</p>
        ) : null}
        {partial && <p className="text-w3-title">{partial}</p>}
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
        <Disclosure>
          <DisclosureTrigger>
            {t("save.unmatched", { count: unmatchedTotal, number: number(unmatchedTotal) })}
          </DisclosureTrigger>
          <DisclosurePanel>
            <dl aria-label={t("save.unmatchedDetails")} className="mt-1 grid gap-y-0.5 px-2">
              {[
                {
                  part: "journal",
                  key: "quests",
                  word: t("save.unmatchedQuests"),
                  count: unmatched.quests,
                },
                {
                  part: "journal",
                  key: "objectives",
                  word: t("save.unmatchedObjectives"),
                  count: unmatched.objectives,
                },
                {
                  part: "mapPins",
                  key: "pins",
                  word: t("save.unmatchedPins"),
                  count: unmatched.pins,
                },
                {
                  part: "containers",
                  key: "containers",
                  word: t("save.unmatchedContainers"),
                  count: unmatched.containers,
                },
              ]
                .filter(({ part }) => !missing.has(part))
                .map(({ key, word, count }) => (
                  <div key={key} className="flex items-baseline gap-2 w3-type-counter">
                    <dt className="min-w-0 text-w3-body">{word}</dt>
                    <dd className="ms-auto text-w3-title tabular-nums">{number(count)}</dd>
                  </div>
                ))}
            </dl>
          </DisclosurePanel>
        </Disclosure>
      )}
    </>
  );
}

// "Forget save progress", with the save's controls: the folder is unlinked, the save source and the
// imported saves go, manual marks stay.
function ForgetSaveProgress(props: { readonly disabled: boolean }): ReactNode {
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
        onClick={() => {
          setConfirming(false);
          setFailed(false);
        }}
      >
        {t("progress.keep")}
      </Button>
      <Button
        data-agent-confirm={t("save.confirmForget")}
        disabled={props.disabled}
        onClick={() =>
          void forget().then((exit) => {
            setFailed(Exit.isFailure(exit));
            if (Exit.isFailure(exit)) return;
            setConfirming(false);
          })
        }
      >
        {t("save.forgetConfirmed")}
      </Button>
    </span>
  ) : (
    <Button disabled={props.disabled} onClick={() => setConfirming(true)}>
      {t("save.forget")}
    </Button>
  );
}

export function SaveChip(props: { readonly onOpenSettings: () => void }): ReactNode {
  const { t, i18n } = useTranslation();
  const source = useSource();
  const status = successOf(useAtomValue(folderStatusAtom));
  const notRead = useNotRead();
  const needsPermission = status?._tag === "NeedsPermission";
  const now = useNow(source !== undefined && !needsPermission && notRead === undefined);
  return (
    <div
      role="group"
      aria-label={t("save.statusChip")}
      className={`${FILTER_CONTROL} flex min-h-8.75 max-w-full min-w-0 items-center gap-1.5 rounded-sm border border-w3-frame ps-3.25 pe-2 w3-type-counter`}
    >
      <HardDriveDownloadIcon aria-hidden="true" className="size-4 shrink-0 text-w3-title" />
      <SavePicker compact />
      {needsPermission ? (
        <Button
          className="text-w3-accent"
          aria-label={t("save.reconnectOpen")}
          onClick={props.onOpenSettings}
        >
          {t("save.reconnect")}
        </Button>
      ) : notRead !== undefined ? (
        <span
          title={notRead}
          aria-description={notRead}
          className="min-w-0 truncate pt-px text-w3-sub"
        >
          {t("save.notRead")}
        </span>
      ) : source === undefined ? null : (
        // Only when, short ("5 min ago"), to keep one row; the title and the dialog say it whole.
        <span
          title={t("save.synced", { when: relativeTime(source.syncedAt, now, i18n.language) })}
          className="min-w-0 truncate pt-px text-w3-sub"
        >
          {relativeTime(source.syncedAt, now, i18n.language, "short")}
        </span>
      )}
      <ProgressButton
        className="-me-1.5 ms-auto size-8.25 shrink-0"
        onOpen={props.onOpenSettings}
      />
    </div>
  );
}

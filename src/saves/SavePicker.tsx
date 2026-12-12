import { useAtomSet, useAtomValue } from "@effect/atom-react";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectGroupLabel,
  SelectItem,
  SelectTrigger,
} from "@ui-sdk/react/select";
import { AsyncResult } from "effect/reactivity";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { activeLocaleAtom, entryAtom, stringsAtom, successOf } from "../data/atlas-data.ts";
import { regionName } from "../data/names.ts";
import type { AtlasEntry, StringsFile } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { useTruncatedTitle } from "../ui/truncated-title.ts";
import { chooseSaveAtom, importedApartAtom, saveListAtom } from "./folder-atoms.ts";
import type { SaveListing } from "./folder.ts";
import {
  PROGRESS_FILE_SOURCE,
  type SaveChoice,
  type SaveKind,
  type SaveSource,
} from "./progress.ts";
import { saveChoiceAtom, saveSourceAtom } from "./save-store.ts";

import { FIELD_FRAME, SELECT_OPTION, CONTROL_FRAME } from "../ui/classes.ts";

const POPUP = `${CONTROL_FRAME} max-h-(--available-height) min-w-(--anchor-width) max-w-w3-viewport-inner overflow-y-auto overscroll-y-contain p-1`;
const OPTION = `${SELECT_OPTION} data-disabled:cursor-default data-disabled:text-w3-disabled`;

const KIND_WORDS = {
  auto: "save.kindAuto",
  quick: "save.kindQuick",
  manual: "save.kindManual",
  checkpoint: "save.kindCheckpoint",
  other: "save.kindOther",
} as const satisfies Record<SaveKind, string>;

const LATEST = "latest";
const MANUAL = "manual";
const valueOf = (save: {
  readonly file: string;
  readonly size: number;
  readonly modified: number;
}) => `save:${save.file}|${save.size}|${save.modified}`;
const choiceValue = (choice: SaveChoice): string =>
  choice.mode === "pinned" ? valueOf(choice) : choice.mode;

interface Option {
  readonly value: string;
  readonly label: string;
  readonly disabled?: boolean;
}
interface Group {
  readonly key: string;
  readonly label: string;
  readonly options: ReadonlyArray<Option>;
}

const formats = new Map<
  string,
  { readonly time: Intl.DateTimeFormat; readonly day: Intl.DateTimeFormat }
>();
function saveFormats(language: string) {
  const cached = formats.get(language);
  if (cached !== undefined) return cached;
  const time = new Intl.DateTimeFormat(language, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
  const day = new Intl.DateTimeFormat(language, { day: "numeric", month: "short" });

  const pair = { time, day };
  formats.set(language, pair);
  return pair;
}

const playthroughOf = (listing: SaveListing): string | undefined =>
  listing.read._tag === "Read" ? listing.read.label.playthrough : undefined;

// The picker's options (docs/ui.md 6.24, Save picker): the two modes, then the saves grouped by
// playthrough, the current one first. A save whose label is not read yet joins the current group.
// Imported saves a watched folder does not hold follow under Imported.
export function useSaveOptions(): {
  readonly value: string;
  readonly fixed: ReadonlyArray<Option>;
  readonly groups: ReadonlyArray<Group>;
  readonly short: string;
} {
  const { t, i18n } = useTranslation();
  const listings = useAtomValue(saveListAtom);
  const apart = useAtomValue(importedApartAtom);
  const choice = useAtomValue(saveChoiceAtom);
  const sourceResult = useAtomValue(saveSourceAtom);
  const source = AsyncResult.isSuccess(sourceResult) ? sourceResult.value : undefined;
  const entry = successOf(useAtomValue(entryAtom));
  const strings = successOf(useAtomValue(stringsAtom(useAtomValue(activeLocaleAtom))));
  const { time, day } = saveFormats(i18n.language);
  const kindOf = (kind: SaveKind, imported?: boolean) =>
    kind === "other" && imported ? t("save.kindImported") : t(KIND_WORDS[kind]);
  const labelOf = (listing: SaveListing): Option => {
    if (listing.file === PROGRESS_FILE_SOURCE) {
      return { value: valueOf(listing), label: t("save.fromFile") };
    }
    const base = t("save.optionPending", {
      kind: kindOf(listing.kind, listing.read._tag === "Read" && listing.read.label.imported),
      time: time.format(listing.modified),
    });
    const { read } = listing;
    if (read._tag === "Pending") return { value: valueOf(listing), label: base };
    if (read._tag === "Unsupported") {
      return {
        value: valueOf(listing),
        label: [base, t("save.unsupported", { version: read.saveVersion })].join(" · "),
        disabled: true,
      };
    }
    if (read._tag === "Corrupt") {
      return {
        value: valueOf(listing),
        label: [base, t("save.corrupt")].join(" · "),
        disabled: true,
      };
    }
    const { level, region } = read.label;
    const place = region === undefined ? undefined : nameOf(entry, strings, region);
    return {
      value: valueOf(listing),
      label: [
        base,
        level === undefined
          ? undefined
          : t("save.level", { level: formatNumber(level, i18n.language) }),
        place,
      ]
        .filter((part) => part !== undefined)
        .join(" · "),
    };
  };
  const current =
    source?.label.playthrough ?? listings.map(playthroughOf).find((id) => id !== undefined);
  const byPlaythrough = new Map<string, Array<SaveListing>>();
  for (const listing of listings) {
    const key = playthroughOf(listing) ?? current ?? "";
    byPlaythrough.set(key, [...(byPlaythrough.get(key) ?? []), listing]);
  }
  const ordered = [...byPlaythrough].toSorted(
    ([a], [b]) => Number(b === (current ?? "")) - Number(a === (current ?? "")),
  );
  const groups: Array<Group> = ordered.map(([playthrough, saves]) => ({
    key: playthrough,
    label:
      playthrough === (current ?? "")
        ? t("save.currentPlaythrough")
        : t("save.earlierPlaythrough", {
            date: day.format(Math.max(...saves.map(({ modified }) => modified))),
          }),
    options: saves.map(labelOf),
  }));
  if (apart.length > 0) {
    groups.push({ key: "imported", label: t("save.importedGroup"), options: apart.map(labelOf) });
  }
  const value = choiceValue(choice);
  const listed = groups.some(({ options }) => options.some((option) => option.value === value));
  // A pinned save that left the folder stays chosen (docs/ui.md 6.24).
  if (choice.mode === "pinned" && !listed) {
    const gone = source === undefined ? undefined : goneLabel(source, choice, kindOf, time);
    groups.push({
      key: "gone",
      label: t("save.goneFromFolder"),
      options: [
        {
          value,
          label: [gone, t("save.goneFromFolder")].filter((part) => part !== undefined).join(" · "),
          disabled: true,
        },
      ],
    });
  }
  // What Latest resolves to, so the owner sees which save drives progress (docs/ui.md 6.24).
  const followed =
    choice.mode === "latest" &&
    source !== undefined &&
    source.label.imported !== true &&
    source.label.file !== PROGRESS_FILE_SOURCE
      ? source.label
      : undefined;
  const fixed: ReadonlyArray<Option> = [
    {
      value: LATEST,
      label:
        followed === undefined
          ? t("save.latest")
          : t("save.latestResolved", {
              kind: kindOf(followed.kind),
              time: time.format(followed.modified),
            }),
    },
    { value: MANUAL, label: t("save.manualOnly") },
  ];
  const level = source?.label.level;
  const short =
    choice.mode === "manual"
      ? t("save.manualOnly")
      : choice.mode === "latest"
        ? level === undefined
          ? t("save.latest")
          : t("save.latestShort", { level: formatNumber(level, i18n.language) })
        : choice.file === PROGRESS_FILE_SOURCE
          ? t("save.fromFile")
          : t("save.optionShort", {
              kind:
                source?.label.file === choice.file
                  ? kindOf(source.label.kind, source.label.imported)
                  : kindOf("other"),
              time: day.format(choice.modified),
            });
  return { value, fixed, groups, short };
}

const nameOf = (
  entry: AtlasEntry | undefined,
  strings: StringsFile | undefined,
  region: string,
): string | undefined => {
  const listed = entry?.regions.find(({ id }) => id === region);
  return listed === undefined ? undefined : regionName(listed, strings);
};

const goneLabel = (
  source: SaveSource,
  choice: Extract<SaveChoice, { mode: "pinned" }>,
  kindOf: (kind: SaveKind) => string,
  time: Intl.DateTimeFormat,
): string | undefined =>
  source.label.file === choice.file
    ? `${kindOf(source.label.kind)} · ${time.format(choice.modified)}`
    : undefined;

// The save picker, a UI SDK Select: "Choose save" in the dialog, "Choose save (compact)" in the
// status chip, which shows the chosen option's short form.
export function SavePicker(props: { readonly compact?: boolean }): ReactNode {
  const { t } = useTranslation();
  const { value, fixed, groups, short } = useSaveOptions();
  const { ref: chipRef, title: chipTitle } = useTruncatedTitle(props.compact ? short : "");
  const listings = [...useAtomValue(saveListAtom), ...useAtomValue(importedApartAtom)];
  const choose = useAtomSet(chooseSaveAtom, { mode: "promise" });
  const setChoice = useAtomSet(saveChoiceAtom);
  const items = [
    ...fixed,
    ...groups.map((group) => ({
      type: "group" as const,
      label: group.label,
      items: [...group.options],
    })),
  ];
  const option = (each: Option) => (
    <SelectItem
      key={each.value}
      value={each.value}
      disabled={each.disabled === true}
      className={OPTION}
    >
      <span className="flex-1">{each.label}</span>
      <CheckIcon aria-hidden="true" className="size-4 shrink-0 not-data-selected:invisible" />
    </SelectItem>
  );
  const onChange = (next: string): void => {
    if (next === value) return;
    if (next === LATEST || next === MANUAL) {
      // The service applies a mode change too, but the choice must not wait for it to start.
      setChoice({ mode: next });
      void choose(next).catch(() => undefined);
      return;
    }
    const listing = listings.find((each) => valueOf(each) === next);
    // A save that fails to read is labelled by the folder service, and its option is then disabled.
    if (listing !== undefined) void choose(listing).catch(() => undefined);
  };
  return (
    <Select
      items={items}
      value={value}
      onValueChange={(next) => {
        if (typeof next === "string") onChange(next);
      }}
    >
      {/* A name on the trigger itself: a SelectLabel first mounted in a hidden <Activity> (the
          Filters tab, docs/ui.md 9.2) never links, as its effects wait for the tab. */}
      <SelectTrigger
        aria-label={props.compact ? t("save.pickerCompact") : t("save.picker")}
        className={`${FIELD_FRAME} cursor-pointer justify-between gap-2 text-start data-open:after:visible ${props.compact ? "h-8.75 max-w-full px-1.5 w3-type-counter" : "w3-control-size w-full px-w3-inset py-1 w3-type-control"}`}
      >
        {/* The compact chip truncates beside the status, its list showing each save whole; the full
            picker wraps a longer label. */}
        <span
          ref={chipRef}
          className={`min-w-0 pt-px ${props.compact ? "truncate" : "text-pretty"}`}
          title={chipTitle}
        >
          {props.compact
            ? short
            : (items.flatMap(flat).find((each) => each.value === value)?.label ?? short)}
        </span>
        <ChevronDownIcon aria-hidden="true" className="size-4 shrink-0" />
      </SelectTrigger>
      <SelectContent align="start" sideOffset={4} className={POPUP}>
        {fixed.map(option)}
        {groups.map((group) => (
          <SelectGroup key={group.key}>
            <SelectGroupLabel className="px-2.5 pt-2 pb-1 text-w3-title uppercase w3-type-counter">
              {group.label}
            </SelectGroupLabel>
            {group.options.map(option)}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}

const flat = (
  item: Option | { readonly type: "group"; readonly items: ReadonlyArray<Option> },
): ReadonlyArray<Option> => ("type" in item ? item.items : [item]);

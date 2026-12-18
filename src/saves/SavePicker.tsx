import { useAtomSet, useAtomValue } from "@effect/atom-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { activeLocaleAtom, entryAtom, stringsAtom, successOf } from "../data/atlas-data.ts";
import { regionName } from "../data/names.ts";
import type { AtlasEntry, StringsFile } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import {
  SelectField,
  type SelectOption as Option,
  type SelectOptionGroup as Group,
} from "../ui/SelectField.tsx";
import { useTruncatedTitle } from "../ui/truncated-title.ts";
import { chooseSaveAtom, importedApartAtom, saveListAtom } from "./folder-atoms.ts";
import { playthroughOf, type SaveListing } from "./folder.ts";
import {
  PROGRESS_FILE_SOURCE,
  type SaveChoice,
  type SaveKind,
  type SaveSource,
} from "./progress.ts";
import { saveChoiceAtom, type SaveFileInfo, saveLabelKey, saveSourceAtom } from "./save-store.ts";

const KIND_WORDS = {
  auto: "save.kindAuto",
  quick: "save.kindQuick",
  manual: "save.kindManual",
  checkpoint: "save.kindCheckpoint",
  other: "save.kindOther",
} as const satisfies Record<SaveKind, string>;

const LATEST = "latest";
const MANUAL = "manual";
const valueOf = (save: SaveFileInfo) => `save:${saveLabelKey(save)}`;
const choiceValue = (choice: SaveChoice): string =>
  choice.mode === "pinned" ? valueOf(choice) : choice.mode;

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

// The picker's options (docs/ui.md 6.24, Save picker): the two modes, then the saves grouped by
// playthrough, the current one first. A save whose label is not read yet joins the current group.
// Imported saves a watched folder does not hold follow under Imported.
function useSaveOptions(): {
  readonly value: string;
  readonly fixed: ReadonlyArray<Option>;
  readonly groups: ReadonlyArray<Group>;
  readonly short: string;
  readonly listings: ReadonlyArray<SaveListing>;
} {
  const { t, i18n } = useTranslation();
  const listings = useAtomValue(saveListAtom);
  const apart = useAtomValue(importedApartAtom);
  const choice = useAtomValue(saveChoiceAtom);
  const source = successOf(useAtomValue(saveSourceAtom));
  const entry = successOf(useAtomValue(entryAtom));
  const strings = successOf(useAtomValue(stringsAtom(useAtomValue(activeLocaleAtom))));
  const { time, day } = saveFormats(i18n.language);
  const kindOf = (kind: SaveKind, imported?: boolean) =>
    kind === "other" && imported ? t("save.kindImported") : t(KIND_WORDS[kind]);
  const optionName = (name: string, label: SaveSource["label"] | undefined) =>
    label?.unread?.length ? t("save.partialOption", { name }) : name;
  const labelOf = (listing: SaveListing): Option => {
    if (listing.file === PROGRESS_FILE_SOURCE) {
      return {
        value: valueOf(listing),
        label: optionName(
          t("save.fromFile"),
          listing.read._tag === "Read" ? listing.read.label : undefined,
        ),
      };
    }
    const base = t("save.optionPending", {
      kind: kindOf(listing.kind, listing.read._tag === "Read" && listing.read.label.imported),
      time: time.format(listing.modified),
    });
    const { read } = listing;
    if (read._tag === "Pending") return { value: valueOf(listing), label: base };
    if (read._tag !== "Read") {
      const reason =
        read._tag === "Unsupported"
          ? t("save.unsupported", { version: read.saveVersion })
          : read._tag === "NewerGame"
            ? t("save.newerGame")
            : t("save.corrupt");
      return { value: valueOf(listing), label: [base, reason].join(" · "), disabled: true };
    }
    const { level, region } = read.label;
    const place = region === undefined ? undefined : nameOf(entry, strings, region);
    return {
      value: valueOf(listing),
      label: optionName(
        [
          base,
          level === undefined
            ? undefined
            : t("save.level", { level: formatNumber(level, i18n.language) }),
          place,
        ]
          .filter((part) => part !== undefined)
          .join(" · "),
        read.label,
      ),
    };
  };
  const current =
    source?.label.playthrough ?? listings.map(playthroughOf).find((id) => id !== undefined);
  const byPlaythrough = new Map<string, Array<SaveListing>>();
  for (const listing of listings) {
    const key = playthroughOf(listing) ?? current ?? "";
    const group = byPlaythrough.get(key);
    if (group === undefined) byPlaythrough.set(key, [listing]);
    else group.push(listing);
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
          label: optionName(
            [gone, t("save.goneFromFolder")].filter((part) => part !== undefined).join(" · "),
            gone === undefined ? undefined : source?.label,
          ),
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
          : optionName(
              t("save.latestResolved", {
                kind: kindOf(followed.kind),
                time: time.format(followed.modified),
              }),
              followed,
            ),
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
  return {
    value,
    fixed,
    groups,
    short: optionName(short, choice.mode === "manual" ? undefined : source?.label),
    listings: [...listings, ...apart],
  };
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
  const { value, fixed, groups, short, listings } = useSaveOptions();
  const { ref: chipRef, title: chipTitle } = useTruncatedTitle(props.compact ? short : "");
  const choose = useAtomSet(chooseSaveAtom, { mode: "promise" });
  const setChoice = useAtomSet(saveChoiceAtom);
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
    <SelectField
      label={props.compact ? t("save.pickerCompact") : t("save.picker")}
      value={value}
      options={fixed}
      groups={groups}
      onValueChange={onChange}
      size={props.compact ? "chip" : "default"}
      popupClassName="max-w-w3-viewport-inner"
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
          : ([...fixed, ...groups.flatMap((group) => group.options)].find(
              (each) => each.value === value,
            )?.label ?? short)}
      </span>
    </SelectField>
  );
}

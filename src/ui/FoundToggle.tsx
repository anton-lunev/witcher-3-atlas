import { useAtomValue } from "@effect/atom-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { savedStateOf } from "../saves/progress.ts";
import { activeSaveAtom, saveDecidesAtom, saveStateWord } from "../saves/save-view.ts";
import { found, setFound } from "../state/progress-model.ts";
import { editProgressAtom, progressAtom, progressStorageAtom } from "../state/progress-storage.ts";
import { FILTER_CONTROL } from "./FilterRow.tsx";
import { GameCheckbox } from "./GameCheckbox.tsx";

export function FoundToggle(props: {
  readonly progressKey: string;
  readonly label: string;
  // The visible words; a quest or objective is done, not found.
  readonly text?: string;
  // The words once checked: "Found", or "Done" for a quest (docs/ui.md §6.18).
  readonly checkedText?: string;
  // A dense row: while the save decides, the box shows the save's state and is disabled.
  readonly compact?: boolean;
  readonly className?: string;
  readonly keyShortcut?: string | undefined;
  // Names the "My mark" box apart from another card's while the save decides.
  readonly name?: string | undefined;
}): ReactNode {
  const { t } = useTranslation();
  const storage = useAtomValue(progressStorageAtom);
  const shown = useAtomValue(progressAtom);
  const edit = useAtomValue(editProgressAtom);
  const source = useAtomValue(activeSaveAtom);
  const decides = useAtomValue(saveDecidesAtom)(props.progressKey);
  const unwritable =
    !storage.writable || edit === undefined || Object.hasOwn(storage.unreadable, props.progressKey);
  const dense = props.compact === true;
  const disabled = unwritable || (dense && decides);
  const checked = found(dense && decides ? shown : storage.progress, props.progressKey);
  const colour = disabled ? "text-w3-disabled" : checked ? "text-w3-bright" : "text-w3-muted";
  const myMark = decides && !dense;
  const toggle = (
    <label
      title={dense ? (decides ? t("save.decides") : props.label) : undefined}
      className={`${FILTER_CONTROL} w3-sel-check relative inline-flex min-h-8.75 shrink-0 items-center gap-1 border border-w3-frame pe-2 ps-0.5 w3-type-counter has-focus-visible:after:visible has-[img]:has-focus-visible:after:border-w3-accent has-disabled:cursor-default ${colour} ${props.className ?? ""}`}
    >
      <GameCheckbox
        label={myMark ? t("save.myMarkFor", { name: props.name ?? props.label }) : props.label}
        description={
          myMark ? t("save.myMarkHint") : dense && decides ? t("save.decides") : undefined
        }
        keyShortcut={disabled ? undefined : props.keyShortcut}
        checked={checked}
        disabled={disabled}
        onChange={(next) => void edit?.((current) => setFound(current, props.progressKey, next))}
      />
      {dense
        ? null
        : myMark
          ? t("save.myMark")
          : checked
            ? (props.checkedText ?? (props.text === undefined ? t("progress.found") : props.text))
            : (props.text ?? t("progress.mark"))}
    </label>
  );
  if (!myMark) return toggle;
  return (
    <>
      <p className="basis-full text-center text-w3-text w3-type-counter">
        {t("save.fromSave", { state: t(saveStateWord(savedStateOf(source, props.progressKey))) })}
      </p>
      {toggle}
    </>
  );
}

import { useAtomValue } from "@effect/atom-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { savedStateOf } from "../saves/progress.ts";
import { shownSaveAtom, saveDecidesAtom, saveStateWord } from "../saves/save-view.ts";
import { found } from "../state/progress-model.ts";
import { editProgressAtom, progressAtom, progressStorageAtom } from "../state/progress-storage.ts";
import { CONTROL, CONTROL_GAP, CONTROL_PAD_X } from "./classes.ts";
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
  const key = props.progressKey;
  const writable = useAtomValue(
    progressStorageAtom,
    (storage) => storage.writable && !Object.hasOwn(storage.unreadable, key),
  );
  const edit = useAtomValue(editProgressAtom);
  const decides = useAtomValue(saveDecidesAtom, (decide) => decide(key));
  const dense = props.compact === true;
  const disabled = !writable || edit === undefined || (dense && decides);
  const shown = useAtomValue(progressAtom, (progress) => dense && decides && found(progress, key));
  const manual = useAtomValue(progressStorageAtom, (storage) => found(storage.progress, key));
  const checked = dense && decides ? shown : manual;
  const colour = disabled ? "text-w3-disabled" : checked ? "text-w3-bright" : "text-w3-muted";
  const myMark = decides && !dense;
  const saved = useAtomValue(shownSaveAtom, (source) =>
    myMark ? savedStateOf(source, key) : undefined,
  );
  const toggle = (
    <label
      title={dense ? (decides ? t("save.decides") : props.label) : undefined}
      className={`${dense ? `${FILTER_CONTROL} min-h-8.75 border border-w3-frame w3-type-counter gap-1 pe-2 ps-0.5` : `${CONTROL} ${CONTROL_PAD_X} ${CONTROL_GAP} cursor-pointer transition-colors ease-out`} w3-sel-check relative inline-flex shrink-0 items-center has-focus-visible:after:visible has-[img]:has-focus-visible:after:border-w3-accent has-disabled:cursor-default ${colour} ${props.className ?? ""}`}
    >
      <GameCheckbox
        label={myMark ? t("save.myMarkFor", { name: props.name ?? props.label }) : props.label}
        description={
          myMark ? t("save.myMarkHint") : dense && decides ? t("save.decides") : undefined
        }
        keyShortcut={disabled ? undefined : props.keyShortcut}
        checked={checked}
        disabled={disabled}
        onChange={(marked) => void edit?.({ keys: [props.progressKey], marked })}
      />
      {dense ? null : (
        <span className="pt-px">
          {myMark
            ? t("save.myMark")
            : checked
              ? (props.checkedText ?? (props.text === undefined ? t("progress.found") : props.text))
              : (props.text ?? t("progress.mark"))}
        </span>
      )}
    </label>
  );
  if (!myMark) return toggle;
  return (
    <>
      <p className="basis-full text-center text-w3-text w3-type-counter">
        {t("save.fromSave", { state: t(saveStateWord(saved)) })}
      </p>
      {toggle}
    </>
  );
}

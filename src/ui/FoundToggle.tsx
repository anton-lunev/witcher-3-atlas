import { useAtomValue } from "@effect/atom-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { found, setFound } from "../state/progress-model.ts";
import { editProgressAtom, progressStorageAtom } from "../state/progress-storage.ts";
import { FILTER_CONTROL } from "./FilterRow.tsx";
import { GameCheckbox } from "./GameCheckbox.tsx";

export function FoundToggle(props: {
  readonly progressKey: string;
  readonly label: string;
  // The visible words; a quest or objective is done, not found.
  readonly text?: string;
  // The words once checked: "Found", or "Done" for a quest (docs/ui.md §6.18).
  readonly checkedText?: string;
  readonly compact?: boolean;
  readonly className?: string;
  readonly keyShortcut?: string | undefined;
}): ReactNode {
  const { t } = useTranslation();
  const storage = useAtomValue(progressStorageAtom);
  const edit = useAtomValue(editProgressAtom);
  const checked = found(storage.progress, props.progressKey);
  const disabled =
    !storage.writable || edit === undefined || Object.hasOwn(storage.unreadable, props.progressKey);
  const colour = disabled ? "text-w3-disabled" : checked ? "text-w3-bright" : "text-w3-muted";
  return (
    <label
      title={props.compact ? props.label : undefined}
      className={`${FILTER_CONTROL} w3-sel-check relative inline-flex min-h-8.75 shrink-0 items-center gap-1 border border-w3-frame pe-2 ps-0.5 w3-type-counter has-focus-visible:after:visible has-[img]:has-focus-visible:after:border-w3-accent has-disabled:cursor-default ${colour} ${props.className ?? ""}`}
    >
      <GameCheckbox
        label={props.label}
        keyShortcut={disabled ? undefined : props.keyShortcut}
        checked={checked}
        disabled={disabled}
        onChange={(next) => void edit?.((current) => setFound(current, props.progressKey, next))}
      />
      {props.compact
        ? null
        : checked
          ? (props.checkedText ?? (props.text === undefined ? t("progress.found") : props.text))
          : (props.text ?? t("progress.mark"))}
    </label>
  );
}

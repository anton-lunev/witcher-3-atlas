import { useAtomValue } from "@effect/atom-react";
import { use, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { savedStateOf } from "../saves/progress.ts";
import {
  shownSaveAtom,
  saveDecidesAtom,
  saveSkipsAtom,
  saveStateWord,
} from "../saves/save-view.ts";
import { found } from "../state/progress-model.ts";
import { editProgressAtom, progressAtom, progressStorageAtom } from "../state/progress-storage.ts";
import { ActionDensityContext } from "./action-density.ts";
import { buttonVariants } from "../components/ui/button.tsx";
import { CheckControl, CheckLabel } from "./CheckControl.tsx";
import { GameCheckbox } from "./GameCheckbox.tsx";

function useFoundState(key: string) {
  const writable = useAtomValue(progressStorageAtom, (storage) => storage.writable);
  const edit = useAtomValue(editProgressAtom);
  const decides = useAtomValue(saveDecidesAtom, (decide) => decide(key));
  const skips = useAtomValue(saveSkipsAtom, (skip) => skip(key));
  const manual = useAtomValue(progressStorageAtom, (storage) => found(storage.progress, key));
  const unknown = useAtomValue(progressAtom, (progress) => progress.unknown?.(key) === true);
  const saved = useAtomValue(shownSaveAtom, (source) =>
    decides ? savedStateOf(source, key) : undefined,
  );
  return {
    saved,
    unknown,
    editable: writable && edit !== undefined,
    decides,
    skips,
    manual,
    mark: (marked: boolean) => void edit?.({ keys: [key], marked }),
  };
}

// The tooltip names where the box's state comes from (owner, 2026-12-12: "in tooltip it can show
// the source"): the save, your mark, or your mark where a shown save can't record the key.
function useSourceText(
  done: boolean,
  { decides, skips, manual, saved, unknown }: ReturnType<typeof useFoundState>,
): string {
  const { t } = useTranslation();
  if (decides) return t("progress.source.save", { state: t(saveStateWord(saved, done)) });
  if (unknown) return t("save.unknownSource");
  if (skips) return t("progress.source.untracked");
  const state = manual
    ? t(done ? "progress.done" : "progress.found")
    : t(done ? "progress.notDone" : "progress.notFound");
  return t("progress.source.mark", { state });
}

export function FoundHeaderCheck(props: {
  readonly progressKey: string;
  readonly label: string;
  // Names the read-only box apart from another card's while the save decides.
  readonly name: string;
  // A quest is done, not found.
  readonly done?: boolean;
  readonly keyShortcut?: string | undefined;
}): ReactNode {
  const { t } = useTranslation();
  const key = props.progressKey;
  const state = useFoundState(key);
  const { editable, decides, manual, mark } = state;
  const shown = useAtomValue(progressAtom, (progress) => found(progress, key));
  const source = useSourceText(props.done === true, state);
  const readOnly = decides || !editable;
  return (
    <CheckLabel
      tooltip={source}
      className={buttonVariants({
        variant: "header",
        className:
          "has-disabled:cursor-default has-disabled:hover:bg-transparent has-aria-readonly:cursor-default has-aria-readonly:hover:bg-transparent has-aria-checked:text-w3-bright has-focus-visible:outline-2 has-focus-visible:outline-w3-accent",
      })}
    >
      <GameCheckbox
        label={
          decides
            ? t("progress.savedFor", { name: props.name })
            : state.unknown
              ? t("save.unknownMark", { label: props.label })
              : props.label
        }
        description={source}
        keyShortcut={readOnly ? undefined : props.keyShortcut}
        checked={decides ? shown : manual}
        disabled={!decides && !editable}
        readOnly={decides}
        toggleOnEnter={!readOnly}
        onChange={mark}
      />
    </CheckLabel>
  );
}

// True where the card's footer still holds the found toggle: only while the save decides.
export const useFooterToggle = (key: string | undefined): boolean =>
  useAtomValue(saveDecidesAtom, (decide) => key !== undefined && decide(key));

export function FoundToggle(props: {
  readonly progressKey: string;
  readonly label: string;
  // The visible words; a quest or objective is done, not found.
  readonly text?: string;
  // The words once checked: "Found", or "Done" for a quest (docs/ui.md §6.18).
  readonly checkedText?: string;
  readonly keyShortcut?: string | undefined;
  // Names the "My mark" box apart from another card's while the save decides.
  readonly name?: string | undefined;
}): ReactNode {
  const { t } = useTranslation();
  const key = props.progressKey;
  const { editable, decides, manual, mark, saved, unknown } = useFoundState(key);
  const density = use(ActionDensityContext);
  const toggle = (
    <CheckControl
      variant="action"
      size={density}
      label={
        decides
          ? t("save.myMarkFor", { name: props.name ?? props.label })
          : unknown
            ? t("save.unknownMark", { label: props.label })
            : props.label
      }
      description={decides ? t("save.myMarkHint") : undefined}
      text={
        decides
          ? t("save.myMark")
          : manual
            ? (props.checkedText ?? props.text ?? t("progress.found"))
            : (props.text ?? t("progress.mark"))
      }
      keyShortcut={editable ? props.keyShortcut : undefined}
      checked={manual}
      disabled={!editable}
      onChange={mark}
    />
  );
  if (!decides) return toggle;
  return (
    <>
      <p className="order-first basis-full text-center text-w3-text w3-type-counter">
        {t("save.fromSave", { state: t(saveStateWord(saved, key.startsWith("quest:"))) })}
      </p>
      {toggle}
    </>
  );
}

export function FoundCheck(props: {
  readonly progressKey: string;
  readonly label: string;
  readonly done?: boolean;
}): ReactNode {
  const { t } = useTranslation();
  const key = props.progressKey;
  const state = useFoundState(key);
  const { editable, decides, manual, mark } = state;
  const shown = useAtomValue(progressAtom, (progress) => decides && found(progress, key));
  const source = useSourceText(props.done === true, state);
  return (
    <CheckControl
      variant="dense"
      tooltip={source}
      label={state.unknown ? t("save.unknownMark", { label: props.label }) : props.label}
      description={decides ? t("save.decides") : state.unknown ? source : undefined}
      checked={decides ? shown : manual}
      disabled={!editable || decides}
      onChange={mark}
    />
  );
}

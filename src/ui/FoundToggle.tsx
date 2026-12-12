import { useAtomValue } from "@effect/atom-react";
import { use, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { savedStateOf } from "../saves/progress.ts";
import { shownSaveAtom, saveDecidesAtom, saveStateWord } from "../saves/save-view.ts";
import { found } from "../state/progress-model.ts";
import { editProgressAtom, progressAtom, progressStorageAtom } from "../state/progress-storage.ts";
import { ActionDensityContext } from "./action-density.ts";
import { CheckControl } from "./CheckControl.tsx";

function useFoundState(key: string) {
  const writable = useAtomValue(progressStorageAtom, (storage) => storage.writable);
  const edit = useAtomValue(editProgressAtom);
  const decides = useAtomValue(saveDecidesAtom, (decide) => decide(key));
  const manual = useAtomValue(progressStorageAtom, (storage) => found(storage.progress, key));
  return {
    editable: writable && edit !== undefined,
    decides,
    manual,
    mark: (marked: boolean) => void edit?.({ keys: [key], marked }),
  };
}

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
  const { editable, decides, manual, mark } = useFoundState(key);
  const density = use(ActionDensityContext);
  const saved = useAtomValue(shownSaveAtom, (source) =>
    decides ? savedStateOf(source, key) : undefined,
  );
  const toggle = (
    <CheckControl
      variant="action"
      size={density}
      label={decides ? t("save.myMarkFor", { name: props.name ?? props.label }) : props.label}
      description={decides ? t("save.myMarkHint") : undefined}
      text={
        decides
          ? t("save.myMark")
          : manual
            ? (props.checkedText ?? (props.text === undefined ? t("progress.found") : props.text))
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
      <p className="basis-full text-center text-w3-text w3-type-counter">
        {t("save.fromSave", { state: t(saveStateWord(saved)) })}
      </p>
      {toggle}
    </>
  );
}

export function FoundCheck(props: {
  readonly progressKey: string;
  readonly label: string;
}): ReactNode {
  const { t } = useTranslation();
  const key = props.progressKey;
  const { editable, decides, manual, mark } = useFoundState(key);
  const shown = useAtomValue(progressAtom, (progress) => decides && found(progress, key));
  return (
    <CheckControl
      variant="dense"
      title={decides ? t("save.decides") : props.label}
      label={props.label}
      description={decides ? t("save.decides") : undefined}
      checked={decides ? shown : manual}
      disabled={!editable || decides}
      onChange={mark}
    />
  );
}

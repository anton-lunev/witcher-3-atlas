import { useAtomValue } from "@effect/atom-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { GwentCardId } from "../data/schema.ts";
import { saveDecidesAtom } from "../saves/save-view.ts";
import { found, gwentProgressKey } from "../state/progress-model.ts";
import { editProgressAtom, progressAtom, progressStorageAtom } from "../state/progress-storage.ts";
import { GameCheckbox } from "../ui/GameCheckbox.tsx";

// A card the player owns is a manual mark under `gwent:` in the progress record; while a save is
// shown, the save's collection decides and the box is read-only (docs/ui.md §6.23, §6.24).
export function OwnedCheck(props: {
  readonly card: GwentCardId;
  readonly name: string;
  readonly pin: string | undefined;
  readonly children: ReactNode;
}): ReactNode {
  const { t } = useTranslation();
  const key = gwentProgressKey(props.card);
  const decides = useAtomValue(saveDecidesAtom, (decide) => decide(key));
  const unknown = useAtomValue(progressAtom, (progress) => progress.unknown?.(key));
  const label = t("gwent.checklist.owned", { name: props.name });
  const shown = useAtomValue(progressAtom, (progress) => found(progress, key));
  const writable = useAtomValue(progressStorageAtom, (storage) => storage.writable);
  const edit = useAtomValue(editProgressAtom);
  const check = (
    <GameCheckbox
      label={unknown ? t("save.unknownMark", { label }) : label}
      description={decides ? t("save.decides") : unknown ? t("save.unknownSource") : undefined}
      checked={shown}
      disabled={!decides && (!writable || edit === undefined)}
      readOnly={decides}
      onChange={(marked) => void edit?.({ keys: [key], marked })}
    />
  );
  const choose = decides && props.pin !== undefined;
  return (
    <div className="group/shortcut-check w3-sel-map flex min-h-11 min-w-0 flex-1 items-center gap-1 ps-1 transition-colors ease-out hover:bg-w3-row-hover has-focus-visible:after:visible">
      {choose ? check : null}
      <label
        htmlFor={choose ? props.pin : undefined}
        title={props.name}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-1 self-stretch py-0.5 pe-1 has-aria-readonly:cursor-default"
      >
        {choose ? null : check}
        {props.children}
      </label>
    </div>
  );
}

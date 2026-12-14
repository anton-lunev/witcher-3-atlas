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
  readonly label: string;
}): ReactNode {
  const { t } = useTranslation();
  const key = gwentProgressKey(props.card);
  const decides = useAtomValue(saveDecidesAtom, (decide) => decide(key));
  const shown = useAtomValue(progressAtom, (progress) => found(progress, key));
  const manual = useAtomValue(progressStorageAtom, (storage) => found(storage.progress, key));
  const writable = useAtomValue(progressStorageAtom, (storage) => storage.writable);
  const edit = useAtomValue(editProgressAtom);
  return (
    <GameCheckbox
      label={props.label}
      description={decides ? t("save.decides") : undefined}
      checked={decides ? shown : manual}
      disabled={!decides && (!writable || edit === undefined)}
      readOnly={decides}
      onChange={(marked) => void edit?.({ keys: [key], marked })}
    />
  );
}

import { useAtomValue } from "@effect/atom-react";
import type { ReactNode } from "react";
import type { GwentCardId } from "../data/schema.ts";
import { found, gwentProgressKey } from "../state/progress-model.ts";
import { editProgressAtom, progressStorageAtom } from "../state/progress-storage.ts";
import { GameCheckbox } from "../ui/GameCheckbox.tsx";

// A card the player owns is a manual mark under `gwent:` in the progress record (docs/ui.md §6.23).
export function OwnedCheck(props: {
  readonly card: GwentCardId;
  readonly label: string;
}): ReactNode {
  const storage = useAtomValue(progressStorageAtom);
  const edit = useAtomValue(editProgressAtom);
  const key = gwentProgressKey(props.card);
  return (
    <GameCheckbox
      label={props.label}
      checked={found(storage.progress, key)}
      disabled={!storage.writable || edit === undefined || Object.hasOwn(storage.unreadable, key)}
      onChange={(marked) => void edit?.({ keys: [key], marked })}
    />
  );
}

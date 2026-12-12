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
  const key = gwentProgressKey(props.card);
  const checked = useAtomValue(progressStorageAtom, (storage) => found(storage.progress, key));
  const writable = useAtomValue(
    progressStorageAtom,
    (storage) => storage.writable && !Object.hasOwn(storage.unreadable, key),
  );
  const edit = useAtomValue(editProgressAtom);
  return (
    <GameCheckbox
      label={props.label}
      checked={checked}
      disabled={!writable || edit === undefined}
      onChange={(marked) => void edit?.({ keys: [key], marked })}
    />
  );
}

import { useAtomValue } from "@effect/atom-react";
import { successOf } from "../data/atlas-data.ts";
import type { ReactNode } from "react";
import { saveSourceAtom } from "./save-store.ts";
import { useSaveUi } from "./use-save-ui.ts";

// Beside Progress settings while a save source exists; at the top of the Filters tab below 64 rem.
export function SaveStatusChip(props: { readonly onOpenSettings: () => void }): ReactNode {
  const hasSource = successOf(useAtomValue(saveSourceAtom)) !== undefined;
  const saveUi = useSaveUi(hasSource);
  if (!hasSource || saveUi === undefined) return null;
  return <saveUi.SaveChip onOpenSettings={props.onOpenSettings} />;
}

import { useAtomValue } from "@effect/atom-react";
import { AsyncResult } from "effect/reactivity";
import type { ReactNode } from "react";
import { saveSourceAtom } from "./save-store.ts";
import { useSaveUi } from "./use-save-ui.ts";

// Beside Progress settings while a save source exists; at the top of the Filters tab below 64 rem.
export function SaveStatusChip(props: { readonly onOpenSettings: () => void }): ReactNode {
  const result = useAtomValue(saveSourceAtom);
  const hasSource = AsyncResult.isSuccess(result) && result.value !== undefined;
  const saveUi = useSaveUi(hasSource);
  if (!hasSource || saveUi === undefined) return null;
  return <saveUi.SaveChip onOpenSettings={props.onOpenSettings} />;
}

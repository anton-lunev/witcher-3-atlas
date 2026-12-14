import { useAtomValue } from "@effect/atom-react";
import { successOf } from "../data/atlas-data.ts";
import type { ReactNode } from "react";
import { saveSourceAtom } from "./save-store.ts";
import { useSaveUi } from "./use-save-ui.ts";

// A separate row keeps the save picker from being clipped on narrow panels (docs/ui.md 6.24).
export function SaveStatusChip(props: { readonly onOpenSettings: () => void }): ReactNode {
  const hasSource = successOf(useAtomValue(saveSourceAtom)) !== undefined;
  const saveUi = useSaveUi(hasSource);
  if (!hasSource || saveUi === undefined) return null;
  return <saveUi.SaveChip onOpenSettings={props.onOpenSettings} />;
}

import { useAtomValue } from "@effect/atom-react";
import { AsyncResult } from "effect/reactivity";
import { lazy, Suspense, type ReactNode } from "react";
import { saveSourceAtom } from "./save-store.ts";

// The save folder and worker client load only once a save source exists.
const LazySaveChip = lazy(() =>
  import("./lazy-save-ui.ts").then((mod) => ({ default: mod.SaveChip })),
);

// Beside Progress settings while a save source exists; at the top of the Filters tab below 64 rem.
export function SaveStatusChip(props: { readonly onOpenSettings: () => void }): ReactNode {
  const result = useAtomValue(saveSourceAtom);
  if (!AsyncResult.isSuccess(result) || result.value === undefined) return null;
  return (
    <Suspense fallback={null}>
      <LazySaveChip onOpenSettings={props.onOpenSettings} />
    </Suspense>
  );
}

import { useAtomValue } from "@effect/atom-react";
import { AsyncResult } from "effect/reactivity";
import { progressAtom } from "../state/progress-storage.ts";
import {
  completionAtom,
  completionKeysAtom,
  isSettledFailure,
  successOf,
  useDataAtom,
  useOptionalDataAtom,
} from "./atlas-data.ts";
import { needsCompletionKeys, regionTallies, type RegionTallies } from "./completion.ts";

// `absent`: the extract has no completion files, so the start page counts from region files.
export type WorldCompletion =
  | { readonly status: "absent" }
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly tallies: RegionTallies };

// The totals come with the start page; the keys load only once something is marked, since a
// first visit has nothing to count (docs/ui.md section 6.16).
export function useCompletion(): WorldCompletion {
  const progress = useAtomValue(progressAtom);
  const totalsResult = useDataAtom(completionAtom);
  const totals = successOf(totalsResult);
  const wanted = totals !== undefined && needsCompletionKeys(progress);
  const keysResult = useOptionalDataAtom(wanted, completionKeysAtom);
  if (totals === undefined) {
    return AsyncResult.isSuccess(totalsResult) || isSettledFailure(totalsResult)
      ? { status: "absent" }
      : { status: "loading" };
  }
  const keys = successOf(keysResult);
  if (wanted && keys === undefined && !isSettledFailure(keysResult)) return { status: "loading" };
  return { status: "ready", tallies: regionTallies(totals, keys, progress) };
}

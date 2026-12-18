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
import type { CompletionFile } from "./schema.ts";

// `absent`: the extract has no completion files, so the start page counts from region files.
export type WorldCompletion =
  | { readonly status: "absent" }
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly tallies: RegionTallies; readonly totals: CompletionFile };

// A fresh visit needs only totals. Marks and unread parts both need individual keys.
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
  return { status: "ready", totals, tallies: regionTallies(totals, keys, progress) };
}

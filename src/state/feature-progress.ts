import { useAtomValue } from "@effect/atom-react";
import { createContext, use } from "react";
import type { FeatureId } from "../data/schema.ts";
import { progressAtom } from "./preferences.ts";
import { featureProgressKey, found } from "./progress-model.ts";

export const FeatureProgressAliases = createContext<ReadonlyMap<FeatureId, string>>(new Map());

export function useFeatureProgressKey() {
  const aliases = use(FeatureProgressAliases);
  return (id: FeatureId) => aliases.get(id) ?? featureProgressKey(id);
}

export function useFeatureFound() {
  const progress = useAtomValue(progressAtom);
  const keyOf = useFeatureProgressKey();
  return (id: FeatureId) => found(progress, keyOf(id));
}

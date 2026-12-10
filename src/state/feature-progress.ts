import { createContext } from "react";
import type { FeatureId } from "../data/schema.ts";
import { featureProgressKey } from "./progress-model.ts";

export type ProgressAliases = ReadonlyMap<FeatureId, string>;
export const EMPTY_ALIASES: ProgressAliases = new Map();
export const FeatureProgressAliases = createContext(EMPTY_ALIASES);

export const progressKeyOf = (aliases: ProgressAliases, id: FeatureId): string =>
  aliases.get(id) ?? featureProgressKey(id);

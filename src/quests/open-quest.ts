import { createContext } from "react";
import type { QuestId } from "../data/schema.ts";

// The region page's quest opener; undefined for a quest this region's journal lacks, which then
// stays plain text.
export const OpenQuest = createContext<(quest: QuestId) => (() => void) | undefined>(
  () => undefined,
);

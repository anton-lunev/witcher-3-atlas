import type { QuestType } from "../data/schema.ts";

// The map needs the pin letters before the journal or its filters are open.
export const TYPE_MARK_KEYS = {
  main: "quests.mark.main",
  secondary: "quests.mark.secondary",
  contract: "quests.mark.contract",
  "treasure-hunt": "quests.mark.treasureHunt",
} as const satisfies Record<QuestType, string>;

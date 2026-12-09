// The game's pin types, the filter category each is drawn under, and the keys of
// their names in the game's text tables. The extractor imports this module, so it
// imports nothing.

export type CategoryId = "general" | "exploration" | "buffs" | "other" | "hidden";

/** The categories in the order of the game's map menu, each with the key of its name, if the game has one. */
export const CATEGORIES: ReadonlyArray<{
  readonly id: CategoryId;
  readonly labelKey: string | undefined;
}> = [
  { id: "general", labelKey: "map_category_general" },
  { id: "exploration", labelKey: "map_category_exploration" },
  { id: "buffs", labelKey: "map_category_buffs" },
  { id: "other", labelKey: undefined },
  { id: "hidden", labelKey: undefined },
];

const CATEGORY_OF: ReadonlyMap<string, CategoryId> = new Map<string, CategoryId>([
  ["RoadSign", "general"],
  ["NoticeBoard", "general"],
  ["Harbor", "general"],
  ["PlayerStash", "general"],
  ["PlayerStashDiscoverable", "general"],
  ["TreasureHuntMappin", "exploration"],
  ["Entrance", "exploration"],
  ["BossAndTreasure", "exploration"],
  ["Contraband", "exploration"],
  ["BanditCampfire", "exploration"],
  ["MonsterNest", "exploration"],
  ["RescuingTown", "exploration"],
  ["DungeonCrawl", "exploration"],
  ["BanditCamp", "exploration"],
  ["SpoilsOfWar", "exploration"],
  ["InfestedVineyard", "exploration"],
  ["Plegmund", "exploration"],
  ["WineContract", "exploration"],
  ["Hideout", "exploration"],
  ["KnightErrant", "exploration"],
  ["SignalingStake", "exploration"],
  ["Whetstone", "buffs"],
  ["ArmorRepairTable", "buffs"],
  ["PlaceOfPower", "buffs"],
  ["AlchemyTable", "buffs"],
  ["Bookshelf", "buffs"],
  ["MutagenDismantle", "buffs"],
  ["MagicLamp", "other"],
  ["Bed", "other"],
  ["WitcherHouse", "other"],
  ["Rift", "hidden"],
  ["Teleport", "hidden"],
]);

/** The 32 pin types of the game's pin files. */
export const KNOWN_PIN_TYPES: ReadonlyArray<string> = [...CATEGORY_OF.keys()];

// The types whose name key does not follow the rule `map_location_<type in lower
// case>`. PlayerStash and NoticeBoard follow it: their keys are
// `map_location_playerstash` and `map_location_noticeboard`.
const LABEL_KEY_EXCEPTIONS: ReadonlyMap<string, string> = new Map([
  ["PlayerStashDiscoverable", "map_location_playerstash"],
  ["ArmorRepairTable", "map_location_armor_repair_table"],
]);

/** The category `pinType` is drawn under; `other` for a type the atlas does not know. */
export function categoryOf(pinType: string): CategoryId {
  return CATEGORY_OF.get(pinType) ?? "other";
}

/** True for the 32 types of `KNOWN_PIN_TYPES`, case included. */
export function isKnownPinType(pinType: string): boolean {
  return CATEGORY_OF.has(pinType);
}

/** The key of the type's name in the game's text tables, by the game's rule. */
export function pinTypeLabelKey(pinType: string): string {
  return LABEL_KEY_EXCEPTIONS.get(pinType) ?? `map_location_${pinType.toLowerCase()}`;
}

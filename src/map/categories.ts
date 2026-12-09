// The extractor imports this module, so it imports nothing.

export type CategoryId = "general" | "exploration" | "buffs" | "other" | "hidden";

// Order of the game's map menu. `labelKey` is absent when the game does not name the category.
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

export const KNOWN_PIN_TYPES: ReadonlyArray<string> = [...CATEGORY_OF.keys()];

// Names that do not follow `map_location_<type in lower case>`. PlayerStash and
// NoticeBoard do follow it (`map_location_playerstash`, `map_location_noticeboard`).
const LABEL_KEY_EXCEPTIONS: ReadonlyMap<string, string> = new Map([
  ["PlayerStashDiscoverable", "map_location_playerstash"],
  ["ArmorRepairTable", "map_location_armor_repair_table"],
]);

export function categoryOf(pinType: string): CategoryId {
  return CATEGORY_OF.get(pinType) ?? "other";
}

export function isKnownPinType(pinType: string): boolean {
  return CATEGORY_OF.has(pinType);
}

export function pinTypeLabelKey(pinType: string): string {
  return LABEL_KEY_EXCEPTIONS.get(pinType) ?? `map_location_${pinType.toLowerCase()}`;
}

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

// EMerchantMapPinType to the pin type GetMapPinType returns, including the craftsman exception.
export const MERCHANT_PIN_TYPES: ReadonlyMap<string, string> = new Map([
  ["EMMPT_Shopkeeper", "Shopkeeper"],
  ["EMMPT_Blacksmith", "Blacksmith"],
  ["EMMPT_Armorer", "Armorer"],
  ["EMMPT_BoatBuilder", "BoatBuilder"],
  ["EMMPT_Hairdresser", "Hairdresser"],
  ["EMMPT_Herbalist", "Herbalist"],
  ["EMMPT_Alchemist", "Alchemic"],
  ["EMMPT_Innkeeper", "Innkeeper"],
  ["EMMPT_Enchanter", "Enchanter"],
  ["EMMPT_DyeTrader", "DyeMerchant"],
  ["EMMPT_WineTrader", "WineMerchant"],
  ["EMMPT_Cammerlengo", "Cammerlengo"],
]);
export const ARCHMASTER = "Archmaster";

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
  // Placed in the world layers, not pins of the game's map, which defines no category for them.
  ["HollowTree", "other"],
  ["Beehive", "other"],
  ["Corpse", "other"],
  ["GwentPlayer", "other"],
  ["Rift", "hidden"],
  ["Teleport", "hidden"],
]);

// Names that do not follow `map_location_<type in lower case>`. PlayerStash and
// NoticeBoard do follow it (`map_location_playerstash`, `map_location_noticeboard`).
const LABEL_KEY_EXCEPTIONS: ReadonlyMap<string, string> = new Map([
  ["PlayerStashDiscoverable", "map_location_playerstash"],
  ["ArmorRepairTable", "map_location_armor_repair_table"],
  // The item the hives give (def_item_edibles.xml). The game has no text that names a hollow tree.
  ["Beehive", "item_name_honeycomb"],
  ["GwentPlayer", "panel_title_gwint"],
]);

// A hollow tree and a corpse hold loot as the game's Container pin does, so they take its description.
const DESCRIPTION_KEY_EXCEPTIONS: ReadonlyMap<string, string> = new Map([
  ["HollowTree", "map_description_container"],
  ["Corpse", "map_description_container"],
]);

const NAME_PREFIX = "map_location_";

export function categoryOf(pinType: string): CategoryId {
  return CATEGORY_OF.get(pinType) ?? "other";
}

export function isKnownPinType(pinType: string): boolean {
  return CATEGORY_OF.has(pinType);
}

export function pinTypeLabelKey(pinType: string): string {
  return LABEL_KEY_EXCEPTIONS.get(pinType) ?? `${NAME_PREFIX}${pinType.toLowerCase()}`;
}

// The game builds a description key from the name key (docs/data-sources.md, Display names).
export function pinTypeDescriptionKey(pinType: string): string | undefined {
  const label = pinTypeLabelKey(pinType);
  return (
    DESCRIPTION_KEY_EXCEPTIONS.get(pinType) ??
    (label.startsWith(NAME_PREFIX)
      ? `map_description_${label.slice(NAME_PREFIX.length)}`
      : undefined)
  );
}

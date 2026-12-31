import { Array as Arr, Schema } from "effect";
import { GearFacts } from "./gear-schema.ts";

export const RegionId = Schema.String.pipe(Schema.brand("RegionId"));
export type RegionId = typeof RegionId.Type;

export const FeatureId = Schema.String.pipe(Schema.brand("FeatureId"));
export type FeatureId = typeof FeatureId.Type;

export const FloorId = Schema.String.pipe(Schema.brand("FloorId"));
export type FloorId = typeof FloorId.Type;

export const MerchantId = Schema.String.pipe(Schema.brand("MerchantId"));
export type MerchantId = typeof MerchantId.Type;

export const StringId = Schema.String.check(Schema.isPattern(/^[0-9]+$/)).pipe(
  Schema.brand("StringId"),
);
export type StringId = typeof StringId.Type;

export const QuestId = Schema.String.pipe(Schema.brand("QuestId"));
export type QuestId = typeof QuestId.Type;

export const ObjectiveId = Schema.String.pipe(Schema.brand("ObjectiveId"));
export type ObjectiveId = typeof ObjectiveId.Type;

export const LocaleTag = Schema.String.pipe(Schema.brand("LocaleTag"));
export type LocaleTag = typeof LocaleTag.Type;

export const WorldMetres = Schema.Finite.pipe(Schema.brand("WorldMetres"));
export type WorldMetres = typeof WorldMetres.Type;

export const LayerPixels = Schema.Finite.pipe(Schema.brand("LayerPixels"));
export type LayerPixels = typeof LayerPixels.Type;

// A tile column or row. Not checked for sign: a level without any tile has the
// empty box from 0 to -1 (Plan 03, Task 2).
export const TileCoord = Schema.Int.pipe(Schema.brand("TileCoord"));
export type TileCoord = typeof TileCoord.Type;

export const Expansion = Schema.Literals(["base", "hearts-of-stone", "blood-and-wine"]);
export type Expansion = typeof Expansion.Type;

export const LayerKind = Schema.Literals(["regional", "outdoor"]);
export type LayerKind = typeof LayerKind.Type;

export const SourceRef = Schema.Struct({
  bundle: Schema.String,
  depotPath: Schema.String,
  recordIndex: Schema.Natural,
  contentHash: Schema.String,
});
export type SourceRef = typeof SourceRef.Type;

export const WorldPoint = Schema.Struct({
  x: WorldMetres,
  y: WorldMetres,
});
export type WorldPoint = typeof WorldPoint.Type;

export const WorldPosition = Schema.Struct({ ...WorldPoint.fields, z: WorldMetres });
export type WorldPosition = typeof WorldPosition.Type;

export const Feature = Schema.Struct({
  id: FeatureId,
  sourceTag: Schema.String,
  kind: Schema.String,
  pinType: Schema.String,
  position: WorldPosition,
  teleportPosition: Schema.optionalKey(WorldPosition),
  nameStringId: Schema.optionalKey(StringId),
  expansion: Expansion,
  source: SourceRef,
  // The pin's own `map_description_` text, where the game has one (docs/data-sources.md, Display names).
  descriptionStringId: Schema.optionalKey(StringId),
  // The interior floor a pin stands on: inside its footprint and height range, on its picture.
  floorId: Schema.optionalKey(FloorId),
  // Merchants of the same character standing at this Gwent player pin, so the map hides the
  // duplicate pin before gwent.json loads (absent before 2026-12-12 and for unpaired pins).
  pairedMerchants: Schema.optionalKey(Schema.Array(MerchantId)),
});
export type Feature = typeof Feature.Type;

export const FeaturesFile = Schema.Struct({
  region: RegionId,
  features: Schema.Array(Feature),
});
export type FeaturesFile = typeof FeaturesFile.Type;

export const TileLevel = Schema.Struct({
  z: Schema.Natural,
  minX: TileCoord,
  maxX: TileCoord,
  minY: TileCoord,
  maxY: TileCoord,
  absent: Schema.Array(Schema.Struct({ x: TileCoord, y: TileCoord })),
});
export type TileLevel = typeof TileLevel.Type;

// Metres per pixel of each level, coarsest first: OpenLayers refuses a tile
// grid whose resolutions do not strictly decrease.
const Resolutions = Schema.NonEmptyArray(Schema.Finite.check(Schema.isGreaterThan(0))).check(
  Schema.makeFilter((resolutions) =>
    Arr.zip(resolutions, resolutions.slice(1)).every(([coarser, finer]) => finer < coarser)
      ? undefined
      : "each resolution must be smaller than the one before it (coarsest first)",
  ),
);

export const TileLayer = Schema.TaggedUnion({
  Available: {
    kind: LayerKind,
    urlTemplate: Schema.String,
    tileSize: Schema.Int.check(Schema.isGreaterThan(0)),
    origin: WorldPoint,
    resolutions: Resolutions,
    levels: Schema.Array(TileLevel),
  },
  Unavailable: {
    kind: LayerKind,
    reason: Schema.Literals(["not-in-build", "not-extracted"]),
  },
});
export type TileLayer = typeof TileLayer.Type;

export const ControlPoint = Schema.Struct({
  name: Schema.String,
  featureId: Schema.optionalKey(FeatureId),
  world: WorldPoint,
  layer: LayerKind,
  pixel: Schema.Struct({ x: LayerPixels, y: LayerPixels }),
  heldOut: Schema.Boolean,
});
export type ControlPoint = typeof ControlPoint.Type;

export const RegionManifest = Schema.Struct({
  id: RegionId,
  gameWorld: Schema.String,
  // Zero area is allowed: a settings table can have an empty visible rectangle.
  bounds: Schema.Struct({
    minX: WorldMetres,
    minY: WorldMetres,
    maxX: WorldMetres,
    maxY: WorldMetres,
  }).check(
    Schema.makeFilter(({ minX, minY, maxX, maxY }) => [
      ...(minX <= maxX ? [] : [{ path: ["minX"], issue: "minX must not be greater than maxX" }]),
      ...(minY <= maxY ? [] : [{ path: ["minY"], issue: "minY must not be greater than maxY" }]),
    ]),
  ),
  layers: Schema.Array(TileLayer),
  controlPoints: Schema.Array(ControlPoint),
  files: Schema.Struct({
    features: Schema.String,
    interiors: Schema.optionalKey(Schema.String),
    quests: Schema.optionalKey(Schema.String),
    merchants: Schema.optionalKey(Schema.String),
    // The herb points, every container, and the small part of the containers shown by default.
    herbs: Schema.optionalKey(Schema.String),
    containers: Schema.optionalKey(Schema.String),
    featuredContainers: Schema.optionalKey(Schema.String),
    containerFloors: Schema.optionalKey(Schema.String),
    // The region's monster spawns (absent before 2026-12-11).
    monsters: Schema.optionalKey(Schema.String),
  }),
  // True when the region's herbs file holds at least one herb kind, so CatalogFilters can render
  // its Herbs section without waiting for herbs.json (absent before 2026-12-12 and without herbs).
  hasHerbs: Schema.optionalKey(Schema.Literal(true)),
});
export type RegionManifest = typeof RegionManifest.Type;

// A record whose key schema has a check selects only the matching keys and
// drops the rest. Selection uses the encoded key, so keying on a plain string
// that decodes to a StringId makes a key such as "abc" fail instead.
const StringIdKey = Schema.String.pipe(Schema.decodeTo(StringId));

export const StringsFile = Schema.Struct({
  locale: LocaleTag,
  strings: Schema.Record(StringIdKey, Schema.String),
  // The atlas keys whose game string the extractor checked against `en/ui.json`, and that ID: the
  // app lays only these over a catalogue (locales plan, D8). Absent before 2026-12-11.
  gameUi: Schema.optionalKey(Schema.Record(Schema.String, StringId)),
});
export type StringsFile = typeof StringsFile.Type;

export const CoverageSource = Schema.Struct({
  family: Schema.String,
  region: Schema.optionalKey(RegionId),
  found: Schema.Finite,
  emitted: Schema.Finite,
  expected: Schema.optionalKey(Schema.Finite),
  skipped: Schema.Array(Schema.Struct({ reason: Schema.String, count: Schema.Finite })),
});
export type CoverageSource = typeof CoverageSource.Type;

export const CoverageReport = Schema.Struct({
  gameBuild: Schema.String,
  sources: Schema.Array(CoverageSource),
  collisions: Schema.Array(
    Schema.Struct({
      region: RegionId,
      kind: Schema.String,
      sourceTag: Schema.String,
      ids: Schema.Array(FeatureId),
    }),
  ),
  unresolved: Schema.Array(
    Schema.Struct({
      kind: Schema.String,
      reference: Schema.String,
      reason: Schema.String,
    }),
  ),
  encodings: Schema.Array(
    Schema.Struct({
      region: RegionId,
      layer: LayerKind,
      setting: Schema.String,
      bytes: Schema.Finite,
    }),
  ),
  // Each text table found, by table: its files, whether the atlas ships it, and how many of the
  // shipped string IDs fall back to English. Absent before 2026-12-11.
  locales: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        table: Schema.String,
        tag: LocaleTag,
        files: Schema.Array(Schema.String),
        shipped: Schema.Boolean,
        fallbacks: Schema.Struct({ strings: Schema.Finite, itemStrings: Schema.Finite }),
      }),
    ),
  ),
});
export type CoverageReport = typeof CoverageReport.Type;

// Building interiors: each placed interior, its floors with their pictures and
// where each picture lies in the world, and the entrance pins linked to them.
export const InteriorId = Schema.String.pipe(Schema.brand("InteriorId"));
export type InteriorId = typeof InteriorId.Type;

export const FloorImage = Schema.Struct({
  // Relative to the region manifest's folder, as the app and validate-dist resolve it.
  path: Schema.String,
  width: Schema.Int.check(Schema.isGreaterThan(0)),
  height: Schema.Int.check(Schema.isGreaterThan(0)),
});
export type FloorImage = typeof FloorImage.Type;

export const InteriorFloor = Schema.Struct({
  id: FloorId,
  // The game's picture name, "" when the area has none.
  name: Schema.String,
  // Absent for an unmapped floor.
  image: Schema.optionalKey(FloorImage),
  centre: WorldPoint,
  // Degrees.
  yaw: Schema.Finite,
  metresPerPixel: Schema.Finite,
  footprint: Schema.Array(WorldPoint),
  minZ: WorldMetres,
  maxZ: WorldMetres,
  // The storey within the floor's whole plan, 0 lowest, read from the pictures; absent when unmapped.
  level: Schema.optionalKey(Schema.Natural),
});
export type InteriorFloor = typeof InteriorFloor.Type;

export const InteriorEntrance = Schema.Struct({
  featureId: FeatureId,
  floorId: FloorId,
  position: WorldPosition,
  link: Schema.Literals(["inside", "nearest"]),
  // Metres; 0 for an `inside` link.
  distance: Schema.Finite,
});
export type InteriorEntrance = typeof InteriorEntrance.Type;

export const Interior = Schema.Struct({
  id: InteriorId,
  kind: Schema.Literals(["entity", "component"]),
  tags: Schema.Array(Schema.String),
  position: WorldPosition,
  expansion: Expansion,
  floors: Schema.Array(InteriorFloor),
  entrances: Schema.Array(InteriorEntrance),
  source: SourceRef,
  evidence: Schema.Struct({
    placement: Schema.Literals(["entity-position", "component-position"]),
    footprint: Schema.Literals(["stored", "computed"]),
    entrances: Schema.Literal("position"),
  }),
});
export type Interior = typeof Interior.Type;

// One level of a plan joined from several pieces into one seamless picture, drawn unrotated.
export const PlanLevelImage = Schema.Struct({
  // The plan's first interior by ID, as src/interiors/plans.ts groups them.
  interior: InteriorId,
  level: Schema.Natural,
  image: FloorImage,
  centre: WorldPoint,
  metresPerPixel: Schema.Finite,
});
export type PlanLevelImage = typeof PlanLevelImage.Type;

export const InteriorIndex = Schema.Struct({
  region: RegionId,
  interiors: Schema.Array(Interior),
  levelImages: Schema.optionalKey(Schema.Array(PlanLevelImage)),
});
export type InteriorIndex = typeof InteriorIndex.Type;

export const QuestType = Schema.Literals(["main", "secondary", "contract", "treasure-hunt"]);
export type QuestType = typeof QuestType.Type;

// "community-phase": a quest giver placed from its community story phase (`index` the community
// entry); "container": a placed container that always holds a readable (`index` its layer chunk).
export const QuestEvidence = Schema.Struct({
  join: Schema.Literals([
    "layer-entity",
    "cooked-quest-pin",
    "community",
    "community-phase",
    "container",
  ]),
  bundle: Schema.String,
  depotPath: Schema.String,
  index: Schema.Natural,
});
export type QuestEvidence = typeof QuestEvidence.Type;

export const QuestPoint = Schema.TaggedStruct("Point", {
  tag: Schema.String,
  position: WorldPosition,
  featureId: Schema.optionalKey(FeatureId),
  floorId: Schema.optionalKey(FloorId),
  evidence: QuestEvidence,
});
export type QuestPoint = typeof QuestPoint.Type;

export const QuestSearchArea = Schema.TaggedStruct("SearchArea", {
  tag: Schema.String,
  centre: WorldPosition,
  radius: WorldMetres,
  floorId: Schema.optionalKey(FloorId),
  evidence: QuestEvidence,
});
export type QuestSearchArea = typeof QuestSearchArea.Type;

export const QuestMobileTarget = Schema.TaggedStruct("MobileTarget", {
  entityTag: Schema.String,
  knownPositions: Schema.Array(WorldPosition),
  evidence: Schema.Array(QuestEvidence),
});
export type QuestMobileTarget = typeof QuestMobileTarget.Type;

export const QuestUnresolved = Schema.TaggedStruct("Unresolved", {
  tag: Schema.optionalKey(Schema.String),
  reason: Schema.Literals(["no-map-pin", "no-tag", "other-region", "not-found"]),
});
export type QuestUnresolved = typeof QuestUnresolved.Type;

export const DirectLocation = Schema.Union([
  QuestPoint,
  QuestSearchArea,
  QuestMobileTarget,
  QuestUnresolved,
]);
export type DirectLocation = typeof DirectLocation.Type;

export const QuestConditionalTarget = Schema.TaggedStruct("ConditionalTarget", {
  condition: Schema.Literal("disabled-at-start"),
  target: DirectLocation,
});
export type QuestConditionalTarget = typeof QuestConditionalTarget.Type;

export const QuestLocation = Schema.Union([
  QuestPoint,
  QuestSearchArea,
  QuestMobileTarget,
  QuestUnresolved,
  QuestConditionalTarget,
]);
export type QuestLocation = typeof QuestLocation.Type;

const QuestBlockRef = Schema.Struct({
  bundle: Schema.String,
  depotPath: Schema.String,
  index: Schema.Natural,
});

// The map pin a quest-available marker names (docs/data-sources.md, Where a quest starts).
export const QuestStartPin = Schema.Literals([
  "QuestAvailable",
  "QuestAvailableHoS",
  "QuestAvailableBaW",
]);
export type QuestStartPin = typeof QuestStartPin.Type;

// docs/data-sources.md, Where a quest starts. A marker is a script block; "readable",
// "trigger-area" and "conversation" are the nearest blocks before the quest's first activation.
export const QuestStart = Schema.Struct({
  marker: Schema.Literals([
    "notice-board",
    "quest-available",
    "readable",
    "trigger-area",
    "conversation",
  ]),
  graph: QuestBlockRef,
  location: QuestLocation,
  // The pin the game draws for a quest-available marker; other starts take the quest's expansion's.
  pin: Schema.optionalKey(QuestStartPin),
  // How a marker its own graph gives no single quest was attributed.
  attribution: Schema.optionalKey(Schema.Literals(["playing-graph", "quest-code"])),
  // The quest giver's community story phase that placed `location`: the one the graph activates
  // before the block ("graph-setter", with the setter block), or the merchants' default phase.
  phase: Schema.optionalKey(
    Schema.Struct({
      name: Schema.String,
      rule: Schema.Literals(["graph-setter", "community-default"]),
      setter: Schema.optionalKey(QuestBlockRef),
    }),
  ),
});
export type QuestStart = typeof QuestStart.Type;

export const QuestObjective = Schema.Struct({
  id: ObjectiveId,
  order: Schema.Natural,
  stage: Schema.Natural,
  branch: Schema.optionalKey(Schema.Int),
  textStringId: StringId,
  count: Schema.optionalKey(Schema.Natural),
  locations: Schema.Array(QuestLocation),
  // Its place among the quest's objectives in play order from 0, which the quest graph gives;
  // absent when the graph reaches none of them (docs/data-sources.md, Objective play order).
  playOrder: Schema.optionalKey(Schema.Natural),
  // True when the graph walk reached other objectives of the quest but not this one, so its
  // `playOrder` is a guess; the journal lists it apart (docs/data-sources.md, Objective play order).
  orderUnknown: Schema.optionalKey(Schema.Literal(true)),
});
export type QuestObjective = typeof QuestObjective.Type;

export const Quest = Schema.Struct({
  id: QuestId,
  type: QuestType,
  titleStringId: StringId,
  expansion: Expansion,
  journal: Schema.Struct({ bundle: Schema.String, depotPath: Schema.String }),
  starts: Schema.Array(QuestStart),
  objectives: Schema.Array(QuestObjective),
  // The suggested level from the game's quest level tables; absent where they have none.
  level: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThan(0))),
  // For a quest without a level, the level its chain across every region gives it, which the
  // journal sorts it by and never shows (docs/data-sources.md, Chain level).
  chainLevel: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThan(0))),
  // The journal's description entries in the journal's order; the first opens the quest.
  descriptionStringIds: Schema.optionalKey(Schema.NonEmptyArray(StringId)),
  // The quests whose success the graph shows just before this quest's first activation.
  after: Schema.optionalKey(
    Schema.NonEmptyArray(Schema.Struct({ quest: QuestId, titleStringId: StringId })),
  ),
  // Among the region's quests of one title, its place in story order from 1
  // (docs/data-sources.md, Parts of one title).
  part: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))),
});
export type Quest = typeof Quest.Type;

export const QuestIndex = Schema.Struct({
  region: RegionId,
  quests: Schema.Array(Quest),
  // The journal's "Suggested level" label (`panel_item_required_level`).
  levelLabelStringId: Schema.optionalKey(StringId),
});
export type QuestIndex = typeof QuestIndex.Type;

// Loot: the game's loot tables and items, and what the layers place that holds loot
// (docs/data-sources.md, Loot definitions, Container loot and Herbs).

// The game's item name, such as "Allspice root".
export const ItemId = Schema.String.pipe(Schema.brand("ItemId"));
export type ItemId = typeof ItemId.Type;

// The game's loot table name, such as "_herb__Allspice root".
export const LootTableId = Schema.String.pipe(Schema.brand("LootTableId"));
export type LootTableId = typeof LootTableId.Type;

export const ContainerId = Schema.String.pipe(Schema.brand("ContainerId"));
export type ContainerId = typeof ContainerId.Type;

export const CountRange = Schema.Struct({ min: Schema.Int, max: Schema.Int });
export type CountRange = typeof CountRange.Type;

// A file the extractor read, which a record names by its index in a list of these.
export const SourceFile = Schema.Struct({
  bundle: Schema.String,
  depotPath: Schema.String,
  contentHash: Schema.String,
});
export type SourceFile = typeof SourceFile.Type;

// What the data says about an entry being drawn (docs/data-sources.md, Container loot,
// Randomness). The roll is native code, so `Stated` is the game's raw number, never a percentage.
export const LootOdds = Schema.TaggedUnion({
  Guaranteed: {},
  Pool: {},
  Stated: { value: Schema.Finite },
  Unstated: {},
});
export type LootOdds = typeof LootOdds.Type;

const PlayerLevel = Schema.Int.check(Schema.isGreaterThan(0));

export const LootEntry = Schema.Struct({
  // Absent from the file's `items` when no item file defines it (an unresolved row of the coverage report).
  item: ItemId,
  quantity: CountRange,
  // The player levels the entry is drawn at; a bound that is absent does not limit.
  minLevel: Schema.optionalKey(PlayerLevel),
  maxLevel: Schema.optionalKey(PlayerLevel),
  odds: LootOdds,
});
export type LootEntry = typeof LootEntry.Type;

// A journal creature GUID, four upper-case hex groups: the form a save's journal stores.
export const BestiaryId = Schema.String.check(
  Schema.isPattern(/^[0-9A-F]{8}-[0-9A-F]{8}-[0-9A-F]{8}-[0-9A-F]{8}$/),
).pipe(Schema.brand("BestiaryId"));
export type BestiaryId = typeof BestiaryId.Type;

// Who gives a table's items, where the atlas can tell (docs/data-sources.md, Loot givers): a
// creature or person that drops them, by the game's name for it, else by a readable form of the
// table's ID; a quest's loot, with the quest when one is known; a shop's stock; a container's random
// pool; or herbs the map places nowhere (absent before 2026-12-12).
export const LootGiver = Schema.Union([
  Schema.TaggedStruct("Creature", {
    name: Schema.String,
    nameStringId: Schema.optionalKey(StringId),
    // The bestiary entries whose templates name the table (absent before 2026-12-11 and when none).
    bestiary: Schema.optionalKey(Schema.Array(BestiaryId)),
  }),
  // A `_monster_add__` table, which every creature of a kind adds to its own drop.
  Schema.TaggedStruct("ManyCreatures", {}),
  Schema.TaggedStruct("Quest", { quest: Schema.optionalKey(QuestId) }),
  Schema.TaggedStruct("Shop", {}),
  Schema.TaggedStruct("Container", {}),
  Schema.TaggedStruct("Herb", {}),
]);
export type LootGiver = typeof LootGiver.Type;

export const LootTable = Schema.Struct({
  id: LootTableId,
  // How many times the table is drawn from.
  rolls: CountRange,
  minLevel: Schema.optionalKey(PlayerLevel),
  maxLevel: Schema.optionalKey(PlayerLevel),
  // The table's own `chance`, the game's raw number.
  chance: Schema.optionalKey(Schema.Finite),
  entries: Schema.Array(LootEntry),
  // An index in the loot file's `files`.
  source: Schema.Natural,
  // Absent for a herb's table and in extracts before 2026-12-12.
  giver: Schema.optionalKey(LootGiver),
  // A template's own inventory, read as a table (absent before 2026-12-12): each entry is given
  // on its own, none is drawn, so `rolls` says nothing (docs/data-sources.md, Fixed inventories).
  fixed: Schema.optionalKey(Schema.Literal(true)),
  // Items a quest puts in one container, its giver that quest (absent before 2026-12-12): each
  // entry is given on its own (docs/data-sources.md, Quest-placed items).
  placed: Schema.optionalKey(Schema.Literal(true)),
});
export type LootTable = typeof LootTable.Type;

export const ItemQuality = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 5 }));

// An item's inventory icon, relative to atlas.json: a WebP named by its content hash
// (docs/data-sources.md, Item icons).
export const ItemIconFile = Schema.String.check(
  Schema.isPattern(/^data\/items\/[a-z0-9_-]+\.[0-9a-f]{16}\.webp$/),
);
export type ItemIconFile = typeof ItemIconFile.Type;

// One shard of the item tooltips, relative to atlas.json (docs/data-sources.md, Item tooltip).
export const ItemDetailsPath = Schema.String.check(
  Schema.isPattern(/^data\/items\/details-[0-9]+\.[0-9a-f]{16}\.json$/),
);

export const LootItem = Schema.Struct({
  id: ItemId,
  // Present for an item a shipped container, herb or merchant stock table can give.
  nameStringId: Schema.optionalKey(StringId),
  // The game's word for the item's category, only for a shown item that has no name text.
  kindStringId: Schema.optionalKey(StringId),
  category: Schema.String,
  // 4 is relic, 5 witcher gear.
  quality: Schema.optionalKey(ItemQuality),
  // The item carries the game's `Quest` tag.
  quest: Schema.Boolean,
  icon: Schema.optionalKey(ItemIconFile),
  // The quest a quest item belongs to, by the rule of docs/data-sources.md, Quest items.
  questId: Schema.optionalKey(QuestId),
  // A shown item's `CatalogItem` `scales`, so a card's line needs no other file. Since 2026-12-14.
  scales: Schema.optionalKey(Schema.Literals(["everywhere", "range"])),
});
export type LootItem = typeof LootItem.Type;

// The game's own words the item tooltip labels its lines with.
export const ItemLabels = Schema.Struct({
  requiredLevel: Schema.optionalKey(StringId),
  weight: Schema.optionalKey(StringId),
  // Rarity names by quality, 1 to 5.
  rarity: Schema.Array(Schema.Struct({ quality: ItemQuality, nameStringId: StringId })),
});
export type ItemLabels = typeof ItemLabels.Type;

const indexesIn =
  (what: string, size: number) =>
  (index: number): string | undefined =>
    index < size ? undefined : `${what} ${index} is past the ${size} listed`;

const AbilityRange = Schema.Struct({ min: Schema.Finite, max: Schema.Finite });
export const AbilityStat = Schema.Struct({
  attribute: Schema.String,
  nameStringId: Schema.optionalKey(StringId),
  base: Schema.optionalKey(AbilityRange),
  mult: Schema.optionalKey(AbilityRange),
  add: Schema.optionalKey(AbilityRange),
});
export type AbilityStat = typeof AbilityStat.Type;

export const LootFile = Schema.Struct({
  files: Schema.Array(SourceFile),
  items: Schema.Array(LootItem),
  tables: Schema.Array(LootTable),
  // The item tooltips, in shards an item's ID picks (`itemShard` in src/data/item-details.ts).
  details: Schema.optionalKey(Schema.Array(ItemDetailsPath)),
  labels: Schema.optionalKey(ItemLabels),
  abilities: Schema.optionalKey(
    Schema.Array(Schema.Tuple([Schema.String, Schema.Array(AbilityStat)])),
  ),
  // The journal title of every quest an item names.
  quests: Schema.optionalKey(
    Schema.Array(Schema.Struct({ id: QuestId, titleStringId: Schema.optionalKey(StringId) })),
  ),
  // Each New Game+ diagram the game swaps in where a container holds its base diagram, both listed
  // in `items` (docs/data-sources.md, Item catalogue, Static lists). Absent before 2026-12-12.
  ngPlus: Schema.optionalKey(Schema.Array(Schema.Struct({ item: ItemId, base: ItemId }))),
}).check(
  Schema.makeFilter(({ files, tables, items, ngPlus }) => {
    const check = indexesIn("file", files.length);
    const listed = new Set<string>(items.map(({ id }) => id));
    return [
      ...tables.flatMap(({ source }) => check(source) ?? []),
      ...(ngPlus ?? []).flatMap(({ item, base }) =>
        [item, base].filter((id) => !listed.has(id)).map((id) => `${id} is not listed`),
      ),
    ].at(0);
  }),
);
export type LootFile = typeof LootFile.Type;

// One stat line of an item tooltip: the summed attribute of its base abilities.
export const ItemStat = Schema.Struct({
  attribute: Schema.String,
  nameStringId: StringId,
  min: Schema.Finite,
  max: Schema.Finite,
  // Shown as a percentage of the stored fraction.
  percent: Schema.optionalKey(Schema.Literal(true)),
});
export type ItemStat = typeof ItemStat.Type;

// A set bonus: the pieces it needs and the game's text, whose `$S$` marks take `params` in order.
export const ItemSetBonus = Schema.Struct({
  pieces: Schema.Int,
  textStringId: StringId,
  params: Schema.Array(Schema.Finite),
});
export type ItemSetBonus = typeof ItemSetBonus.Type;

// The bonuses of the set a piece of witcher gear belongs to; `lockedStringId` when the piece is not
// upgraded far enough to count (docs/data-sources.md, Item tooltip).
export const ItemSet = Schema.Struct({
  bonuses: Schema.Array(ItemSetBonus),
  lockedStringId: Schema.optionalKey(StringId),
});
export type ItemSet = typeof ItemSet.Type;

// A weapon's or armour piece's main stat and required level follow the player's level: everywhere,
// or only in a merchant's stock (docs/data-sources.md, Item tooltip).
export const ItemScaling = Schema.Struct({
  where: Schema.Literals(["everywhere", "merchants"]),
  attribute: Schema.optionalKey(Schema.String),
  nameStringId: Schema.optionalKey(StringId),
});
export type ItemScaling = typeof ItemScaling.Type;

// The witcher school set tags of gameParams.ws (`ITEM_SET_TAG_*`), in its order.
export const ItemSetTag = Schema.Literals([
  "BearSet",
  "GryphonSet",
  "LynxSet",
  "WolfSet",
  "RedWolfSet",
  "ViperSet",
  "VampireSet",
  "NetflixSet",
]);
export type ItemSetTag = typeof ItemSetTag.Type;

// What an item tooltip says about one item, from its definition and base abilities. `level` to
// `levelMax` is the required level's range where an item's level is drawn from one.
// `category`, `setTag` and `expansion` are absent before 2026-12-11; `expansion` is absent for the
// base game.
export const ItemFacts = Schema.Struct({
  // The tooltip's category: the definition's, or `secondary` for a secondary weapon.
  category: Schema.optionalKey(Schema.String),
  setTag: Schema.optionalKey(ItemSetTag),
  expansion: Schema.optionalKey(Expansion),
  typeStringId: Schema.optionalKey(StringId),
  descriptionStringId: Schema.optionalKey(StringId),
  level: Schema.optionalKey(Schema.Int),
  levelMax: Schema.optionalKey(Schema.Int),
  scaling: Schema.optionalKey(ItemScaling),
  weight: Schema.optionalKey(Schema.Finite),
  price: Schema.optionalKey(Schema.Int),
  rolledQuality: Schema.optionalKey(
    Schema.Struct({ min: ItemQuality, max: ItemQuality }).check(
      Schema.makeFilter(({ min, max }) => min < max || "rolled quality needs min < max"),
    ),
  ),
  levelTags: Schema.optionalKey(Schema.UniqueArray(Schema.Literals(["EP1", "OlgierdSabre"]))),
  // A steel sword's hidden SilverDamage counts towards the level even without a tooltip line.
  otherMetal: Schema.optionalKey(
    AbilityRange.check(
      Schema.makeFilter(({ min, max }) => min <= max || "other metal needs min ≤ max"),
    ),
  ),
  stats: Schema.Array(ItemStat),
  // Definition contributions before the tooltip folds in a generated range or combines types.
  statParts: Schema.optionalKey(Schema.Array(AbilityStat)),
  set: Schema.optionalKey(ItemSet),
});
export type ItemFacts = typeof ItemFacts.Type;

// An item a diagram or formula names, self-contained so the tooltip needs no other file.
export const ItemRef = Schema.Struct({
  item: ItemId,
  nameStringId: Schema.optionalKey(StringId),
  kindStringId: Schema.optionalKey(StringId),
  icon: Schema.optionalKey(ItemIconFile),
  quality: Schema.optionalKey(ItemQuality),
  quantity: Schema.Int,
});
export type ItemRef = typeof ItemRef.Type;

export const ItemCraft = Schema.Struct({
  kind: Schema.Literals(["Schematic", "Recipe"]),
  crafted: Schema.Struct({ ...ItemRef.fields, facts: Schema.optionalKey(ItemFacts) }),
  ingredients: Schema.Array(ItemRef),
});
export type ItemCraft = typeof ItemCraft.Type;

export const ItemDetail = Schema.Struct({
  id: ItemId,
  ...ItemFacts.fields,
  craft: Schema.optionalKey(ItemCraft),
});
export type ItemDetail = typeof ItemDetail.Type;

export const ItemDetailsFile = Schema.Struct({ items: Schema.Array(ItemDetail) });
export type ItemDetailsFile = typeof ItemDetailsFile.Type;

// One item of the item catalogue: every item the game defines with a name, and every item a map
// source gives (docs/data-sources.md, Item catalogue). Its tooltip is in the loot file's shards.
export const CatalogItem = Schema.Struct({
  id: ItemId,
  nameStringId: Schema.optionalKey(StringId),
  // The game's word for the category, only for an item that has no name text.
  kindStringId: Schema.optionalKey(StringId),
  category: Schema.String,
  quality: Schema.optionalKey(ItemQuality),
  quest: Schema.optionalKey(Schema.Literal(true)),
  icon: Schema.optionalKey(ItemIconFile),
  // The required level, or its range, as the tooltip's.
  level: Schema.optionalKey(Schema.Int),
  levelMax: Schema.optionalKey(Schema.Int),
  // The witcher school or other set tag, as the tooltip's. Absent in extracts before 2026-12-12.
  setTag: Schema.optionalKey(ItemSetTag),
  // Its level follows the player's: wherever it is had, or held to its level range where it is
  // found (`ItemScaling` `everywhere` or `merchants`). Absent for a fixed level and before 2026-12-14.
  scales: Schema.optionalKey(Schema.Literals(["everywhere", "range"])),
  // Absent for the base game.
  expansion: Schema.optionalKey(Expansion),
  // A shipped container, herb or merchant stock table can give it: the loot file lists it by name.
  onMap: Schema.optionalKey(Schema.Literal(true)),
  // The diagrams and formulae that craft it, by item ID.
  craftedBy: Schema.optionalKey(Schema.Array(ItemId)),
  // The quests whose reward gives it; since 2026-12-12 also a reward a quest's dialogue scene gives
  // (docs/data-sources.md, Quest givers), for any item.
  rewardOf: Schema.optionalKey(Schema.Array(QuestId)),
  // The quest a quest item belongs to (docs/data-sources.md, Quest items).
  questId: Schema.optionalKey(QuestId),
  // The rest are absent before 2026-12-12 (docs/data-sources.md, Item catalogue). Geralt knows the
  // diagram or formula from the start.
  known: Schema.optionalKey(Schema.Literal(true)),
  // An account or platform reward of `rewardsmap.csv`.
  account: Schema.optionalKey(Schema.Literal(true)),
  // The files show it is never given: every inventory that holds it marks it unlootable, or the
  // game defines it as an NPC's weapon only.
  notGiven: Schema.optionalKey(Schema.Literals(["unlootable", "npc-weapon"])),
  // The rest are absent before 2026-12-12, and written only for an item with no place on the map
  // (docs/data-sources.md, Quest givers). The quests whose graphs or scenes hand it to Geralt, less
  // those of `rewardOf`.
  givenBy: Schema.optionalKey(Schema.Array(QuestId)),
  // The quests that put it on another entity, a container, a person or a notice board, less those
  // of `rewardOf` and `givenBy`.
  placedBy: Schema.optionalKey(Schema.Array(QuestId)),
  // A file under the quest folders that no known quest plays gives it to Geralt, or else places it,
  // and no named quest does.
  unnamedQuest: Schema.optionalKey(Schema.Literals(["given", "placed"])),
});
export type CatalogItem = typeof CatalogItem.Type;

export const ItemCatalogFile = Schema.Struct({
  items: Schema.Array(CatalogItem),
  // The journal title of every quest an item names.
  quests: Schema.Array(Schema.Struct({ id: QuestId, titleStringId: Schema.optionalKey(StringId) })),
}).check(
  Schema.makeFilter(({ items, quests }) => {
    const ids = new Set<string>(items.map((item) => item.id));
    const titled = new Set<string>(quests.map((quest) => quest.id));
    return items
      .flatMap((item) => [
        ...(item.craftedBy ?? []).flatMap((by) =>
          ids.has(by) ? [] : [`${item.id} is crafted by ${by}, which is not listed`],
        ),
        ...[
          ...(item.rewardOf ?? []),
          ...(item.givenBy ?? []),
          ...(item.placedBy ?? []),
          ...(item.questId === undefined ? [] : [item.questId]),
        ]
          .filter((quest) => !titled.has(quest))
          .map((quest) => `${item.id} names the quest ${quest}, which is not listed`),
        ...(item.levelMax !== undefined && (item.level === undefined || item.levelMax < item.level)
          ? [`${item.id} has a level range without its start`]
          : []),
      ])
      .at(0);
  }),
);
export type ItemCatalogFile = typeof ItemCatalogFile.Type;

export const FloorRef = Schema.Struct({ interior: InteriorId, floor: FloorId });
export type FloorRef = typeof FloorRef.Type;

export const HerbKind = Schema.Struct({
  item: ItemId,
  nameStringId: Schema.optionalKey(StringId),
  tables: Schema.Array(LootTableId),
  templates: Schema.Array(Schema.String),
  // How many rows of `points` are of this kind: the kinds' rows follow each other in kind order.
  count: Schema.Natural,
});
export type HerbKind = typeof HerbKind.Type;

// Metres rounded to the centimetre, one row per herb, grouped by kind and sorted by x, y, z
// within it; the ID is `<region>/W3Herb/<item>/<x>/<y>/<z>` (docs/data-sources.md, Herbs).
export const HerbPoints = Schema.Struct({
  x: Schema.Array(WorldMetres),
  y: Schema.Array(WorldMetres),
  z: Schema.Array(WorldMetres),
});
export type HerbPoints = typeof HerbPoints.Type;

export const HerbsFile = Schema.Struct({
  region: RegionId,
  kinds: Schema.Array(HerbKind),
  floors: Schema.Array(FloorRef),
  points: HerbPoints,
  // The herbs inside an interior floor: [row, index in `floors`], by row.
  inside: Schema.Array(Schema.Tuple([Schema.Natural, Schema.Natural])),
  // The entity IdTag GUID of each row, in the text form of a container's `sourceTag`, "" when the
  // herb stores none: what a save's opened-container list names. Absent in extracts before 2026-12-11.
  tags: Schema.optionalKey(Schema.Array(Schema.String)),
  // [row, IdTag] of each herb left out as a repeat of the kept herb of that row: same kind, same
  // place. Absent in extracts before 2026-12-11.
  alsoTags: Schema.optionalKey(Schema.Array(Schema.Tuple([Schema.Natural, Schema.String]))),
}).check(
  Schema.makeFilter(({ kinds, floors, points, inside, tags, alsoTags }) => {
    const rows = points.x.length;
    if (points.y.length !== rows || points.z.length !== rows) {
      return "every column of points must have one value per herb";
    }
    if (kinds.reduce((sum, kind) => sum + kind.count, 0) !== rows) {
      return "the kinds' counts must add up to the rows of points";
    }
    if (tags !== undefined && tags.length !== rows) {
      return `tags must have one value per herb: ${tags.length} tags for ${rows} rows`;
    }
    const row = indexesIn("row", rows);
    const floor = indexesIn("floor", floors.length);
    return [
      ...inside.flatMap(([at, index]) => [row(at) ?? [], floor(index) ?? []].flat()),
      ...(alsoTags ?? []).flatMap(([at]) => row(at) ?? []),
    ].at(0);
  }),
);
export type HerbsFile = typeof HerbsFile.Type;

export const ContainerKind = Schema.Literals([
  "chest",
  "barrel",
  "sack",
  "crate",
  "corpse",
  "hollow-tree",
  "beehive",
  "other",
]);
export type ContainerKind = typeof ContainerKind.Type;

// One `CR4LootParam` of a template: its tables, and how many of them are used.
export const LootParam = Schema.Struct({
  tables: Schema.Array(
    Schema.Struct({ table: LootTableId, chance: Schema.optionalKey(Schema.Finite) }),
  ),
  use: Schema.optionalKey(CountRange),
  alwaysPresent: Schema.Boolean,
});
export type LootParam = typeof LootParam.Type;

export const ContainerTemplate = Schema.Struct({
  path: Schema.String,
  params: Schema.Array(LootParam),
  // How many of `params` are used; absent when the template keeps the game's default.
  pick: Schema.optionalKey(CountRange),
  // The template's `displayName` where the English table has its text (Container loot, Names).
  nameStringId: Schema.optionalKey(StringId),
});
export type ContainerTemplate = typeof ContainerTemplate.Type;

// Why a container is shown by default, each reason with its evidence (Container loot, Notable).
export const NotableRule = Schema.Union([
  Schema.TaggedStruct("GuaranteedTreasure", {
    entries: Schema.NonEmptyArray(Schema.Struct({ table: LootTableId, item: ItemId })),
  }),
  Schema.TaggedStruct("TreasureHunt", {}),
  Schema.TaggedStruct("PinnedByGame", { featureId: FeatureId, distance: Schema.Finite }),
]);
export type NotableRule = typeof NotableRule.Type;

export const ContainerFlag = Schema.Literals([
  "quest-layer",
  "hidden-at-start",
  "locked",
  "looting-disabled",
]);
export type ContainerFlag = typeof ContainerFlag.Type;

export const Container = Schema.Struct({
  id: ContainerId,
  // The persistent `idTag` GUID, for a later join with saves. The position is rounded to the centimetre.
  sourceTag: Schema.optionalKey(Schema.String),
  className: Schema.String,
  kind: ContainerKind,
  position: WorldPosition,
  // An index in the file's `templates`.
  template: Schema.Natural,
  // The placement's own pick, which replaces the template's.
  pick: Schema.optionalKey(CountRange),
  // The tables a quest puts in it, apart from the template's (absent before 2026-12-12;
  // docs/data-sources.md, Quest-placed items).
  placed: Schema.optionalKey(Schema.NonEmptyArray(LootTableId)),
  // Absent for a container that is not notable.
  notable: Schema.optionalKey(Schema.NonEmptyArray(NotableRule)),
  // From the items it always holds: a `Quest`-tagged item, an item of quality 4 or more.
  badges: Schema.optionalKey(Schema.NonEmptyArray(Schema.Literals(["quest", "relic"]))),
  flags: Schema.optionalKey(Schema.NonEmptyArray(ContainerFlag)),
  key: Schema.optionalKey(ItemId),
  factOnOpen: Schema.optionalKey(Schema.String),
  // `factOnOpen` when nothing else in the game sets that fact, so a save's facts show the container
  // was opened (absent before 2026-12-14; docs/data-sources.md, Container loot, Opened facts).
  openedFact: Schema.optionalKey(Schema.NonEmptyString),
  // An index in the file's `floors`.
  floor: Schema.optionalKey(Schema.Natural),
  // The pins that show this container: its hollow tree or beehive, or the treasure pins that own it.
  pins: Schema.optionalKey(Schema.NonEmptyArray(FeatureId)),
  // The expansion whose folder holds its layer; absent for the base game.
  expansion: Schema.optionalKey(Expansion),
  // `layer` is an index in the file's `layers`, `chunk` the entity's chunk in it.
  source: Schema.Struct({ layer: Schema.Natural, chunk: Schema.Natural }),
}).check(
  Schema.makeFilter(
    ({ openedFact, factOnOpen }) =>
      openedFact === undefined ||
      (openedFact === factOnOpen && openedFact !== "None") ||
      "openedFact must name the container's own factOnOpen",
  ),
);
export type Container = typeof Container.Type;

export const ContainersFile = Schema.Struct({
  region: RegionId,
  layers: Schema.Array(SourceFile),
  templates: Schema.Array(ContainerTemplate),
  floors: Schema.Array(FloorRef),
  containers: Schema.Array(Container),
  // In the featured file only: how many containers the full file holds, so a count needs no download.
  total: Schema.optionalKey(Schema.Natural),
}).check(
  Schema.makeFilter(({ layers, templates, floors, containers }) => {
    const layer = indexesIn("layer", layers.length);
    const template = indexesIn("template", templates.length);
    const floor = indexesIn("floor", floors.length);
    return containers
      .flatMap((container) =>
        [
          layer(container.source.layer) ?? [],
          template(container.template) ?? [],
          container.floor === undefined ? [] : (floor(container.floor) ?? []),
        ].flat(),
      )
      .at(0);
  }),
);
export type ContainersFile = typeof ContainersFile.Type;

export const FloorContainers = Schema.Array(
  Schema.Struct({
    id: Container.fields.id,
    kind: Container.fields.kind,
    position: Container.fields.position,
    pins: Container.fields.pins,
    floorId: FloorId,
    nameStringId: ContainerTemplate.fields.nameStringId,
  }),
);
export type FloorContainers = typeof FloorContainers.Type;

// Merchants and craftsmen: where the game spawns each vendor, what kind it is and what it sells
// (docs/data-sources.md, Merchants).

// "day" when the time slot holds 12:00.
export const MerchantSchedule = Schema.Literals(["day", "night"]);
export type MerchantSchedule = typeof MerchantSchedule.Type;

// An action point's `layer` is the depot path of the layer that places it; `tag` is absent when
// the community action names that layer but no tags.
export const MerchantLocation = Schema.TaggedUnion({
  ActionPoint: {
    position: WorldPosition,
    tag: Schema.optionalKey(Schema.String),
    layer: Schema.String,
    schedule: MerchantSchedule,
  },
  Cached: { position: WorldPosition, phase: Schema.String },
  EncounterArea: { centre: WorldPosition },
  Unresolved: {
    reason: Schema.Literals(["tag-not-placed", "no-position"]),
    tag: Schema.optionalKey(Schema.String),
  },
});
export type MerchantLocation = typeof MerchantLocation.Type;

// What must hold for the phase, as the game stores it. `first` marks an encounter's first quest
// phase; a quest node with a single unnamed phase adds no condition.
export const MerchantCondition = Schema.TaggedUnion({
  Fact: {
    fact: Schema.String,
    operator: Schema.Literals(["=", "!=", "<", "<=", ">", ">="]),
    value: Schema.Int,
  },
  EncounterPhase: { phase: Schema.optionalKey(Schema.String), first: Schema.Boolean },
  StoryPhase: { phase: Schema.String },
  CreatureGroup: { group: Schema.String },
  HiddenLayer: { layer: Schema.String },
  DisabledEncounter: {},
  Other: { className: Schema.String },
});
export type MerchantCondition = typeof MerchantCondition.Type;

export const MerchantInterior = Schema.Struct({ instanceId: InteriorId, floorId: FloorId });
export type MerchantInterior = typeof MerchantInterior.Type;

export const MerchantSource = Schema.TaggedUnion({
  // `spawnTree` is the included tree that defines the creature, absent for the encounter's own.
  Encounter: {
    bundle: Schema.String,
    depotPath: Schema.String,
    chunk: Schema.Natural,
    definition: Schema.String,
    spawnTree: Schema.optionalKey(Schema.String),
  },
  Community: {
    bundle: Schema.String,
    depotPath: Schema.String,
    entry: Schema.Natural,
    entity: Schema.Natural,
  },
});
export type MerchantSource = typeof MerchantSource.Type;

// "new-game" when game data proves the phase holds in a new game: every condition is a fact
// that holds at 0. Any other condition makes it "story" (docs/data-sources.md, Merchants).
export const MerchantAvailability = Schema.Literals(["new-game", "story"]);
export type MerchantAvailability = typeof MerchantAvailability.Type;

export const MerchantPhase = Schema.Struct({
  location: MerchantLocation,
  conditions: Schema.Array(MerchantCondition),
  availability: MerchantAvailability,
  interior: Schema.optionalKey(MerchantInterior),
  source: MerchantSource,
});
export type MerchantPhase = typeof MerchantPhase.Type;

export const CraftsmanType = Schema.Literals([
  "Undefined",
  "Smith",
  "Armorer",
  "Crafter",
  "Enchanter",
]);
export type CraftsmanType = typeof CraftsmanType.Type;

export const CraftsmanLevel = Schema.Literals([
  "Undefined",
  "Journeyman",
  "Master",
  "GrandMaster",
  "ArchMaster",
]);
export type CraftsmanLevel = typeof CraftsmanLevel.Type;

// `EInventoryFundsType` without its prefix; "Avg" is the script's default.
export const MerchantFunds = Schema.Literals([
  "Unlimited",
  "Rich",
  "Avg",
  "Poor",
  "RichQuickStart",
  "Broke",
]);
export type MerchantFunds = typeof MerchantFunds.Type;

// The default phase's location, conditions, availability, interior and source, then the other
// phases as alternatives. One merchant per NPC source: an encounter definition, or one template
// in a community file and its add-on twin.
export const Merchant = Schema.Struct({
  id: MerchantId,
  template: Schema.String,
  pinType: Schema.String,
  pinTypes: Schema.NonEmptyArray(Schema.String),
  // The template's `displayName`.
  nameStringId: Schema.optionalKey(StringId),
  craftsman: Schema.Array(Schema.Struct({ type: CraftsmanType, level: CraftsmanLevel })),
  stock: Schema.Array(LootTableId),
  funds: MerchantFunds,
  expansion: Expansion,
  location: MerchantLocation,
  conditions: Schema.Array(MerchantCondition),
  availability: MerchantAvailability,
  interior: Schema.optionalKey(MerchantInterior),
  alternatives: Schema.Array(MerchantPhase),
  source: MerchantSource,
});
export type Merchant = typeof Merchant.Type;

// The game's name and description of each pin type the file's merchants use (`map_location_<type>`).
export const MerchantPinType = Schema.Struct({
  pinType: Schema.String,
  nameStringId: Schema.optionalKey(StringId),
  descriptionStringId: Schema.optionalKey(StringId),
});
export type MerchantPinType = typeof MerchantPinType.Type;

export const MerchantsFile = Schema.Struct({
  region: RegionId,
  pinTypes: Schema.Array(MerchantPinType),
  merchants: Schema.Array(Merchant),
});
export type MerchantsFile = typeof MerchantsFile.Type;

// The bestiary and the monsters' spawns (docs/superpowers/plans/2026-12-11-monsters.md, section 6).
// An entry's 64 × 64 icon or large picture, relative to atlas.json: a WebP named by its content hash.
export const BestiaryArtFile = Schema.String.check(
  Schema.isPattern(/^data\/bestiary\/[a-z0-9_-]+\.[0-9a-f]{16}\.webp$/),
);
export type BestiaryArtFile = typeof BestiaryArtFile.Type;

// The signs the game's bestiary names by their localisation key (glossaryBestiaryMenu.ws, TryGetSignData).
export const BestiarySign = Schema.Literals(["Aard", "Axii", "Igni", "Quen", "Yrden"]);
export type BestiarySign = typeof BestiarySign.Type;

// One name of the entry's `itemsUsedAgainstCreature`, in the game's order.
export const BestiaryWeakness = Schema.TaggedUnion({
  Item: { item: ItemId },
  Sign: { sign: BestiarySign, labelStringId: Schema.optionalKey(StringId) },
});
export type BestiaryWeakness = typeof BestiaryWeakness.Type;

// One paragraph: its text and its journal GUID, which a save activates when the story unlocks it.
export const BestiaryParagraph = Schema.Struct({
  stringId: StringId,
  guid: Schema.String,
});
export type BestiaryParagraph = typeof BestiaryParagraph.Type;

export const BestiaryFamily = Schema.Struct({
  // The family group's script tag, never shown.
  id: Schema.String,
  nameStringId: Schema.optionalKey(StringId),
});
export type BestiaryFamily = typeof BestiaryFamily.Type;

// The monsters' traits from their templates (docs/data-sources.md, Monster traits).
// The `<type>_resistance_perc` attributes `GetResistForDamage` reads (damageManagerTypes.ws), by stem.
export const ResistanceType = Schema.Literals([
  "Physical",
  "Slashing",
  "Piercing",
  "Bludgeoning",
  "Rending",
  "Elemental",
  "Fire",
  "Frost",
  "Poison",
  "Bleeding",
  "Burning",
  "Force",
  "Shock",
  "Will",
]);
export type ResistanceType = typeof ResistanceType.Type;

// The `EEffectType` values without `EET_` (effectTypes.ws) that a template's `CBuffImmunityParam`
// can block and the player can cause.
export const EffectKind = Schema.Literals([
  "Knockdown",
  "HeavyKnockdown",
  "Stagger",
  "LongStagger",
  "Burning",
  "Frozen",
  "SlowdownFrost",
  "Slowdown",
  "Poison",
  "PoisonCritical",
  "Bleeding",
  "Confusion",
  "Hypnotized",
  "AxiiGuardMe",
  "Blindness",
  "Paralyzed",
  "Immobilized",
]);
export type EffectKind = typeof EffectKind.Type;

export const HealthType = Schema.Literals(["Vitality", "Essence"]);
export type HealthType = typeof HealthType.Type;

// A resistance as a fraction, capped at 1 as `MinF(1, …)` caps it; negative when the damage grows.
const ResistanceValue = Schema.Finite.check(Schema.isLessThanOrEqualTo(1));

const uniqueBy = <T>(key: (each: T) => string, what: string) =>
  Schema.makeFilter((list: ReadonlyArray<T>) =>
    new Set(list.map(key)).size === list.length ? undefined : `${what} repeats`,
  );

export const SpawnResistance = Schema.Struct({
  type: ResistanceType,
  value: ResistanceValue,
  // Only when the spawn's templates differ, and only above `value`, which may then be 0.
  valueMax: Schema.optionalKey(ResistanceValue),
}).check(
  Schema.makeFilter(({ value, valueMax }) =>
    (valueMax === undefined ? value !== 0 : value < valueMax)
      ? undefined
      : "a resistance needs a nonzero value, or one below valueMax",
  ),
);
export type SpawnResistance = typeof SpawnResistance.Type;

export const EntryResistance = Schema.Struct({
  type: ResistanceType,
  min: ResistanceValue,
  max: ResistanceValue,
}).check(
  Schema.makeFilter(({ min, max }) =>
    min <= max && (min !== 0 || max !== 0)
      ? undefined
      : "a resistance range needs min ≤ max, not both 0",
  ),
);
export type EntryResistance = typeof EntryResistance.Type;

const Resistances = <S extends typeof SpawnResistance | typeof EntryResistance>(item: S) =>
  Schema.Array(item).check(
    uniqueBy(({ type }: { readonly type: string }) => type, "a resistance type"),
  );

const Immunities = Schema.Array(EffectKind).check(uniqueBy((kind: string) => kind, "an effect"));
const Carried = Schema.Array(ItemId).check(uniqueBy((item: string) => item, "an item"));

export const BestiaryEntry = Schema.Struct({
  id: BestiaryId,
  // The creature's script identifier, never shown.
  tag: Schema.String,
  nameStringId: Schema.optionalKey(StringId),
  // An index in the file's `families`.
  family: Schema.optionalKey(Schema.Natural),
  icon: Schema.optionalKey(BestiaryArtFile),
  picture: Schema.optionalKey(BestiaryArtFile),
  weaknesses: Schema.Array(BestiaryWeakness),
  // In the journal's index order; their texts are in the locale's `bestiaryStrings` file.
  descriptions: Schema.Array(BestiaryParagraph),
  drops: Schema.Array(LootTableId),
  // The drops some template of the entry gives only by chance or not at all: never "always".
  uncertainDrops: Schema.optionalKey(Schema.Array(LootTableId)),
  // Contracts that name the entry (`huntingQuestPath`, `monsterShortcut`), titled in `quests`.
  quests: Schema.Array(QuestId),
  expansion: Expansion,
  // From encounter levels only, without the shown `levelFakeAddon`.
  levels: Schema.optionalKey(CountRange),
  // Across the entry's live templates (not `_base`, health above 1): how many use each.
  healthTypes: Schema.optionalKey(
    Schema.Array(Schema.Struct({ type: HealthType, kinds: Schema.Natural })).check(
      uniqueBy(({ type }: { readonly type: string }) => type, "a health type"),
    ),
  ),
  flies: Schema.optionalKey(Schema.Literal(true)),
  // `vitalityRegen` or `essenceRegen` with its `AutoVitalityRegen` or `AutoEssenceRegen` auto effect.
  regenerates: Schema.optionalKey(Schema.Literal(true)),
  // Across the live templates at their encounter levels.
  resistances: Schema.optionalKey(Resistances(EntryResistance)),
  // The effects every live template blocks.
  immunities: Schema.optionalKey(Immunities),
  // The base oil of each `monsterCategory` the templates use.
  oils: Schema.optionalKey(Carried),
  carries: Schema.optionalKey(Carried),
  // How many spawns each region places, for the tab and the search row.
  regions: Schema.Array(Schema.Struct({ region: RegionId, spawns: Schema.Natural })),
  source: SourceRef,
});
export type BestiaryEntry = typeof BestiaryEntry.Type;

// The game's own names for the effects and health types, where its string table has one (docs/data-sources.md,
// Traits); the page falls back to its own words for the rest.
export const TraitLabels = Schema.Struct({
  effects: Schema.Array(Schema.Struct({ effect: EffectKind, nameStringId: StringId })).check(
    uniqueBy(({ effect }: { readonly effect: string }) => effect, "an effect"),
  ),
  health: Schema.Array(Schema.Struct({ type: HealthType, nameStringId: StringId })).check(
    uniqueBy(({ type }: { readonly type: string }) => type, "a health type"),
  ),
});
export type TraitLabels = typeof TraitLabels.Type;

export const BestiaryFile = Schema.Struct({
  families: Schema.Array(BestiaryFamily),
  entries: Schema.Array(BestiaryEntry),
  quests: Schema.Array(Schema.Struct({ id: QuestId, titleStringId: Schema.optionalKey(StringId) })),
  // Since 2026-12-11.
  labels: Schema.optionalKey(TraitLabels),
}).check(
  Schema.makeFilter(({ families, entries, quests }) => {
    const family = indexesIn("family", families.length);
    const titled = new Set<string>(quests.map(({ id }) => id));
    return [
      ...entries.flatMap((entry) =>
        entry.family === undefined ? [] : (family(entry.family) ?? []),
      ),
      ...entries.flatMap((entry) =>
        entry.quests
          .filter((quest) => !titled.has(quest))
          .map((quest) => `${quest} is not in quests`),
      ),
    ].at(0);
  }),
);
export type BestiaryFile = typeof BestiaryFile.Type;

// The locale's description texts, in the strings file's form.
export const BestiaryStringsFile = StringsFile;
export type BestiaryStringsFile = StringsFile;

// The merchants' conditions, and an entry's time slot in game seconds of the day.
export const MonsterCondition = Schema.Union([
  MerchantCondition,
  Schema.TaggedStruct("TimeSlot", { begin: Schema.Natural, end: Schema.Natural }),
]);
export type MonsterCondition = typeof MonsterCondition.Type;

// A world-layer encounter, or a community's table entry and its first joined entity (monsters plan,
// section 1.4; docs/data-sources.md, Monsters).
export const MonsterSource = Schema.TaggedUnion({
  Encounter: { bundle: Schema.String, depotPath: Schema.String, chunk: Schema.Natural },
  Community: {
    bundle: Schema.String,
    depotPath: Schema.String,
    entry: Schema.Natural,
    entity: Schema.Natural,
  },
});
export type MonsterSource = typeof MonsterSource.Type;

const MonsterLevel = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

export const MonsterSpawnEntry = Schema.Struct({
  entry: BestiaryId,
  // The templates' stored level; `levelMax` only when they differ.
  level: Schema.optionalKey(MonsterLevel),
  levelMax: Schema.optionalKey(MonsterLevel),
  // The summed `totalSpawnLimit`; `respawns` in its place when a creature's limit means none (since
  // 2026-12-14).
  limit: Schema.optionalKey(Schema.Natural),
  respawns: Schema.optionalKey(Schema.Literal(true)),
  // The traits of the templates the spawn places for this entry. The health type only when they agree.
  healthType: Schema.optionalKey(HealthType),
  // `CAIFlyingMonsterCombat` in a template's AI; only `true`.
  flies: Schema.optionalKey(Schema.Literal(true)),
  // At the spawn's level; only nonzero ones.
  resistances: Schema.optionalKey(Resistances(SpawnResistance)),
  // The effects every template of the entry blocks.
  immunities: Schema.optionalKey(Immunities),
  // Trophies and mutagens a template's inventory holds, which go to the body.
  carries: Schema.optionalKey(Carried),
  // The loot tables the spawn's own templates name, a subset of the entry's `drops` (since
  // 2026-12-11), and those some of them do not always drop.
  drops: Schema.optionalKey(Schema.Array(LootTableId)),
  uncertainDrops: Schema.optionalKey(Schema.Array(LootTableId)),
}).check(
  Schema.makeFilter(({ level, levelMax }) =>
    levelMax === undefined || (level !== undefined && level < levelMax)
      ? undefined
      : "levelMax needs a lower level",
  ),
  Schema.makeFilter(({ limit, respawns }) =>
    limit === undefined || respawns === undefined ? undefined : "respawns has no limit",
  ),
);
export type MonsterSpawnEntry = typeof MonsterSpawnEntry.Type;

// One encounter, or one community entry's place, whose creatures join the bestiary. Its ID has the
// feature form `<region>/<Encounter or Community>/<tag>`, so the URL's `sel` can select it.
export const MonsterSpawn = Schema.Struct({
  id: FeatureId,
  position: WorldPosition,
  floorId: Schema.optionalKey(FloorId),
  // The trigger area's diagonal in metres, rounded to 10; 0 for a community, which has none.
  across: Schema.Natural,
  entries: Schema.NonEmptyArray(MonsterSpawnEntry),
  conditions: Schema.Array(MonsterCondition),
  availability: MerchantAvailability,
  // The nest pin that links the encounter.
  nest: Schema.optionalKey(FeatureId),
  guards: Schema.optionalKey(Schema.NonEmptyArray(FeatureId)),
  // Extracts before 2026-12-14 and ambiguous quest conditions both leave the guardian unlabelled.
  guardQuest: Schema.optionalKey(
    Schema.Struct({
      quest: QuestId,
      titleStringId: StringId,
      when: Schema.Literals(["during", "after"]),
    }),
  ),
  expansion: Expansion,
  source: MonsterSource,
});
export type MonsterSpawn = typeof MonsterSpawn.Type;

export const MonstersFile = Schema.Struct({
  region: RegionId,
  spawns: Schema.Array(MonsterSpawn),
});
export type MonstersFile = typeof MonstersFile.Type;

// Gwent: the game's cards, the decks its players use, the characters who play and where each card
// comes from (docs/data-sources.md, Gwent).
// A card's `name` in def_gwint_cards_final.xml or def_gwint_battle_king_cards.xml, such as "geralt".
export const GwentCardId = Schema.String.pipe(Schema.brand("GwentCardId"));
export type GwentCardId = typeof GwentCardId.Type;

// A `deck_collection` name in def_gwint_decks.xml, as a game's `deckName` names it.
export const GwentDeckId = Schema.String.pipe(Schema.brand("GwentDeckId"));
export type GwentDeckId = typeof GwentDeckId.Type;

export const GwentPlayerId = Schema.String.pipe(Schema.brand("GwentPlayerId"));
export type GwentPlayerId = typeof GwentPlayerId.Type;

// `faction_index` without its prefix; F_NO_MANS_LAND is the game's Monsters.
export const GwentFaction = Schema.Literals([
  "Neutral",
  "NorthernRealms",
  "Nilfgaard",
  "Scoiatael",
  "Monsters",
  "Skellige",
]);
export type GwentFaction = typeof GwentFaction.Type;

// `type_flags` without the TYPE_ prefix; KING is a leader card.
export const GwentCardType = Schema.Literals([
  "Creature",
  "Hero",
  "Melee",
  "Ranged",
  "Siege",
  "Spy",
  "Weather",
  "RowModifier",
  "GlobalEffect",
  "Spell",
  "FriendlyEffect",
  "Leader",
]);
export type GwentCardType = typeof GwentCardType.Type;

export const GwentDifficulty = Schema.Literals(["Easy", "Medium", "Hard"]);
export type GwentDifficulty = typeof GwentDifficulty.Type;

// The quest graph block a game or reward is stored in.
export const GraphBlockRef = Schema.Struct({
  bundle: Schema.String,
  depotPath: Schema.String,
  chunk: Schema.Natural,
});
export type GraphBlockRef = typeof GraphBlockRef.Type;

// Won: a win against the player gives the card. Stock and Container: a merchant's stock table or a
// shipped container's table holds the card's item. Quest: a quest graph gives it outside a game.
export const GwentCardSource = Schema.TaggedUnion({
  Won: { player: GwentPlayerId, deck: GwentDeckId },
  Stock: { table: LootTableId, merchants: Schema.Array(MerchantId) },
  Container: { table: LootTableId },
  Quest: { quest: Schema.optionalKey(QuestId), graph: GraphBlockRef },
});
export type GwentCardSource = typeof GwentCardSource.Type;

// A card's face art, relative to atlas.json: small for lists, large for its details
// (docs/data-sources.md, Gwent card art).
export const GwentArtFile = Schema.String.check(
  Schema.isPattern(/^data\/gwent\/[a-z0-9_-]+\.[0-9a-f]{16}\.webp$/),
);
export type GwentArtFile = typeof GwentArtFile.Type;

// What the deck builder draws on a card, by its sprites' frame labels (`CardSlot.setupCardWithTemplate`,
// docs/data-sources.md, Gwent card faces): the strength badge (absent on a leader), the combat row's
// icon and the ability's icon (each absent when the card shows none).
export const GwentBadge = Schema.Literals([
  "Hero",
  "Default",
  "horn",
  "clearsky",
  "frost",
  "fog",
  "rain",
  "dummy",
  "scorch",
  "mushroom",
  "storm",
]);
export type GwentBadge = typeof GwentBadge.Type;
export const GwentRowIcon = Schema.Literals(["RangedMelee", "Melee", "Ranged", "Siege"]);
export type GwentRowIcon = typeof GwentRowIcon.Type;
export const GwentAbilityIcon = Schema.Literals([
  "horn",
  "summonClones",
  "nurse",
  "spy",
  "stMorale",
  "impNeighbours",
  "agile",
  "scorch",
  "mushroom",
  "morph",
  "spe_scorch",
  "suicide_summon",
]);
export type GwentAbilityIcon = typeof GwentAbilityIcon.Type;
export const GwentCardFace = Schema.Struct({
  badge: Schema.optionalKey(GwentBadge),
  row: Schema.optionalKey(GwentRowIcon),
  ability: Schema.optionalKey(GwentAbilityIcon),
});
export type GwentCardFace = typeof GwentCardFace.Type;

export const GwentCard = Schema.Struct({
  id: GwentCardId,
  index: Schema.Int,
  nameStringId: Schema.optionalKey(StringId),
  // Absent when no item file defines the card's item and no loot table names it.
  item: Schema.optionalKey(ItemId),
  faction: GwentFaction,
  power: Schema.Int,
  types: Schema.Array(GwentCardType),
  // card_sources.csv: the game's area code per copy of the card's item, such as "NML".
  origins: Schema.Array(Schema.Struct({ area: Schema.String, copies: Schema.Int })),
  sources: Schema.Array(GwentCardSource),
  // An index in the file's `files`.
  source: Schema.Natural,
  picture: Schema.optionalKey(Schema.Struct({ small: GwentArtFile, large: GwentArtFile })),
  // The card's quote, its `description`.
  descriptionStringId: Schema.optionalKey(StringId),
  // The ability the game's card tooltip names (`CardTemplate.tooltipString`) and its title.
  abilityStringId: Schema.optionalKey(StringId),
  abilityTitleStringId: Schema.optionalKey(StringId),
  // Absent before 2026-12-14.
  face: Schema.optionalKey(GwentCardFace),
});
export type GwentCard = typeof GwentCard.Type;

// The game's own words for a card's details (`GetGwintCardDescription`, guiTooltipComponent.ws).
export const GwentLabels = Schema.Struct({
  faction: Schema.optionalKey(StringId),
  type: Schema.optionalKey(StringId),
  strength: Schema.optionalKey(StringId),
  ability: Schema.optionalKey(StringId),
  leader: Schema.optionalKey(StringId),
  special: Schema.optionalKey(StringId),
  weather: Schema.optionalKey(StringId),
  hero: Schema.optionalKey(StringId),
  creature: Schema.optionalKey(StringId),
  range: Schema.optionalKey(StringId),
  close: Schema.optionalKey(StringId),
  ranged: Schema.optionalKey(StringId),
  siege: Schema.optionalKey(StringId),
  // Absent before 2026-12-14.
  agile: Schema.optionalKey(StringId),
});
export type GwentLabels = typeof GwentLabels.Type;

// The faction of the deck's leader card.
export const GwentDeck = Schema.Struct({
  id: GwentDeckId,
  faction: GwentFaction,
  leader: Schema.optionalKey(GwentCardId),
  source: Schema.Natural,
});
export type GwentDeck = typeof GwentDeck.Type;

// One `CGwintMinigame`: the deck it deals the player's opponent, the cards a win gives (`randomReward`
// when a win gives a random card from the merchant's list) and the quest its graph belongs to.
// `playerFaction` is the faction the game makes the player use. `opponentInferred`, only ever true,
// marks a game whose scenes name several characters equally often, so dialogue lines picked one.
export const GwentGame = Schema.Struct({
  deck: GwentDeckId,
  difficulty: Schema.optionalKey(GwentDifficulty),
  playerFaction: Schema.optionalKey(GwentFaction),
  rewards: Schema.Array(GwentCardId),
  randomReward: Schema.Boolean,
  quest: Schema.optionalKey(QuestId),
  opponentInferred: Schema.optionalKey(Schema.Literal(true)),
  source: GraphBlockRef,
});
export type GwentGame = typeof GwentGame.Type;

// A character the scene before a game names; `features` are its pins in the region features files.
// `merchants` pairs a pin with the merchants of the same template standing at the same point.
export const GwentPlayer = Schema.Struct({
  id: GwentPlayerId,
  nameStringId: Schema.optionalKey(StringId),
  templates: Schema.NonEmptyArray(Schema.String),
  games: Schema.NonEmptyArray(GwentGame),
  features: Schema.Array(FeatureId),
  merchants: Schema.optionalKey(
    Schema.Array(Schema.Struct({ feature: FeatureId, merchant: MerchantId })),
  ),
});
export type GwentPlayer = typeof GwentPlayer.Type;

export const GwentFile = Schema.Struct({
  files: Schema.Array(SourceFile),
  factions: Schema.Array(
    Schema.Struct({ faction: GwentFaction, nameStringId: Schema.optionalKey(StringId) }),
  ),
  cards: Schema.Array(GwentCard),
  decks: Schema.Array(GwentDeck),
  players: Schema.Array(GwentPlayer),
  // Games whose opponent no scene names.
  games: Schema.Array(GwentGame),
  // The journal title of every quest a game or a card source names, as some have no region.
  quests: Schema.optionalKey(
    Schema.Array(Schema.Struct({ id: QuestId, titleStringId: Schema.optionalKey(StringId) })),
  ),
  labels: Schema.optionalKey(GwentLabels),
}).check(
  Schema.makeFilter(({ files, cards, decks }) => {
    const check = indexesIn("file", files.length);
    return [...cards, ...decks].flatMap(({ source }) => check(source) ?? []).at(0);
  }),
);
export type GwentFile = typeof GwentFile.Type;

// The search index: every region's places, merchants, quests, items and Gwent cards, by string ID
// (docs/data-sources.md, Search index). `region` is an index in the file's `regions`; `sel` is the
// URL's selection that opens the spot, and `x`, `y` its camera centre, at 0.1 m.
const SearchSpotFields = {
  region: Schema.Natural,
  sel: FeatureId,
  x: Schema.optionalKey(Schema.Finite),
  y: Schema.optionalKey(Schema.Finite),
  floor: Schema.optionalKey(FloorId),
  // The nearest signpost's or harbour's name; absent for a signpost or harbour itself.
  near: Schema.optionalKey(StringId),
  name: Schema.optionalKey(StringId),
};

export const SearchSpot = Schema.TaggedUnion({
  // A map pin; without a name its pin type names it.
  Pin: { ...SearchSpotFields, pinType: Schema.String },
  // `kinds` are the merchant's pin types, its trades.
  Merchant: { ...SearchSpotFields, pinType: Schema.String, kinds: Schema.Array(Schema.String) },
  Container: { ...SearchSpotFields, kind: ContainerKind },
  // A herb kind's first point in the region, and how many points it has there.
  Herb: { ...SearchSpotFields, item: ItemId, count: Schema.Natural },
});
export type SearchSpot = typeof SearchSpot.Type;

export const SearchQuest = Schema.Struct({
  region: Schema.Natural,
  id: QuestId,
  titleStringId: StringId,
  type: QuestType,
  expansion: Expansion,
  part: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))),
  // The nearest signpost or harbour to the quest's first start with a position.
  near: Schema.optionalKey(StringId),
});
export type SearchQuest = typeof SearchQuest.Type;

// How the item is had, as indexes in the file's `spots`: the merchants who sell it, the notable
// containers or treasure pins that always hold it, and the herb kinds it is picked from; and as
// indexes in `items`, the diagrams and formulae that craft it (absent before 2026-12-10).
// `category` to `expansion` come from the item tooltips (absent before 2026-12-11): a diagram's
// level and set are its crafted item's, and a name several items share takes the widest levels.
export const SearchItem = Schema.Struct({
  gear: Schema.optionalKey(GearFacts),
  nameStringId: StringId,
  icon: Schema.optionalKey(ItemIconFile),
  quality: Schema.optionalKey(ItemQuality),
  category: Schema.optionalKey(Schema.String),
  level: Schema.optionalKey(Schema.Int),
  levelMax: Schema.optionalKey(Schema.Int),
  setTag: Schema.optionalKey(ItemSetTag),
  expansion: Schema.optionalKey(Expansion),
  sold: Schema.Array(Schema.Natural),
  found: Schema.Array(Schema.Natural),
  picked: Schema.Array(Schema.Natural),
  crafted: Schema.optionalKey(Schema.Array(Schema.Natural)),
  // The pinned containers whose random tables may give it, apart from the places that always do
  // (docs/data-sources.md, Search index). Absent when none and before 2026-12-12.
  mayHold: Schema.optionalKey(Schema.Array(Schema.Natural)),
  // A New Game+ diagram the game swaps in where its base diagram, this index in `items`, is held;
  // its places are the base's containers (absent before 2026-12-12).
  ngPlusOf: Schema.optionalKey(Schema.Natural),
});
export type SearchItem = typeof SearchItem.Type;

// Who gives the card: the players who give it for a win, the merchants who sell it, the
// containers that hold it (indexes in `spots`) and the quests that give it (in `quests`). A random
// card is also given by every player of the file's `random`.
export const SearchCard = Schema.Struct({
  nameStringId: StringId,
  picture: Schema.optionalKey(GwentArtFile),
  won: Schema.Array(Schema.Natural),
  sold: Schema.Array(Schema.Natural),
  found: Schema.Array(Schema.Natural),
  quests: Schema.Array(Schema.Natural),
  random: Schema.optionalKey(Schema.Literal(true)),
});
export type SearchCard = typeof SearchCard.Type;

// One bestiary entry: how many spawns each region places (`region` an index in `regions`); none
// when the map places it nowhere (absent before 2026-12-11).
export const SearchMonster = Schema.Struct({
  entry: BestiaryId,
  nameStringId: Schema.optionalKey(StringId),
  icon: Schema.optionalKey(BestiaryArtFile),
  spawns: Schema.Array(
    Schema.Struct({ region: Schema.Natural, count: Schema.Int.check(Schema.isGreaterThan(0)) }),
  ),
});
export type SearchMonster = typeof SearchMonster.Type;

export const SearchFile = Schema.Struct({
  regions: Schema.Array(RegionId),
  // The names of the merchants' pin types, which no legend lists.
  kinds: Schema.Array(Schema.Struct({ pinType: Schema.String, nameStringId: StringId })),
  spots: Schema.Array(SearchSpot),
  quests: Schema.Array(SearchQuest),
  items: Schema.Array(SearchItem),
  cards: Schema.Array(SearchCard),
  // The players whose win may give a random card (`randomReward`), as spots: the places of every
  // card marked `random` (docs/data-sources.md, Search index).
  random: Schema.Array(Schema.Natural),
  // The bestiary's entries (absent before 2026-12-11).
  monsters: Schema.optionalKey(Schema.Array(SearchMonster)),
  // The game's words for the items' categories and rarities (absent before 2026-12-11).
  itemLabels: Schema.optionalKey(
    Schema.Struct({
      categories: Schema.Array(Schema.Struct({ category: Schema.String, nameStringId: StringId })),
      rarity: Schema.Array(Schema.Struct({ quality: ItemQuality, nameStringId: StringId })),
    }),
  ),
}).check(
  Schema.makeFilter(({ regions, spots, quests, items, cards, random, monsters }) => {
    const region = indexesIn("region", regions.length);
    const quest = indexesIn("quest", quests.length);
    // A place's verb comes from its list, so each list holds only spots of its kind.
    const spot = (tags: ReadonlyArray<SearchSpot["_tag"]>, what: string) => (at: number) => {
      const tag = spots[at]?._tag;
      if (tag === undefined) return `spot ${at} is past the ${spots.length} listed`;
      return tags.includes(tag) ? undefined : `${what} names a ${tag} spot, ${at}`;
    };
    const merchant = spot(["Merchant"], "a seller");
    const holder = spot(["Container", "Pin"], "a container");
    const itemNames = new Set(items.map(({ nameStringId }) => nameStringId));
    return [
      ...[...spots, ...quests].flatMap((entry) => region(entry.region) ?? []),
      ...(monsters ?? []).flatMap(({ spawns }) => spawns.flatMap((at) => region(at.region) ?? [])),
      ...items.flatMap((item) => [
        ...(item.sold.length +
          item.found.length +
          item.picked.length +
          (item.crafted?.length ?? 0) +
          (item.mayHold?.length ?? 0) ===
        0
          ? [`item ${item.nameStringId} has no place`]
          : []),
        ...(item.crafted ?? []).flatMap((at) =>
          at < items.length ? [] : [`diagram ${at} is past the ${items.length} items`],
        ),
        ...(item.ngPlusOf === undefined || item.ngPlusOf < items.length
          ? []
          : [`base diagram ${item.ngPlusOf} is past the ${items.length} items`]),
        ...item.sold.flatMap((at) => merchant(at) ?? []),
        ...item.found.flatMap((at) => holder(at) ?? []),
        ...(item.mayHold ?? []).flatMap((at) => holder(at) ?? []),
        ...item.picked.flatMap((at) => spot(["Herb"], "a herb")(at) ?? []),
      ]),
      ...cards.flatMap((card) => [
        // `findSources` resolves a name to the item first, so a shared name would hide the card.
        ...(itemNames.has(card.nameStringId)
          ? [`card ${card.nameStringId} shares its name with an item`]
          : []),
        ...card.won.flatMap((at) => spot(["Pin", "Merchant"], "a player")(at) ?? []),
        ...card.sold.flatMap((at) => merchant(at) ?? []),
        ...card.found.flatMap((at) => holder(at) ?? []),
        ...card.quests.flatMap((at) => quest(at) ?? []),
      ]),
      ...random.flatMap((at) => spot(["Pin", "Merchant"], "a player")(at) ?? []),
    ].at(0);
  }),
);
export type SearchFile = typeof SearchFile.Type;

// An element's box in twips of the game's 1920 × 1080 stage (20 per pixel): x, y, width, height.
export const ViewBox = Schema.Tuple([
  Schema.Int,
  Schema.Int,
  Schema.Int.check(Schema.isGreaterThan(0)),
  Schema.Int.check(Schema.isGreaterThan(0)),
]);
export type ViewBox = typeof ViewBox.Type;

export const PinSymbolId = Schema.String.check(Schema.isPattern(/^[A-Za-z][A-Za-z0-9_]*$/)).pipe(
  Schema.brand("PinSymbolId"),
);
export type PinSymbolId = typeof PinSymbolId.Type;

// The art files the extractor writes from the model (docs/data-sources.md, Art files), relative to
// atlas.json: an SVG document, or a lossless WebP or PNG for an element that is one bitmap.
export const ArtFile = Schema.String.check(
  Schema.isPattern(/^data\/(?:pins|ui)\/[A-Za-z][A-Za-z0-9_-]*\.[0-9a-f]{16}\.(?:svg|webp|png)$/),
);
export type ArtFile = typeof ArtFile.Type;

// One file per device pixel ratio 1, 2 and 3: no line is thinner than one device pixel, and a
// bitmap drawn smaller than its pixels is sampled on the device pixels. Equal files share one name.
export const ArtFiles = Schema.Tuple([ArtFile, ArtFile, ArtFile]);
export type ArtFiles = typeof ArtFiles.Type;

const CssPixels = Schema.Int.check(Schema.isGreaterThan(0));

// A pin's picture at one scale: its size in CSS px, and where the pin's anchor lies in it.
export const PinPicture = Schema.Struct({
  files: ArtFiles,
  width: CssPixels,
  height: CssPixels,
  anchor: Schema.Tuple([Schema.Finite, Schema.Finite]),
});
export type PinPicture = typeof PinPicture.Type;

export const PinArt = Schema.Struct({
  id: PinSymbolId,
  viewBox: ViewBox,
  map: PinPicture,
  legend: PinPicture,
});
export type PinArt = typeof PinArt.Type;

export const PinSymbolsFile = Schema.Struct({
  source: SourceRef,
  spriteClass: Schema.String,
  symbols: Schema.Array(PinArt),
});
export type PinSymbolsFile = typeof PinSymbolsFile.Type;

// The interface elements of the game's menu movies.
export const UiElementName = Schema.String.check(Schema.isPattern(/^[a-z][A-Za-z0-9]*$/)).pipe(
  Schema.brand("UiElementName"),
);
export type UiElementName = typeof UiElementName.Type;

// The files of the interface elements. A symbol is drawn at its size, a frame as a nine-slice
// image with its slice in CSS px, a bitmap from CSS.
export const UiSymbolArt = Schema.Struct({
  name: UiElementName,
  files: ArtFiles,
  width: CssPixels,
  height: CssPixels,
});
export type UiSymbolArt = typeof UiSymbolArt.Type;

export const UiFrameArt = Schema.Struct({
  ...UiSymbolArt.fields,
  slice: CssPixels,
  // The centre slice is drawn too.
  fill: Schema.Boolean,
});
export type UiFrameArt = typeof UiFrameArt.Type;

export const UiBitmapArt = Schema.Struct({
  name: UiElementName,
  file: ArtFile,
  width: CssPixels,
  height: CssPixels,
});
export type UiBitmapArt = typeof UiBitmapArt.Type;

export const UiElementsFile = Schema.Struct({
  // One per movie read: worldmap, overlay, common, journal and, since 2026-12-14, deck_builder.
  sources: Schema.Array(SourceRef),
  frames: Schema.Array(UiFrameArt),
  symbols: Schema.Array(UiSymbolArt),
  bitmaps: Schema.Array(UiBitmapArt),
  // The selected pin's glow (`pinGlow`) at the map's scale, centred on the pin's anchor.
  glow: Schema.optionalKey(PinPicture),
});
export type UiElementsFile = typeof UiElementsFile.Type;

// A box on the world view's stage, the game's universe map container: x, y, width and height in
// stage px (docs/ui.md section 6.16). The page scales the stage to the window.
const StageBox = Schema.Tuple([Schema.Finite, Schema.Finite, Schema.Finite, Schema.Finite]);

// A picture of the world view: one file per ratio, drawn over `box`, whose size is whole CSS px.
export const WorldArt = Schema.Struct({
  files: ArtFiles,
  box: Schema.Tuple([Schema.Finite, Schema.Finite, CssPixels, CssPixels]),
});
export type WorldArt = typeof WorldArt.Type;

// One hub of the world view: the game's hub name (`flashAreaName`), the region it opens, its name,
// its icon at rest, and its label's text field. A hub of a world this build lacks is left out, as
// the game hides Toussaint without the expansion. The page draws the pointer's look with CSS.
export const WorldHub = Schema.Struct({
  hub: Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9_]*$/)),
  region: RegionId,
  nameStringId: Schema.optionalKey(StringId),
  rest: WorldArt,
  // The game's active frame, written by extractors before 2026-12-09; read and ignored.
  hover: Schema.optionalKey(WorldArt),
  label: Schema.Struct({
    box: StageBox,
    align: Schema.Literals(["left", "right"]),
    size: Schema.Finite.check(Schema.isGreaterThan(0)),
  }),
  // The region's pins and quests as its page counts them, so the start page's card needs no region
  // file; `quests` is absent for a region without quests. Absent in extracts before 2026-12-10.
  totals: Schema.optionalKey(
    Schema.Struct({ places: Schema.Natural, quests: Schema.optionalKey(Schema.Natural) }),
  ),
  // Where the game opens the hub's map, as the region page's camera; absent where it opens the map's middle.
  camera: Schema.optionalKey(
    Schema.Struct({
      x: Schema.Finite,
      y: Schema.Finite,
      res: Schema.Finite.check(Schema.isGreaterThan(0)),
    }),
  ),
});
export type WorldHub = typeof WorldHub.Type;

export const WorldViewFile = Schema.Struct({
  source: SourceRef,
  // The hubs' icons with their shadows: what the page keeps in the window.
  view: StageBox,
  backdrop: WorldArt,
  // The backdrop's darkened edges, drawn over it.
  edge: WorldArt,
  hubs: Schema.Array(WorldHub),
});
export type WorldViewFile = typeof WorldViewFile.Type;

// What a region's completion counts, as the legend's badges count it (docs/ui.md section 6.5):
// the five pin categories, the four quest types, the notable containers and the placed merchants.
export const CompletionGroup = Schema.Literals([
  "general",
  "exploration",
  "buffs",
  "other",
  "hidden",
  "main",
  "secondary",
  "contract",
  "treasure-hunt",
  "notable",
  "merchants",
]);
export type CompletionGroup = typeof CompletionGroup.Type;

// Each region's group totals, small enough for the start page's first load. A group with no
// members is left out, and so is a region with no group.
export const CompletionFile = Schema.Struct({
  regions: Schema.Array(
    Schema.Struct({
      region: RegionId,
      groups: Schema.Array(Schema.Struct({ group: CompletionGroup, total: Schema.Natural })),
    }),
  ),
});
export type CompletionFile = typeof CompletionFile.Type;

// The progress keys behind each total, as `atlas.progress` stores them, loaded only once
// something is marked. Each key once per group; files before 2026-12-12 repeat a key where the
// legend counts two pins of one container, and the tallies count it once (D5).
export const CompletionKeysFile = Schema.Struct({
  regions: Schema.Array(
    Schema.Struct({
      region: RegionId,
      groups: Schema.Array(
        Schema.Struct({ group: CompletionGroup, keys: Schema.Array(Schema.String) }),
      ),
      // [progress key, sourceTag, pin type] of each pin a save gives evidence for, so a save joins
      // against the pins without the region files. Absent in extracts before 2026-12-11.
      tags: Schema.optionalKey(
        Schema.Array(Schema.Tuple([Schema.String, Schema.String, Schema.String])),
      ),
    }),
  ),
});
export type CompletionKeysFile = typeof CompletionKeysFile.Type;

// The game's names of the pin types that occur in this build and of the five filter categories.
// A type or category whose key the English table lacks has no `nameStringId`.
// `sharedNameStringIds`: character names more than one of the game's characters carries ("Merchant").
export const LegendFile = Schema.Struct({
  pinTypes: Schema.Array(
    Schema.Struct({
      pinType: Schema.String,
      nameStringId: Schema.optionalKey(StringId),
      descriptionStringId: Schema.optionalKey(StringId),
    }),
  ),
  categories: Schema.Array(
    Schema.Struct({ id: Schema.String, nameStringId: Schema.optionalKey(StringId) }),
  ),
  sharedNameStringIds: Schema.optionalKey(Schema.Array(StringId)),
});
export type LegendFile = typeof LegendFile.Type;

export const AtlasEntry = Schema.Struct({
  schemaVersion: Schema.Literal(1),
  gameBuild: Schema.String,
  regions: Schema.Array(
    Schema.Struct({
      id: RegionId,
      manifest: Schema.String,
      nameStringIds: Schema.Array(StringId),
      // The depot paths of the region's world files, sorted, as a save's `worldInfo/world` names
      // one with `/` for `\`. Absent in extracts before 2026-12-11.
      worlds: Schema.optionalKey(Schema.Array(Schema.String)),
      // True when the region's herbs file carries IdTags, so a save tracks its herbs. Absent in
      // extracts before 2026-12-11 and for a region without herbs.
      herbTags: Schema.optionalKey(Schema.Literal(true)),
      // The region's 3D pack relative to atlas.json (docs/3d-integration.md); absent without one,
      // and then the region has no 3D view.
      scene: Schema.optionalKey(Schema.String),
    }),
  ),
  locales: Schema.Array(
    Schema.Struct({
      tag: LocaleTag,
      table: Schema.String,
      strings: Schema.String,
      // The texts only the item catalogue's items need, loaded with the catalogue (docs/data-sources.md,
      // Item catalogue). Absent in extracts before 2026-12-11.
      itemStrings: Schema.optionalKey(Schema.String),
      // The bestiary's description texts, loaded on first use. Absent before 2026-12-11.
      bestiaryStrings: Schema.optionalKey(Schema.String),
    }),
  ),
  coverage: Schema.String,
  // The legend file relative to atlas.json.
  legend: Schema.String,
  // The pin art index relative to atlas.json; absent when the game has no usable movie.
  pinSymbols: Schema.optionalKey(Schema.String),
  // The interface elements index relative to atlas.json; absent when the game has none of the menu movies.
  uiElements: Schema.optionalKey(Schema.String),
  // The loot tables and items relative to atlas.json; absent when the game defines no loot table.
  loot: Schema.optionalKey(Schema.String),
  // The world view relative to atlas.json; absent when the game has no universe map.
  worldView: Schema.optionalKey(Schema.String),
  // The Gwent cards, decks and players relative to atlas.json; absent when the game defines no card.
  gwent: Schema.optionalKey(Schema.String),
  // The search index relative to atlas.json, loaded when the search field is first used; absent
  // in extracts before 2026-12-10.
  search: Schema.optionalKey(Schema.String),
  // Each region's completion totals and, loaded once something is marked, the keys behind them,
  // both relative to atlas.json; absent in extracts before 2026-12-10.
  completion: Schema.optionalKey(Schema.String),
  completionKeys: Schema.optionalKey(Schema.String),
  // Every item the game defines with a name, relative to atlas.json, loaded only by the views that
  // list items without a place (docs/data-sources.md, Item catalogue). Absent in extracts before
  // 2026-12-11 and when the game defines no loot table.
  itemCatalog: Schema.optionalKey(Schema.String),
  // The bestiary relative to atlas.json. Absent before 2026-12-11.
  bestiary: Schema.optionalKey(Schema.String),
});
export type AtlasEntry = typeof AtlasEntry.Type;

// Save sync (Task 7): what the decoder reads from a save, and why a save is not read
// (docs/superpowers/plans/2026-12-10-save-sync.md, section 2).
export const PlaythroughId = Schema.String.pipe(Schema.brand("PlaythroughId"));
export type PlaythroughId = typeof PlaythroughId.Type;

export const JournalStatus = Schema.Literals(["inactive", "active", "success", "failed"]);
export type JournalStatus = typeof JournalStatus.Type;

// EEquipmentSlots without EES_InvalidSlot, in the game's order (docs/data-sources.md, Save files,
// Inventory).
export const EquipmentSlot = Schema.Literals([
  "silverSword",
  "steelSword",
  "armor",
  "boots",
  "pants",
  "gloves",
  "petard1",
  "petard2",
  "rangedWeapon",
  "quickslot1",
  "quickslot2",
  "unused",
  "hair",
  "potion1",
  "potion2",
  "mask",
  "bolt",
  "potionMutagen1",
  "potionMutagen2",
  "potionMutagen3",
  "potionMutagen4",
  "skillMutagen1",
  "skillMutagen2",
  "skillMutagen3",
  "skillMutagen4",
  "horseBlinders",
  "horseSaddle",
  "horseBag",
  "horseTrophy",
  "potion3",
  "potion4",
]);
export type EquipmentSlot = typeof EquipmentSlot.Type;

// One item the game keeps: a stack is one row with its quantity, two equal swords are two rows.
export const SaveItem = Schema.Struct({
  item: ItemId,
  quantity: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
});
export type SaveItem = typeof SaveItem.Type;

export const SaveInventory = Schema.Struct({
  items: Schema.Array(SaveItem),
  // Geralt's slots and the horse's, each with the name of the item it holds.
  equipped: Schema.Array(
    Schema.Struct({
      slot: EquipmentSlot,
      item: ItemId,
      // The copy's u16 that picks its rolled stats (docs/data-sources.md, Rolled values). Absent on
      // older snapshots.
      seed: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 65535 }))),
      // Absent on older snapshots. An empty list means this copy has no added abilities.
      abilities: Schema.optionalKey(
        Schema.Array(
          Schema.Tuple([
            Schema.String,
            Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 255 })),
          ]),
        ),
      ),
    }),
  ),
  // The shared stash: the horse manager's inventory less the horse's gear. Absent without one.
  stash: Schema.optionalKey(Schema.Array(SaveItem)),
});
export type SaveInventory = typeof SaveInventory.Type;

export const SavePart = Schema.Literals([
  "player",
  "mapPins",
  "journal",
  "trackedQuest",
  "containers",
  "gwent",
  "recipes",
  "inventory",
  "facts",
]);
export type SavePart = typeof SavePart.Type;

export const UnreadPart = Schema.Struct({
  part: SavePart,
  reason: Schema.Literals(["newerGame", "damaged"]),
});
export type UnreadPart = typeof UnreadPart.Type;

const requiredParts = [
  ["player", ["player"]],
  ["mapPins", ["known", "discovered", "disabled"]],
  ["journal", ["journal"]],
  ["containers", ["opened"]],
  ["gwent", ["gwent"]],
] as const;
const optionalParts = [
  ["trackedQuest", "trackedQuest"],
  ["recipes", "knownRecipes"],
  ["inventory", "inventory"],
  ["facts", "facts"],
] as const;

export const SaveSnapshot = Schema.Struct({
  saveVersion: Schema.Literals([64, 66, 68]),
  playthrough: PlaythroughId,
  // A depot path with "/" separators, as atlas.json's region worlds.
  world: Schema.String,
  unread: Schema.optionalKey(Schema.Array(UnreadPart)),
  player: Schema.optionalKey(
    Schema.Struct({
      x: WorldMetres,
      y: WorldMetres,
      z: WorldMetres,
      yaw: Schema.Finite,
      level: Schema.optionalKey(Schema.Int),
    }),
  ),
  known: Schema.optionalKey(Schema.Array(Schema.String)),
  discovered: Schema.optionalKey(Schema.Array(Schema.String)),
  disabled: Schema.optionalKey(Schema.Array(Schema.String)),
  // Every journal entry: its GUID, its parent's GUID (absent for a group) and its status.
  journal: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        guid: Schema.String,
        parent: Schema.optionalKey(Schema.String),
        status: JournalStatus,
      }),
    ),
  ),
  // The static IdTags of the opened containers. Dynamic ones (19 in the newest save) are dropped.
  opened: Schema.optionalKey(Schema.Array(Schema.String)),
  // [cardIndex, copies], collection and leader cards together.
  gwent: Schema.optionalKey(Schema.Array(Schema.Tuple([Schema.Int, Schema.Int]))),
  trackedQuest: Schema.optionalKey(Schema.String),
  // Formula and diagram item IDs. Absent on older snapshots and when no recipes were learned.
  knownRecipes: Schema.optionalKey(Schema.Array(ItemId)),
  // Absent when the save has no player store with an inventory component.
  inventory: Schema.optionalKey(SaveInventory),
  // The facts that hold an entry; absent for version 64, a save without a readable facts table and
  // snapshots before 2026-12-14 (docs/data-sources.md, Save files, Facts).
  facts: Schema.optionalKey(Schema.Array(Schema.String)),
}).check(
  Schema.makeFilter((snapshot) => {
    const unread = new Set(snapshot.unread?.map(({ part }) => part));
    if (unread.size !== (snapshot.unread?.length ?? 0)) return "duplicate unread part";
    if (snapshot.saveVersion === 64 && unread.has("facts")) return "version 64 skips facts";
    for (const [part, fields] of requiredParts) {
      for (const field of fields) {
        if ((snapshot[field] === undefined) !== unread.has(part)) {
          return `${field} must be absent exactly when ${part} is unread`;
        }
      }
    }
    for (const [part, field] of optionalParts) {
      if (unread.has(part) && snapshot[field] !== undefined) return `unread ${part} is present`;
    }
    return true;
  }),
  Schema.makeFilter(
    ({ facts, saveVersion }) =>
      facts === undefined || saveVersion !== 64 || "version 64 has no decoded facts",
  ),
);
export type SaveSnapshot = typeof SaveSnapshot.Type;

export class UnsupportedSaveVersion extends Schema.TaggedError<
  UnsupportedSaveVersion,
  { readonly brand: unique symbol }
>()("UnsupportedSaveVersion", { saveVersion: Schema.Int, gameVersion: Schema.Int }) {}

export class CorruptSave extends Schema.TaggedError<
  CorruptSave,
  { readonly brand: unique symbol }
>()("CorruptSave", {
  offset: Schema.Int,
  reason: Schema.String,
  // True when the bytes stop early: a file still being written. Only these are retried.
  truncated: Schema.Boolean,
}) {}

// A save the decoder cannot read whose versions are past the newest it knows: a format change, not
// damage. `reason` and `offset` say where the read stopped; absent when the save version is new.
export class SaveFromNewerGame extends Schema.TaggedError<
  SaveFromNewerGame,
  { readonly brand: unique symbol }
>()("SaveFromNewerGame", {
  saveVersion: Schema.Int,
  gameVersion: Schema.Int,
  reason: Schema.optionalKey(Schema.String),
  offset: Schema.optionalKey(Schema.Int),
}) {}

export type SaveDecodeError = UnsupportedSaveVersion | SaveFromNewerGame | CorruptSave;

export type SaveDecodeResult =
  | { readonly _tag: "Decoded"; readonly snapshot: SaveSnapshot }
  | { readonly _tag: "UnsupportedVersion"; readonly error: UnsupportedSaveVersion }
  | { readonly _tag: "NewerGame"; readonly error: SaveFromNewerGame }
  | { readonly _tag: "Corrupt"; readonly error: CorruptSave };

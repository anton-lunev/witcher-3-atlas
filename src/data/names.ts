import i18next from "i18next";
import { formatList, formatNumber } from "../i18n/numbers.ts";
import type { CategoryId } from "../map/categories.ts";
import type {
  AtlasEntry,
  Feature,
  LegendFile,
  Quest,
  QuestIndex,
  QuestLocation,
  StringId,
  StringsFile,
} from "./schema.ts";

export function textOf(
  strings: StringsFile | undefined,
  id: StringId | undefined,
): string | undefined {
  return strings === undefined || id === undefined ? undefined : strings.strings[id];
}

export function regionName(
  region: AtlasEntry["regions"][number],
  strings: StringsFile | undefined,
): string {
  const names = region.nameStringIds.flatMap((id) => {
    const text = textOf(strings, id);
    return text === undefined ? [] : [text];
  });
  return names.length === 0 ? region.id : names.join(" · ");
}

// The game has no text that names a hollow tree (docs/data-sources.md, Collectibles) or a teleport.
const CATALOGUE_PIN_NAMES = new Map<string, () => string>([
  ["HollowTree", () => i18next.t("pin.hollowTree")],
  ["Teleport", () => i18next.t("pin.teleport")],
  ["Beehive", () => i18next.t("catalog.kind.beehive")],
  ["Corpse", () => i18next.t("catalog.kind.corpse")],
]);

// A lookup of a file's rows by pin type: one Map per file, built on its first use, so a call per
// feature is not a scan of the file. The first row of a pin type wins, as a find would.
export function pinTypeLookup<Row extends { readonly pinType: string }>(): (
  rows: ReadonlyArray<Row> | undefined,
  pinType: string,
) => Row | undefined {
  const maps = new WeakMap<ReadonlyArray<Row>, ReadonlyMap<string, Row>>();
  return (rows, pinType) => {
    if (rows === undefined) return undefined;
    let byType = maps.get(rows);
    if (byType === undefined) {
      const built = new Map<string, Row>();
      for (const row of rows) if (!built.has(row.pinType)) built.set(row.pinType, row);
      byType = built;
      maps.set(rows, byType);
    }
    return byType.get(pinType);
  };
}

const legendRow = pinTypeLookup<LegendFile["pinTypes"][number]>();

export function pinTypeName(
  pinType: string,
  strings: StringsFile | undefined,
  legend: LegendFile | undefined,
): string | undefined {
  return (
    textOf(strings, legendRow(legend?.pinTypes, pinType)?.nameStringId) ??
    CATALOGUE_PIN_NAMES.get(pinType)?.()
  );
}

// The pin's own text, else its type's; the game takes the pin's own only for signposts and harbours.
// An own text that only names a place and the kind, as Lindenvale's board's "Midcopse notice board.",
// is a label that can contradict the title, not a description (docs/ui.md §6.8).
export function featureDescription(
  feature: Feature,
  strings: StringsFile | undefined,
  legend: LegendFile | undefined,
  includeType = true,
): string | undefined {
  const row = legendRow(legend?.pinTypes, feature.pinType);
  const own = textOf(strings, feature.descriptionStringId);
  const kind = textOf(strings, row?.nameStringId);
  const sentence = own?.trim().replace(/[.!?]$/u, "");
  const label =
    sentence !== undefined &&
    kind !== undefined &&
    !/[.!?\n]/u.test(sentence) &&
    sentence.toLocaleLowerCase().endsWith(` ${plainGameText(kind).toLocaleLowerCase()}`);
  return (
    (label ? undefined : own) ??
    (includeType ? textOf(strings, row?.descriptionStringId) : undefined)
  );
}

// The game's text markup: <br> breaks a line; colour, font and icon tags have no plain-text form.
export function plainGameText(text: string): string {
  return text.replaceAll(/<br\s*\/?>/giu, "\n").replaceAll(/<[^>]*>/gu, "");
}

// The game's English table ends four diagram names with this (docs/ui.md §6.8).
const UNTRANSLATED_SUFFIX = /\s+-\s+untranslated$/iu;

// What an item is called: its name, else the game's word for its kind, else a plain "Item". Never its ID.
export function itemName(
  strings: StringsFile | undefined,
  item:
    | { readonly nameStringId?: StringId | undefined; readonly kindStringId?: StringId | undefined }
    | undefined,
): string {
  const text = textOf(strings, item?.nameStringId) ?? textOf(strings, item?.kindStringId);
  if (text === undefined) return i18next.t("catalog.itemFallback");
  return plainGameText(text).replace(UNTRANSLATED_SUFFIX, "").trim();
}

// An item name that a search index or the stock filter reads: only a name, so an item with none has no text.
export function namedItemText(
  strings: StringsFile | undefined,
  id: StringId | undefined,
): string | undefined {
  const text = textOf(strings, id);
  return text === undefined ? undefined : itemName(strings, { nameStringId: id }) || undefined;
}

function pointFeature(location: QuestLocation): Feature["id"] | undefined {
  if (location._tag === "ConditionalTarget") return pointFeature(location.target);
  return location._tag === "Point" ? location.featureId : undefined;
}

export function questsStartedAt(
  quests: ReadonlyArray<Quest>,
  feature: Feature["id"],
): ReadonlyArray<Quest> {
  return quests.filter((quest) =>
    quest.starts.some(({ location }) => pointFeature(location) === feature),
  );
}

// The game's treasure-hunt pin: a treasure hunt's search area round it names the hunt that leads
// to it (docs/ui.md §6.8).
const TREASURE_PIN = "TreasureHuntMappin";

function leadsTo(location: QuestLocation, feature: Feature, quest: Quest): boolean {
  switch (location._tag) {
    case "ConditionalTarget":
      return leadsTo(location.target, feature, quest);
    case "Point":
      return location.featureId === feature.id;
    case "SearchArea":
      return (
        quest.type === "treasure-hunt" &&
        feature.pinType === TREASURE_PIN &&
        Math.hypot(
          location.centre.x - feature.position.x,
          location.centre.y - feature.position.y,
        ) <= location.radius
      );
    default:
      return false;
  }
}

// The quests whose objectives lead to a pin: they point at it, or a treasure hunt's area holds it.
export function questsLeadingTo(
  quests: ReadonlyArray<Quest>,
  feature: Feature,
): ReadonlyArray<Quest> {
  return quests.filter((quest) =>
    quest.objectives.some((objective) =>
      objective.locations.some((location) => leadsTo(location, feature, quest)),
    ),
  );
}

const PIN_TYPE_FALLBACKS = new Map<string, () => string>([
  ["RoadSign", () => i18next.t("pin.roadSign")],
  ["NoticeBoard", () => i18next.t("pin.noticeBoard")],
  ["Harbor", () => i18next.t("pin.harbor")],
  ["PlayerStash", () => i18next.t("pin.playerStash")],
  ["PlayerStashDiscoverable", () => i18next.t("pin.playerStashDiscoverable")],
  ["TreasureHuntMappin", () => i18next.t("pin.treasureHuntMappin")],
  ["Entrance", () => i18next.t("pin.entrance")],
  ["BossAndTreasure", () => i18next.t("pin.bossAndTreasure")],
  ["Contraband", () => i18next.t("pin.contraband")],
  ["BanditCampfire", () => i18next.t("pin.banditCampfire")],
  ["MonsterNest", () => i18next.t("pin.monsterNest")],
  ["RescuingTown", () => i18next.t("pin.rescuingTown")],
  ["DungeonCrawl", () => i18next.t("pin.dungeonCrawl")],
  ["BanditCamp", () => i18next.t("pin.banditCamp")],
  ["SpoilsOfWar", () => i18next.t("pin.spoilsOfWar")],
  ["InfestedVineyard", () => i18next.t("pin.infestedVineyard")],
  ["Plegmund", () => i18next.t("pin.plegmund")],
  ["WineContract", () => i18next.t("pin.wineContract")],
  ["Hideout", () => i18next.t("pin.hideout")],
  ["KnightErrant", () => i18next.t("pin.knightErrant")],
  ["SignalingStake", () => i18next.t("pin.signalingStake")],
  ["Whetstone", () => i18next.t("pin.whetstone")],
  ["ArmorRepairTable", () => i18next.t("pin.armorRepairTable")],
  ["PlaceOfPower", () => i18next.t("pin.placeOfPower")],
  ["AlchemyTable", () => i18next.t("pin.alchemyTable")],
  ["Bookshelf", () => i18next.t("pin.bookshelf")],
  ["MutagenDismantle", () => i18next.t("pin.mutagenDismantle")],
  ["MagicLamp", () => i18next.t("pin.magicLamp")],
  ["Bed", () => i18next.t("pin.bed")],
  ["WitcherHouse", () => i18next.t("pin.witcherHouse")],
  ["GwentPlayer", () => i18next.t("pin.gwentPlayer")],
  ["Rift", () => i18next.t("pin.rift")],
  ["Container", () => i18next.t("pin.container")],
  ["Herb", () => i18next.t("pin.herb")],
]);

export function pinTypeLabel(
  pinType: string,
  strings: StringsFile | undefined,
  legend: LegendFile | undefined,
): string {
  return (
    pinTypeName(pinType, strings, legend) ??
    PIN_TYPE_FALLBACKS.get(pinType)?.() ??
    i18next.t("pin.unknownType")
  );
}

// `other` and `hidden` have no game name, so this is undefined for them.
export function categoryName(
  category: CategoryId,
  strings: StringsFile | undefined,
  legend: LegendFile | undefined,
): string | undefined {
  return textOf(strings, legend?.categories.find((row) => row.id === category)?.nameStringId);
}

export function featureLabel(
  feature: Feature,
  strings: StringsFile | undefined,
  legend: LegendFile | undefined,
): string {
  if (feature.kind === "catalog") return feature.sourceTag;
  const name =
    textOf(strings, feature.nameStringId) ?? pinTypeName(feature.pinType, strings, legend);
  if (name !== undefined) return name;
  // Until both have loaded, the tag stands in rather than a type name that would then change.
  return strings === undefined || legend === undefined
    ? feature.sourceTag
    : pinTypeLabel(feature.pinType, strings, legend);
}

// journalQuestMenu.ws joins the label and the number with a space.
export function questLevelText(
  quest: Quest,
  index: QuestIndex,
  strings: StringsFile | undefined,
  language: string | undefined,
): string | undefined {
  const label = textOf(strings, index.levelLabelStringId);
  return label === undefined || quest.level === undefined
    ? undefined
    : `${label} ${formatNumber(quest.level, language)}`;
}

// The titles of the quests the graph shows before this one, as one list in the reader's language.
export function questAfterText(
  quest: Quest,
  strings: StringsFile | undefined,
  language: string | undefined,
): string | undefined {
  const titles = (quest.after ?? []).flatMap(({ titleStringId }) => {
    const text = textOf(strings, titleStringId);
    return text === undefined ? [] : [plainGameText(text)];
  });
  if (titles.length === 0) return undefined;
  return formatList(titles, language);
}

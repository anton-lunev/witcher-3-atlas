import i18next from "i18next";
import { formatNumber } from "../i18n/numbers.ts";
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

// The game has no text that names a hollow tree (docs/data-sources.md, Collectibles).
const CATALOGUE_PIN_NAMES = new Map<string, () => string>([
  ["HollowTree", () => i18next.t("pin.hollowTree")],
  ["Beehive", () => i18next.t("catalog.kind.beehive")],
]);

export function pinTypeName(
  pinType: string,
  strings: StringsFile | undefined,
  legend: LegendFile | undefined,
): string | undefined {
  return (
    textOf(strings, legend?.pinTypes.find((row) => row.pinType === pinType)?.nameStringId) ??
    CATALOGUE_PIN_NAMES.get(pinType)?.()
  );
}

// The pin's own text, else its type's; the game takes the pin's own only for signposts and harbours.
export function featureDescription(
  feature: Feature,
  strings: StringsFile | undefined,
  legend: LegendFile | undefined,
): string | undefined {
  return (
    textOf(strings, feature.descriptionStringId) ??
    textOf(
      strings,
      legend?.pinTypes.find((row) => row.pinType === feature.pinType)?.descriptionStringId,
    )
  );
}

// The game's text markup: <br> breaks a line; colour, font and icon tags have no plain-text form.
export function plainGameText(text: string): string {
  return text.replaceAll(/<br\s*\/?>/giu, "\n").replaceAll(/<[^>]*>/gu, "");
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

// The legend's name for a pin type: the game's, else the type's own name spelled out ("Teleport").
export function pinTypeLabel(
  pinType: string,
  strings: StringsFile | undefined,
  legend: LegendFile | undefined,
): string {
  return pinTypeName(pinType, strings, legend) ?? pinType.replace(/([a-z0-9])([A-Z])/g, "$1 $2");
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

const listFormats = new Map<string, Intl.ListFormat>();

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
  const key = language ?? "";
  let format = listFormats.get(key);
  if (format === undefined) {
    format = new Intl.ListFormat(key === "" ? undefined : key, { type: "conjunction" });
    listFormats.set(key, format);
  }
  return format.format(titles);
}

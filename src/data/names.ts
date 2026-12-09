import type { CategoryId } from "../map/categories.ts";
import type { AtlasEntry, Feature, LegendFile, StringId, StringsFile } from "./schema.ts";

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

export function pinTypeName(
  pinType: string,
  strings: StringsFile | undefined,
  legend: LegendFile | undefined,
): string | undefined {
  return textOf(strings, legend?.pinTypes.find((row) => row.pinType === pinType)?.nameStringId);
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
  return (
    textOf(strings, feature.nameStringId) ??
    pinTypeName(feature.pinType, strings, legend) ??
    feature.sourceTag
  );
}

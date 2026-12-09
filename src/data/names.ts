import type { CategoryId } from "../map/categories.ts";
import type { AtlasEntry, Feature, LegendFile, StringId, StringsFile } from "./schema.ts";

/** The text with ID `id`; `undefined` when the strings are not loaded, there is no ID, or the table lacks it. */
export function textOf(
  strings: StringsFile | undefined,
  id: StringId | undefined,
): string | undefined {
  return strings === undefined || id === undefined ? undefined : strings.strings[id];
}

/** The region's names joined with " · "; its ID when none resolves or the strings are not loaded. */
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

/** The game's name of the pin type; `undefined` when the legend or the strings are not loaded or hold none. */
export function pinTypeName(
  pinType: string,
  strings: StringsFile | undefined,
  legend: LegendFile | undefined,
): string | undefined {
  return textOf(strings, legend?.pinTypes.find((row) => row.pinType === pinType)?.nameStringId);
}

/**
 * The game's name of the category; `undefined` for `other` and `hidden`, which
 * the game does not name, and when the legend or the strings are not loaded.
 */
export function categoryName(
  category: CategoryId,
  strings: StringsFile | undefined,
  legend: LegendFile | undefined,
): string | undefined {
  return textOf(strings, legend?.categories.find((row) => row.id === category)?.nameStringId);
}

/** The feature's own name, else the name of its pin type, else its source tag. */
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

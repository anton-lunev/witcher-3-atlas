import type { AtlasEntry, StringId, StringsFile } from "./schema.ts";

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

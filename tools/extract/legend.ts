import { Order, Schema } from "effect";
import { LegendFile, type StringId } from "../../src/data/schema.ts";
import {
  CATEGORIES,
  isKnownPinType,
  pinTypeDescriptionKey,
  pinTypeLabelKey,
} from "../../src/map/categories.ts";
import { writeHashed } from "../hash.ts";
import { stableJson } from "./json.ts";
import type { ExtractContext } from "./run.ts";

const encodeLegend = Schema.encodeSync(LegendFile);

/**
 * The legend of `pinTypes`: each distinct type once, sorted by code unit, with
 * the IDs `idOfKey` gives its name and description keys, then the categories in
 * menu order, each with the ID `idOfKey` gives its name key, if any (the extractor passes `ExtractContext.useKey`). `unknown` is the
 * distinct types the atlas does not know, sorted.
 */
export function legendFor(
  pinTypes: ReadonlyArray<string>,
  idOfKey: (key: string) => StringId | undefined,
  sharedNameStringIds: ReadonlyArray<StringId> = [],
): { readonly legend: LegendFile; readonly unknown: ReadonlyArray<string> } {
  const idOf = (key: string | undefined) => (key === undefined ? undefined : idOfKey(key));
  const named = (key: string | undefined) => {
    const id = idOf(key);
    return id === undefined ? {} : { nameStringId: id };
  };
  const described = (key: string | undefined) => {
    const id = idOf(key);
    return id === undefined ? {} : { descriptionStringId: id };
  };
  const types = [...new Set(pinTypes)].toSorted(Order.String);
  return {
    legend: {
      pinTypes: types.map((pinType) => ({
        pinType,
        ...named(pinTypeLabelKey(pinType)),
        ...described(pinTypeDescriptionKey(pinType)),
      })),
      categories: CATEGORIES.map(({ id, labelKey }) => ({ id, ...named(labelKey) })),
      ...(sharedNameStringIds.length === 0
        ? {}
        : { sharedNameStringIds: [...new Set(sharedNameStringIds)].toSorted(Order.String) }),
    },
    unknown: types.filter((pinType) => !isKnownPinType(pinType)),
  };
}

/**
 * Writes the legend of `pinTypes` as `legend.<hash>.json` into the data
 * folder and returns the file name. Each type the atlas does not know is
 * reported as unresolved; the app draws it under `other`.
 */
export function buildLegend(
  context: Pick<ExtractContext, "dataDir" | "coverage" | "useKey">,
  pinTypes: ReadonlyArray<string>,
  sharedNameStringIds: ReadonlyArray<StringId> = [],
): string {
  const { legend, unknown } = legendFor(pinTypes, context.useKey, sharedNameStringIds);
  for (const pinType of unknown) {
    context.coverage.unresolved({
      kind: "pin-type",
      reference: pinType,
      reason: "not a known pin type; drawn under other",
    });
  }
  return writeHashed(context.dataDir, "legend", "json", stableJson(encodeLegend(legend)));
}

const STORY_TEMPLATE = /(?:^|\/)quests\//;

/**
 * The `displayName` strings of `templates` whose English text more than one character carries
 * ("Merchant"): a trade, which no guide has a page for. The game copies a story character into a
 * template per quest (Hugo has three), so templates under a `quests` folder do not count; every
 * other template is one character.
 */
export function sharedDisplayNames(
  templates: Iterable<{ readonly path: string; readonly displayName: number | undefined }>,
  textOf: (id: number) => string | undefined,
): ReadonlySet<number> {
  const characters = new Map<string, Set<string>>();
  const ids = new Map<string, Set<number>>();
  for (const { path, displayName } of templates) {
    const text = displayName === undefined ? undefined : textOf(displayName)?.trim();
    if (displayName === undefined || text === undefined || text === "") continue;
    ids.set(text, (ids.get(text) ?? new Set()).add(displayName));
    const paths = characters.get(text) ?? new Set();
    characters.set(text, STORY_TEMPLATE.test(path) ? paths : paths.add(path));
  }
  return new Set(
    [...ids].flatMap(([text, each]) => ((characters.get(text)?.size ?? 0) > 1 ? [...each] : [])),
  );
}

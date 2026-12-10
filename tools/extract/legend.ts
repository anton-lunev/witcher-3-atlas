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
): string {
  const { legend, unknown } = legendFor(pinTypes, context.useKey);
  for (const pinType of unknown) {
    context.coverage.unresolved({
      kind: "pin-type",
      reference: pinType,
      reason: "not a known pin type; drawn under other",
    });
  }
  return writeHashed(context.dataDir, "legend", "json", stableJson(encodeLegend(legend)));
}

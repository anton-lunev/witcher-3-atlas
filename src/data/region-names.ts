import { Atom, type AsyncResult } from "effect/reactivity";
import { questEntries } from "../quests/model.ts";
import type { SearchEntry } from "../search/index.ts";
import { DEFAULT_LOCALE, featuresAtom, questsAtom, stringsAtom, successOf } from "./atlas-data.ts";
import { textOf } from "./names.ts";
import type { FeatureId, FeaturesFile, RegionId, StringsFile } from "./schema.ts";

/** Only pins with a name of their own get a label (docs/ui.md section 7.2). */
function labelsOf(
  stringsResult: AsyncResult.AsyncResult<StringsFile, unknown>,
  featuresResult: AsyncResult.AsyncResult<FeaturesFile, unknown>,
): ReadonlyMap<FeatureId, string> {
  if (stringsResult._tag !== "Success" || featuresResult._tag !== "Success") return new Map();
  const strings = stringsResult.value;
  return new Map(
    featuresResult.value.features.flatMap((feature) => {
      const text = textOf(strings, feature.nameStringId);
      return text === undefined ? [] : [[feature.id, text] as const];
    }),
  );
}

// This synchronous projection keeps labels and search entries stable across camera writes.
// Region also reads each source through useDataAtom, which retries failed loads on mount.
export const regionNamesAtom = Atom.family((region: RegionId) =>
  Atom.make((get) => {
    const stringsResult = get(stringsAtom(DEFAULT_LOCALE));
    const labels = labelsOf(stringsResult, get(featuresAtom(region)));
    const entries = Array.from(labels, ([featureId, text]): SearchEntry => ({
      id: featureId,
      text,
      kind: "feature",
    }));
    const quests = successOf(get(questsAtom(region)));
    return {
      labels,
      searchEntries:
        quests === undefined
          ? entries
          : entries.concat(questEntries(quests, successOf(stringsResult))),
    };
  }),
);

import { Atom, type AsyncResult } from "effect/reactivity";
import i18next from "i18next";
import { questEntries } from "../quests/model.ts";
import type { SearchEntry } from "../search/index.ts";
import {
  DEFAULT_LOCALE,
  featuresAtom,
  legendAtom,
  questsAtom,
  stringsAtom,
  successOf,
} from "./atlas-data.ts";
import { pinTypeLabel, textOf } from "./names.ts";
import type { FeatureId, FeaturesFile, RegionId, StringsFile } from "./schema.ts";

// Only a pin with a name of its own is labelled (docs/ui.md section 7.2).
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
    const featuresResult = get(featuresAtom(region));
    const labels = labelsOf(stringsResult, featuresResult);
    const strings = successOf(stringsResult);
    const legend = successOf(get(legendAtom));
    const entries =
      successOf(featuresResult)?.features.flatMap((feature): ReadonlyArray<SearchEntry> => {
        const text =
          labels.get(feature.id) ??
          (strings === undefined || legend === undefined
            ? undefined
            : pinTypeLabel(feature.pinType, strings, legend));
        if (text === undefined) return [];
        return [
          {
            id: feature.id,
            text,
            kind: "feature",
            ...(feature.pinType === "Beehive"
              ? { aliases: i18next.t("catalog.kind.beehive") }
              : {}),
          },
        ];
      }) ?? [];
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

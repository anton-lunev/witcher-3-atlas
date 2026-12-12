import { Atom } from "effect/reactivity";
import {
  activeLocaleAtom,
  featuresAtom,
  legendAtom,
  stringsAtom,
  successOf,
} from "./atlas-data.ts";
import { pinTypeName, textOf } from "./names.ts";
import type { FeatureId, FeaturesFile, LegendFile, RegionId, StringsFile } from "./schema.ts";

// Only a pin with a name of its own is labelled (docs/ui.md section 7.2): a grindstone the game
// names "Grindstone" carries its kind, not a place's name.
function labelsOf(
  strings: StringsFile | undefined,
  features: FeaturesFile | undefined,
  legend: LegendFile | undefined,
): ReadonlyMap<FeatureId, string> {
  if (strings === undefined || features === undefined) return new Map();
  return new Map(
    features.features.flatMap((feature) => {
      const text = textOf(strings, feature.nameStringId);
      return text === undefined || text === pinTypeName(feature.pinType, strings, legend)
        ? []
        : [[feature.id, text] as const];
    }),
  );
}

// This synchronous projection keeps the labels stable across camera writes.
// Region also reads each source through useDataAtom, which retries failed loads on mount.
export const regionNamesAtom = Atom.family((region: RegionId) =>
  Atom.make((get) => ({
    labels: labelsOf(
      successOf(get(stringsAtom(get(activeLocaleAtom)))),
      successOf(get(featuresAtom(region))),
      successOf(get(legendAtom)),
    ),
  })),
);

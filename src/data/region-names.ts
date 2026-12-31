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

const EMPTY_LABELS: ReadonlyMap<FeatureId, string> = new Map();

// Only a pin with a name of its own is labelled (docs/ui.md section 7.2): a grindstone the game
// names "Grindstone" carries its kind, not a place's name.
function labelsOf(
  strings: StringsFile | undefined,
  features: FeaturesFile | undefined,
  legend: LegendFile | undefined,
): ReadonlyMap<FeatureId, string> {
  if (strings === undefined || features === undefined) return EMPTY_LABELS;
  const labels = new Map<FeatureId, string>();
  const typeNames = new Map<string, string | undefined>();
  for (const feature of features.features) {
    const text = textOf(strings, feature.nameStringId);
    if (text === undefined) continue;
    let typeName = typeNames.get(feature.pinType);
    if (typeName === undefined && !typeNames.has(feature.pinType)) {
      typeName = pinTypeName(feature.pinType, strings, legend);
      typeNames.set(feature.pinType, typeName);
    }
    if (text !== typeName) labels.set(feature.id, text);
  }
  return labels;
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

import { memoize } from "effect/Function";
import { pinTypeShown } from "../map/filters.ts";
import type { Filters } from "../state/preferences.ts";
import type {
  Feature,
  FeatureId,
  GwentFile,
  GwentPlayer,
  MerchantId,
  MerchantsFile,
} from "../data/schema.ts";

// One pin per character: a Gwent player who trades at the same point shows on the merchant's pin
// while that merchant's layer is on, and on its own Gwent pin otherwise.

export function playerOfFeature(
  gwent: GwentFile | undefined,
  feature: FeatureId,
): GwentPlayer | undefined {
  return gwent?.players.find((player) => player.features.includes(feature));
}

export function playerOfMerchant(
  gwent: GwentFile | undefined,
  merchant: MerchantId,
): GwentPlayer | undefined {
  return gwent?.players.find((player) =>
    player.merchants?.some((pair) => pair.merchant === merchant),
  );
}

export function merchantsAt(player: GwentPlayer, feature: FeatureId): ReadonlyArray<MerchantId> {
  return (player.merchants ?? []).flatMap((pair) =>
    pair.feature === feature ? [pair.merchant] : [],
  );
}

// The pin a selection lights on the map: a Gwent player whose pin its merchant's stands in for
// lights the merchant's, so its pin never vanishes, on another floor or anywhere.
export function mapSelection(
  selected: FeatureId | undefined,
  pins: ReadonlyArray<Feature>,
  gwent: GwentFile | undefined,
  filters: Filters,
  features?: ReadonlyArray<Feature>,
): FeatureId | undefined {
  if (selected === undefined || pins.some((pin) => pin.id === selected)) return selected;
  const paired = features?.find((feature) => feature.id === selected)?.pairedMerchants;
  if (paired !== undefined) {
    return shownMerchantForIds(paired, pins, filters)?.id ?? selected;
  }
  return shownMerchantAt(selected, gwent, pins, filters)?.id ?? selected;
}

export function merchantsOf(player: GwentPlayer): ReadonlyArray<MerchantId> {
  return [...new Set((player.merchants ?? []).map((pair) => pair.merchant))];
}

function shownMerchantForIds<Pin extends { readonly id: string; readonly pinType: string }>(
  ids: ReadonlyArray<string>,
  pins: ReadonlyArray<Pin>,
  filters: Filters,
): Pin | undefined {
  if (ids.length === 0) return undefined;
  return pins.find(({ id, pinType }) => ids.includes(id) && pinTypeShown(pinType, filters));
}

function shownMerchantAt<Pin extends { readonly id: string; readonly pinType: string }>(
  feature: FeatureId,
  gwent: GwentFile | undefined,
  pins: ReadonlyArray<Pin>,
  filters: Filters,
): Pin | undefined {
  const player = playerOfFeature(gwent, feature);
  if (player === undefined) return undefined;
  return shownMerchantForIds(merchantsAt(player, feature), pins, filters);
}

function filterPaired(
  features: ReadonlyArray<Feature>,
  gwent: GwentFile | undefined,
  merchants: MerchantsFile,
  filters: Filters,
): ReadonlyArray<Feature> {
  const kept = features.filter((feature) => {
    if (feature.pinType !== "GwentPlayer") return true;
    const shown =
      feature.pairedMerchants !== undefined
        ? shownMerchantForIds(feature.pairedMerchants, merchants.merchants, filters)
        : shownMerchantAt(feature.id, gwent, merchants.merchants, filters);
    return shown === undefined;
  });
  return kept.length === features.length ? features : kept;
}

// Memoized per input so the map keeps one array, and its pins, until an input changes.
const keptPinsWithoutGwent = memoize((features: ReadonlyArray<Feature>) =>
  memoize((merchants: MerchantsFile) =>
    memoize((filters: Filters) => filterPaired(features, undefined, merchants, filters)),
  ),
);

const keptPins = memoize((features: ReadonlyArray<Feature>) =>
  memoize((gwent: GwentFile) =>
    memoize((merchants: MerchantsFile) =>
      memoize((filters: Filters) => filterPaired(features, gwent, merchants, filters)),
    ),
  ),
);

export function withoutPairedPlayers(
  features: ReadonlyArray<Feature>,
  gwent: GwentFile | undefined,
  merchants: MerchantsFile | undefined,
  filters: Filters,
): ReadonlyArray<Feature> {
  if (merchants === undefined) return features;
  return gwent === undefined
    ? keptPinsWithoutGwent(features)(merchants)(filters)
    : keptPins(features)(gwent)(merchants)(filters);
}

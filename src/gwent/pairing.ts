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

// Where a choice of a Gwent pin goes while that pin is hidden: the merchant it trades as.
export function pairedMerchantOf(
  gwent: GwentFile | undefined,
  feature: FeatureId,
): MerchantId | undefined {
  const player = playerOfFeature(gwent, feature);
  return player === undefined ? undefined : merchantsAt(player, feature)[0];
}

// The pin a selection lights on the map: a Gwent player whose pin its merchant's stands in for
// lights the merchant's, so its pin never vanishes, on another floor or anywhere.
export function mapSelection(
  selected: FeatureId | undefined,
  pins: ReadonlyArray<Feature>,
  gwent: GwentFile | undefined,
): FeatureId | undefined {
  if (selected === undefined || pins.some((pin) => pin.id === selected)) return selected;
  const merchant: string | undefined = pairedMerchantOf(gwent, selected);
  return pins.find((pin) => pin.id === merchant)?.id ?? selected;
}

export function merchantsOf(player: GwentPlayer): ReadonlyArray<MerchantId> {
  return [...new Set((player.merchants ?? []).map((pair) => pair.merchant))];
}

function gwentPinHidden(
  feature: Feature,
  gwent: GwentFile,
  merchants: MerchantsFile,
  filters: Filters,
): boolean {
  const player = playerOfFeature(gwent, feature.id);
  return (
    player !== undefined &&
    merchantsAt(player, feature.id).some((id) => {
      const merchant = merchants.merchants.find((each) => each.id === id);
      return merchant !== undefined && pinTypeShown(merchant.pinType, filters);
    })
  );
}

// Memoized per input so the map keeps one array, and its pins, until an input changes.
const keptPins = memoize((features: ReadonlyArray<Feature>) =>
  memoize((gwent: GwentFile) =>
    memoize((merchants: MerchantsFile) =>
      memoize((filters: Filters) => {
        const kept = features.filter(
          (feature) =>
            feature.pinType !== "GwentPlayer" ||
            !gwentPinHidden(feature, gwent, merchants, filters),
        );
        return kept.length === features.length ? features : kept;
      }),
    ),
  ),
);

export function withoutPairedPlayers(
  features: ReadonlyArray<Feature>,
  gwent: GwentFile | undefined,
  merchants: MerchantsFile | undefined,
  filters: Filters,
): ReadonlyArray<Feature> {
  return gwent === undefined || merchants === undefined
    ? features
    : keptPins(features)(gwent)(merchants)(filters);
}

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
): FeatureId | undefined {
  if (selected === undefined || pins.some((pin) => pin.id === selected)) return selected;
  const player = playerOfFeature(gwent, selected);
  const merchants: ReadonlyArray<string> =
    player === undefined ? [] : merchantsAt(player, selected);
  return pins.find((pin) => merchants.includes(pin.id))?.id ?? selected;
}

export function merchantsOf(player: GwentPlayer): ReadonlyArray<MerchantId> {
  return [...new Set((player.merchants ?? []).map((pair) => pair.merchant))];
}

// The merchants at a Gwent pin whose layer is on; any of them hides the pin.
function shownMerchantsAt(
  feature: FeatureId,
  gwent: GwentFile | undefined,
  merchants: MerchantsFile | undefined,
  filters: Filters,
): ReadonlyArray<MerchantId> {
  const player = playerOfFeature(gwent, feature);
  return player === undefined || merchants === undefined
    ? []
    : merchantsAt(player, feature).filter((id) => {
        const merchant = merchants.merchants.find((each) => each.id === id);
        return merchant !== undefined && pinTypeShown(merchant.pinType, filters);
      });
}

// Where a choice of a Gwent pin goes while that pin is hidden: the first shown merchant it trades as.
export const pairedMerchantOf = (
  gwent: GwentFile | undefined,
  merchants: MerchantsFile | undefined,
  filters: Filters,
  feature: FeatureId,
): MerchantId | undefined => shownMerchantsAt(feature, gwent, merchants, filters)[0];

// Memoized per input so the map keeps one array, and its pins, until an input changes.
const keptPins = memoize((features: ReadonlyArray<Feature>) =>
  memoize((gwent: GwentFile) =>
    memoize((merchants: MerchantsFile) =>
      memoize((filters: Filters) => {
        const kept = features.filter(
          (feature) =>
            feature.pinType !== "GwentPlayer" ||
            shownMerchantsAt(feature.id, gwent, merchants, filters).length === 0,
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

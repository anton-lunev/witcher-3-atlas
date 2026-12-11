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
): FeatureId | undefined {
  if (selected === undefined || pins.some((pin) => pin.id === selected)) return selected;
  return shownMerchantAt(selected, gwent, pins, filters)?.id ?? selected;
}

export function merchantsOf(player: GwentPlayer): ReadonlyArray<MerchantId> {
  return [...new Set((player.merchants ?? []).map((pair) => pair.merchant))];
}

function shownMerchantAt<Pin extends { readonly id: string; readonly pinType: string }>(
  feature: FeatureId,
  gwent: GwentFile | undefined,
  pins: ReadonlyArray<Pin>,
  filters: Filters,
): Pin | undefined {
  const player = playerOfFeature(gwent, feature);
  if (player === undefined) return undefined;
  const ids: ReadonlyArray<string> = merchantsAt(player, feature);
  return pins.find(({ id, pinType }) => ids.includes(id) && pinTypeShown(pinType, filters));
}

// Memoized per input so the map keeps one array, and its pins, until an input changes.
const keptPins = memoize((features: ReadonlyArray<Feature>) =>
  memoize((gwent: GwentFile) =>
    memoize((merchants: MerchantsFile) =>
      memoize((filters: Filters) => {
        const kept = features.filter(
          (feature) =>
            feature.pinType !== "GwentPlayer" ||
            shownMerchantAt(feature.id, gwent, merchants.merchants, filters) === undefined,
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

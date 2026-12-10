import type { FeatureLike } from "ol/Feature";
import VectorLayer from "ol/layer/Vector";
import type Cluster from "ol/source/Cluster";
import type Style from "ol/style/Style";
import { plainGameText } from "../data/names.ts";
import type { Feature, FeatureId } from "../data/schema.ts";
import { PLACE_LABEL_LAYER_Z } from "./layer-order.ts";
import { PIN_RENDER_BUFFER, isFastTravel } from "./features.ts";

export const PLACE_LABEL_OVERLAY = "place-labels";

// docs/ui.md section 7.6.
const MAX_RESOLUTION = 1;
const SAME_BUILDING_METRES = 16;
const SAME_DESTINATION_METRES = 500;

interface Place {
  readonly feature: Feature;
  readonly text: string;
  readonly active: boolean;
}

function priority({ feature }: Place): number {
  switch (feature.pinType) {
    case "RoadSign":
      return 0;
    case "Harbor":
      return 1;
    case "RescuingTown":
      return 2;
    case "WitcherHouse":
      return 3;
    default:
      return 4;
  }
}

const order = (place: Place | undefined): number =>
  place === undefined ? 5 : place.active ? -1 : priority(place);

const eligible = (place: Place, close: boolean) =>
  close || place.active || isFastTravel(place.feature.pinType);

function sameSpot(one: Feature, other: Feature): boolean {
  const radius =
    isFastTravel(one.pinType) || isFastTravel(other.pinType)
      ? SAME_DESTINATION_METRES
      : SAME_BUILDING_METRES;
  return (
    (one.position.x - other.position.x) ** 2 + (one.position.y - other.position.y) ** 2 <=
    radius ** 2
  );
}

function nameKey(name: string): string {
  return plainGameText(name)
    .normalize("NFKC")
    .toLowerCase()
    .replaceAll(/\p{P}/gu, " ")
    .trim()
    .replace(/^the(?:\s+|$)/u, "")
    .replaceAll(/\s+/gu, "");
}

function duplicateNames(places: Array<Place>): ReadonlySet<FeatureId> {
  const retained = new Map<string, Array<Feature>>();
  const suppressed = new Set<FeatureId>();
  places.sort(
    (a, b) =>
      priority(a) - priority(b) ||
      Number(b.active) - Number(a.active) ||
      a.feature.id.localeCompare(b.feature.id),
  );
  for (const { text, feature } of places) {
    const key = nameKey(text);
    if (key === "") continue;
    const kept = retained.get(key);
    if (kept === undefined) retained.set(key, [feature]);
    else if (kept.some((other) => sameSpot(feature, other))) suppressed.add(feature.id);
    else kept.push(feature);
  }
  return suppressed;
}

export function createPlaceLabels(
  source: Cluster,
  placeOf: (pin: FeatureLike) => Place | undefined,
  styleOf: (pin: FeatureLike, name: string) => Style,
): VectorLayer<Cluster> {
  let duplicates:
    | {
        readonly close: boolean;
        readonly sourceRevision: number;
        readonly layerRevision: number;
        readonly suppressed: ReadonlySet<FeatureId>;
      }
    | undefined;
  const layer: VectorLayer<Cluster> = new VectorLayer({
    source,
    zIndex: PLACE_LABEL_LAYER_Z,
    properties: { overlay: PLACE_LABEL_OVERLAY },
    declutter: "place-names",
    updateWhileInteracting: true,
    updateWhileAnimating: true,
    renderBuffer: PIN_RENDER_BUFFER,
    renderOrder: (left, right) => {
      const a = placeOf(left);
      const b = placeOf(right);
      return order(a) - order(b) || (a?.feature.id ?? "").localeCompare(b?.feature.id ?? "");
    },
    style: (feature, resolution) => {
      const place = placeOf(feature);
      const close = resolution <= MAX_RESOLUTION;
      if (place === undefined || !eligible(place, close)) return;
      const sourceRevision = source.getRevision();
      const layerRevision = layer.getRevision();
      if (
        duplicates?.close !== close ||
        duplicates.sourceRevision !== sourceRevision ||
        duplicates.layerRevision !== layerRevision
      ) {
        const places = source.getFeatures().flatMap((pin) => {
          const candidate = placeOf(pin);
          return candidate !== undefined && eligible(candidate, close) ? [candidate] : [];
        });
        duplicates = { close, sourceRevision, layerRevision, suppressed: duplicateNames(places) };
      }
      if (!duplicates.suppressed.has(place.feature.id)) return styleOf(feature, place.text);
    },
  });
  return layer;
}

import type { FeatureLike } from "ol/Feature";
import VectorLayer from "ol/layer/Vector";
import type Cluster from "ol/source/Cluster";
import type Style from "ol/style/Style";
import { plainGameText } from "../data/names.ts";
import type { Feature, FeatureId } from "../data/schema.ts";
import { PLACE_LABEL_LAYER_Z } from "./layer-order.ts";
import { PIN_RENDER_BUFFER } from "./features.ts";

export const PLACE_LABEL_OVERLAY = "place-labels";

// docs/ui.md section 7.6.
const MAX_RESOLUTION = 1;
const DUPLICATE_RADIUS_METRES = 64;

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

const eligible = (place: Place, close: boolean) => close || place.active || priority(place) < 2;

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
  const retained = new Map<string, Array<Feature["position"]>>();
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
    const { position } = feature;
    const positions = retained.get(key);
    if (positions === undefined) retained.set(key, [position]);
    else if (
      positions.some(
        ({ x, y }) => (position.x - x) ** 2 + (position.y - y) ** 2 <= DUPLICATE_RADIUS_METRES ** 2,
      )
    )
      suppressed.add(feature.id);
    else positions.push(position);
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

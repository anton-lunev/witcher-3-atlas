import type { FeatureLike } from "ol/Feature";
import Point from "ol/geom/Point";
import LayerGroup from "ol/layer/Group";
import VectorLayer from "ol/layer/Vector";
import type Cluster from "ol/source/Cluster";
import type Style from "ol/style/Style";
import { plainGameText } from "../data/names.ts";
import type { Feature, FeatureId } from "../data/schema.ts";
import { FAST_TRAVEL_LABEL_LAYER_Z, PLACE_LABEL_LAYER_Z } from "./layer-order.ts";
import {
  PIN_RENDER_BUFFER,
  isFastTravel,
  pinInkBox,
  pinsNear,
  placeLabelStyle,
  placeOf,
} from "./features.ts";
import { imageBox, LABEL_ROOM, type LabelSide, type RestingBox } from "./symbols.ts";

export const PLACE_LABEL_OVERLAY = "place-labels";

// docs/ui.md section 7.6.
const MAX_RESOLUTION = 1;
const SAME_BUILDING_METRES = 16;
const SAME_DESTINATION_METRES = 500;
// The default side first, so a name with room stays where it always was (docs/ui.md section 7.6).
const SIDES: ReadonlyArray<LabelSide> = ["below", "right", "left", "above"];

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

const moved = ([left, top, right, bottom]: RestingBox, x: number, y: number): RestingBox => [
  left + x,
  top + y,
  right + x,
  bottom + y,
];

const overlaps = (one: RestingBox, other: RestingBox): boolean =>
  one[0] < other[2] && other[0] < one[2] && one[1] < other[3] && other[1] < one[3];

// A name's text without its shadow's room: one name's text keeps that room from another's.
const textOf = ([left, top, right, bottom]: RestingBox): RestingBox => [
  left + LABEL_ROOM,
  top + LABEL_ROOM,
  right - LABEL_ROOM,
  bottom - LABEL_ROOM,
];

interface Plan {
  readonly close: boolean;
  readonly resolution: number;
  readonly rotation: number;
  readonly sourceRevision: number;
  readonly version: number;
  readonly suppressed: ReadonlySet<FeatureId>;
  // The side of each fast-travel name drawn; one missing from it would cover a name drawn before.
  readonly sides: ReadonlyMap<FeatureId, LabelSide>;
}

export interface PlaceLabels {
  readonly group: LayerGroup;
  readonly restyle: () => void;
}

// Ordinary names sit under the pins; fast-travel names sit over them, so one with no side clear of
// the pins still reads (docs/ui.md section 7.6).
export function createPlaceLabels(pins: VectorLayer<Cluster>): PlaceLabels {
  const source = pins.getSource();
  if (source === null) throw new Error("a pin layer without a source");
  let version = 0;
  let rotation = 0;
  let plan: Plan | undefined;

  // Screen px from the view's centre, up to a shift that a pan adds to every pin alike.
  const pixelOf = (pin: FeatureLike, resolution: number): readonly [number, number] => {
    const geometry = pin.getGeometry();
    const [x = 0, y = 0] = geometry instanceof Point ? geometry.getCoordinates() : [];
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    return [(cos * x + sin * y) / resolution, (sin * x - cos * y) / resolution];
  };

  const placeTravelNames = (
    travel: ReadonlyArray<{ readonly pin: FeatureLike; readonly place: Place }>,
    resolution: number,
  ): Plan["sides"] => {
    const sides = new Map<FeatureId, LabelSide>();
    const inks = new Map<FeatureLike, RestingBox>();
    const placed: Array<RestingBox> = [];
    for (const { pin, place } of travel) {
      const [x, y] = pixelOf(pin, resolution);
      const boxes = SIDES.map((side) => {
        const box = imageBox(placeLabelStyle(pins, pin, place.text, side));
        return box === undefined ? undefined : moved(box, x, y);
      });
      const reach = Math.max(
        ...boxes.map((box) =>
          box === undefined
            ? 0
            : Math.max(Math.abs(box[0] - x), Math.abs(box[2] - x)) +
              Math.max(Math.abs(box[1] - y), Math.abs(box[3] - y)),
        ),
      );
      const geometry = pin.getGeometry();
      const coordinate = geometry instanceof Point ? geometry.getCoordinates() : [0, 0];
      const obstacles = pinsNear(pins, coordinate, resolution, rotation, reach).map((near) => {
        let ink = inks.get(near);
        if (ink === undefined) {
          const [nearX, nearY] = pixelOf(near, resolution);
          ink = moved(pinInkBox(pins, near), nearX, nearY);
          inks.set(near, ink);
        }
        return ink;
      });
      const clearOfNames = (box: RestingBox | undefined): box is RestingBox =>
        box !== undefined && !placed.some((other) => overlaps(textOf(box), other));
      const clear = boxes.findIndex(
        (box) => clearOfNames(box) && !obstacles.some((ink) => overlaps(box, ink)),
      );
      const index = clear === -1 ? boxes.findIndex(clearOfNames) : clear;
      const box = boxes[index];
      const side = SIDES[index];
      if (box === undefined || side === undefined) continue;
      placed.push(box);
      sides.set(place.feature.id, side);
    }
    return sides;
  };

  const planFor = (resolution: number): Plan => {
    const close = resolution <= MAX_RESOLUTION;
    const sourceRevision = source.getRevision();
    if (
      plan?.resolution === resolution &&
      plan.rotation === rotation &&
      plan.sourceRevision === sourceRevision &&
      plan.version === version
    )
      return plan;
    const candidates = source.getFeatures().flatMap((pin) => {
      const place = placeOf(pins, pin);
      return place !== undefined && eligible(place, close) ? [{ pin, place }] : [];
    });
    // The duplicate decisions hold for a zoom tier; only the sides follow the resolution.
    const suppressed =
      plan?.close === close && plan.sourceRevision === sourceRevision && plan.version === version
        ? plan.suppressed
        : duplicateNames(candidates.map(({ place }) => place));
    const travel = candidates
      .filter(
        ({ place }) => isFastTravel(place.feature.pinType) && !suppressed.has(place.feature.id),
      )
      .sort(
        (a, b) =>
          priority(a.place) - priority(b.place) ||
          a.place.feature.id.localeCompare(b.place.feature.id),
      );
    plan = {
      close,
      resolution,
      rotation,
      sourceRevision,
      version,
      suppressed,
      sides: placeTravelNames(travel, resolution),
    };
    return plan;
  };

  const layerOf = (over: boolean): VectorLayer<Cluster> =>
    new VectorLayer({
      source,
      zIndex: over ? FAST_TRAVEL_LABEL_LAYER_Z : PLACE_LABEL_LAYER_Z,
      properties: { overlay: PLACE_LABEL_OVERLAY },
      // One group: names under the pins give way to the names over them.
      declutter: "place-names",
      updateWhileInteracting: true,
      updateWhileAnimating: true,
      renderBuffer: PIN_RENDER_BUFFER,
      // Under the pins the first name drawn wins an overlap; over them the last is on top.
      renderOrder: (left, right) => {
        const a = placeOf(pins, left);
        const b = placeOf(pins, right);
        const sign = over ? -1 : 1;
        return (
          sign * (order(a) - order(b)) || (a?.feature.id ?? "").localeCompare(b?.feature.id ?? "")
        );
      },
      style: (feature, resolution): Style | undefined => {
        const place = placeOf(pins, feature);
        if (place === undefined || !eligible(place, resolution <= MAX_RESOLUTION)) return;
        // A hovered or selected name is drawn over the pins and over every other name.
        if ((isFastTravel(place.feature.pinType) || place.active) !== over) return;
        const { suppressed, sides } = planFor(resolution);
        if (suppressed.has(place.feature.id)) return;
        if (!over) return placeLabelStyle(pins, feature, place.text);
        const side = sides.get(place.feature.id);
        if (side !== undefined || place.active)
          return placeLabelStyle(pins, feature, place.text, side, true);
      },
    });

  const under = layerOf(false);
  const over = layerOf(true);
  const restyle = () => {
    version++;
    under.changed();
    over.changed();
  };
  // Style functions learn the resolution, not the rotation; a turn places the names again.
  over.on("prerender", ({ frameState }) => {
    const turned = frameState?.viewState.rotation ?? 0;
    if (turned === rotation) return;
    rotation = turned;
    restyle();
  });
  return { group: new LayerGroup({ layers: [under, over] }), restyle };
}

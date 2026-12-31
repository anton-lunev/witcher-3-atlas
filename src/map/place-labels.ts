import OlFeature, { type FeatureLike } from "ol/Feature";
import Point from "ol/geom/Point";
import LayerGroup from "ol/layer/Group";
import type OlMap from "ol/Map";
import type { FrameState } from "ol/Map";
import { unByKey } from "ol/Observable";
import VectorLayer from "ol/layer/Vector";
import type Cluster from "ol/source/Cluster";
import VectorSource from "ol/source/Vector";
import RBush from "ol/structs/RBush";
import type Style from "ol/style/Style";
import ViewHint from "ol/ViewHint";
import { plainGameText } from "../data/names.ts";
import type { Feature, FeatureId } from "../data/schema.ts";
import { markRevision, restingMark } from "../quests/objective-layer.ts";
import { PLAYER_OVERLAY, playerBox } from "../saves/player-layer.ts";
import {
  FAST_TRAVEL_LABEL_LAYER_Z,
  HIGHLIGHT_LABEL_LAYER_Z,
  NAME_DECLUTTER,
  OBJECTIVE_OVERLAY,
  PLACE_LABEL_LAYER_Z,
} from "./layer-order.ts";
import {
  PIN_RENDER_BUFFER,
  isFastTravel,
  layerDataVersion,
  layerHovered,
  pinInkBox,
  pinsNear,
  placeLabelStyle,
  gliding,
  pinsGliding,
  placeOf,
  placeRanks,
  type PlaceRanks,
  yieldsToName,
  clusterFeatures,
} from "./features.ts";
import { drain, type Gradual } from "./gradual.ts";
import { GL_DRAWS_NAMES, NAME_KIND, ZoomFrozenLayer } from "./zoom-frozen-layer.ts";
import { coverBoxes, COVERS } from "./covers.ts";
import { imageBox, LABEL_ROOM, type LabelSide, type RestingBox } from "./symbols.ts";

export const PLACE_LABEL_OVERLAY = "place-labels";
// The layer property that holds a name layer's `NameScene`, which the GL layer draws from.
export const NAME_SCENE = "atlas:name-scene";
// Travel names placed between two yields when the placement runs in idle slices.
const TRAVEL_SLICE = 24;

// docs/ui.md section 7.6.
export const MAX_RESOLUTION = 1;
// Octaves an animated zoom moves before the names are placed again (docs/ui.md section 7.6).
const NAME_STEP = 0.5;
const SAME_BUILDING_METRES = 16;
const SAME_DESTINATION_METRES = 500;
// The default side first, so a name with room stays where it always was (docs/ui.md section 7.6).
export const SIDES: ReadonlyArray<LabelSide> = ["below", "right", "left", "above"];

export interface Place {
  readonly feature: Feature;
  readonly text: string;
  readonly active: boolean;
}

export function priority({ feature }: { readonly feature: Feature }): number {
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

// The order fast-travel names claim their sides in: the busier hub first, a signpost before a
// harbour of equal rank (docs/ui.md section 7.6, Hubs).
const rankOrder =
  (scores: ReadonlyMap<FeatureId, number>) =>
  (a: Feature, b: Feature): number =>
    (scores.get(b.id) ?? 0) - (scores.get(a.id) ?? 0) ||
    priority({ feature: a }) - priority({ feature: b }) ||
    a.id.localeCompare(b.id);

const order = (place: Place | undefined): number =>
  place === undefined ? 5 : place.active ? -1 : priority(place);

export const eligible = (place: Place, close: boolean) =>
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

const moved = ([left, top, right, bottom]: RestingBox, x: number, y: number): RestingBox => [
  left + x,
  top + y,
  right + x,
  bottom + y,
];

const overlaps = (one: RestingBox, other: RestingBox): boolean =>
  one[0] < other[2] && other[0] < one[2] && one[1] < other[3] && other[1] < one[3];

const inside = (one: RestingBox, other: RestingBox): boolean =>
  one[0] >= other[0] && one[1] >= other[1] && one[2] <= other[2] && one[3] <= other[3];

// What a name's text may not cover: a panel, or the map's edge. `beyond` lets a text wholly
// outside the map pass, so a pan or a zoom out brings in a name already placed.
type Covered = (text: RestingBox, beyond: boolean) => boolean;

// A name's text without its shadow's room: one name's text keeps that room from another's.
const textOf = ([left, top, right, bottom]: RestingBox): RestingBox => [
  left + LABEL_ROOM,
  top + LABEL_ROOM,
  right - LABEL_ROOM,
  bottom - LABEL_ROOM,
];

// The panels over the map at the last frame at rest, in map px, and the view's centre then.
interface Cover {
  readonly centre: readonly [number, number];
  readonly size: readonly [number, number];
  readonly boxes: ReadonlyArray<RestingBox>;
}

const NO_COVER: Cover = { centre: [0, 0], size: [0, 0], boxes: [] };

// What a name may cover on one try: the pins `blocks` lets through, and the quest marks or not.
interface Tier {
  readonly blocks: (pin: FeatureLike) => boolean;
  readonly underMarks: boolean;
}

interface Plan {
  readonly close: boolean;
  readonly resolution: number;
  readonly rotation: number;
  readonly sourceRevision: number;
  readonly version: number;
  readonly cover: Cover;
  readonly covered: Covered;
  readonly ranks: PlaceRanks;
  readonly player: ReadonlyArray<RestingBox>;
  readonly suppressed: ReadonlySet<FeatureId>;
  // The side of each fast-travel name drawn; one missing from it would cover a name drawn before.
  readonly sides: ReadonlyMap<FeatureId, LabelSide>;
  readonly underSide: (id: FeatureId) => LabelSide | undefined;
}

// What the GL layer reads to draw the ordinary and fast-travel names itself (gl/names.ts).
export interface NameScene {
  readonly pins: VectorLayer<Cluster>;
  readonly under: VectorLayer<VectorSource>;
  readonly over: VectorLayer<VectorSource>;
  readonly lit: VectorLayer<VectorSource>;
  readonly panels: () => ReadonlyArray<RestingBox>;
  readonly frame: (frameState: FrameState | null | undefined) => void;
  readonly revision: () => number;
  readonly ready: (resolution: number) => boolean;
  readonly prepare: (resolution: number) => Gradual<void>;
}

export interface PlaceLabels {
  readonly group: LayerGroup;
  readonly restyle: () => void;
  // Stops reading the page for panels; the layer starts again if it draws again.
  readonly dispose: () => void;
}

export function createNameMatcher() {
  const nameKeyCache = new Map<string, string>();

  function nameKey(name: string): string {
    const cached = nameKeyCache.get(name);
    if (cached !== undefined) return cached;
    const key = plainGameText(name)
      .normalize("NFKC")
      .toLowerCase()
      .replaceAll(/\p{P}/gu, " ")
      .trim()
      .replace(/^the(?:\s+|$)/u, "")
      .replaceAll(/\s+/gu, "");
    nameKeyCache.set(name, key);
    return key;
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
  return { nameKey, duplicateNames, clear: () => nameKeyCache.clear() };
}

// Ordinary names sit under the pins, fast-travel names between the pins and the quest marks, and a
// hovered or selected name over the marks (docs/ui.md section 7.6).
export function createPlaceLabels(pins: VectorLayer<Cluster>): PlaceLabels {
  const { nameKey, duplicateNames, clear } = createNameMatcher();

  const maybeSource = pins.getSource();
  if (maybeSource === null) throw new Error("a pin layer without a source");
  const source: Cluster = maybeSource;
  let version = 0;
  let lastDataVersion = layerDataVersion(pins);
  let lastHovered:
    | { readonly pin: OlFeature; readonly id: FeatureId; readonly layer: NameLayer }
    | undefined;
  let hoverInvalidated = false;
  // A name left out while its pin glides comes back from the same plan when the glide ends.
  let glideHidden = false;
  let rotation = 0;
  let cover = NO_COVER;
  let coversDirty = true;
  let plan: Plan | undefined;
  let marksSeen: {
    readonly layer: unknown;
    readonly revision: number;
    readonly player: unknown;
    readonly playerRevision: number;
  } = { layer: undefined, revision: -1, player: undefined, playerRevision: -1 };

  // Screen px from the view's centre, up to a shift that a pan adds to every pin alike.
  const pixelAt = (
    [x = 0, y = 0]: ReadonlyArray<number>,
    resolution: number,
  ): readonly [number, number] => {
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    return [(cos * x + sin * y) / resolution, (sin * x - cos * y) / resolution];
  };
  const pixelOf = (pin: FeatureLike, resolution: number): readonly [number, number] => {
    const geometry = pin.getGeometry();
    return pixelAt(geometry instanceof Point ? geometry.getCoordinates() : [], resolution);
  };

  // The panels and the map in the frame of `pixelOf`: map px moved by the view's centre.
  const coveredAt = (resolution: number, [x = 0, y = 0]: ReadonlyArray<number>): Covered => {
    const [width, height] = cover.size;
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    const shiftX = (cos * x + sin * y) / resolution - width / 2;
    const shiftY = (sin * x - cos * y) / resolution - height / 2;
    const panels = cover.boxes.map((box) => moved(box, shiftX, shiftY));
    // The map's own edges too, so no name is cut off by them.
    const map: RestingBox | undefined =
      width > 0 && height > 0 ? moved([0, 0, width, height], shiftX, shiftY) : undefined;
    return (text, beyond) =>
      panels.some((panel) => overlaps(text, panel)) ||
      (map !== undefined && !inside(text, map) && !(beyond && !overlaps(text, map)));
  };

  // The quest marks drawn at rest, which no name covers, in the frame of `pixelOf`.
  const objectivesOf = () =>
    pins
      .getMapInternal()
      ?.getAllLayers()
      .find((layer) => layer.get("overlay") === OBJECTIVE_OVERLAY);
  // The save's player arrow and its name, which no name covers on any tier (docs/ui.md 6.26).
  const playerOf = () =>
    pins
      .getMapInternal()
      ?.getAllLayers()
      .find((layer) => layer.get("overlay") === PLAYER_OVERLAY && layer.getVisible());
  const playerAt = (resolution: number): ReadonlyArray<RestingBox> => {
    const layer = playerOf();
    if (!(layer instanceof VectorLayer)) return [];
    const player: VectorSource | null = layer.getSource();
    return (player?.getFeatures() ?? []).flatMap((feature) => {
      const box = playerBox(feature);
      if (box === undefined) return [];
      const [x, y] = pixelOf(feature, resolution);
      return [moved(box, x, y)];
    });
  };
  const marksAt = (resolution: number): ReadonlyArray<RestingBox> => {
    const layer = objectivesOf();
    if (!(layer instanceof VectorLayer) || !layer.getVisible()) return [];
    const marks: VectorSource | null = layer.getSource();
    return (marks?.getFeatures() ?? []).flatMap((feature) => {
      const mark = restingMark(layer, feature, resolution);
      if (mark === undefined) return [];
      const [x, y] = pixelAt(mark.at, resolution);
      return [moved(mark.box, x, y)];
    });
  };

  // Each side's name box round the pin, and the pins' inks it could reach.
  const sidesOf = (
    pin: FeatureLike,
    place: Place,
    resolution: number,
    inks: Map<FeatureLike, RestingBox>,
    previous?: RBush<OlFeature>,
  ) => {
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
    const nearby = pinsNear(pins, coordinate, resolution, rotation, reach, previous);
    const obstacles = nearby.map((near) => {
      let ink = inks.get(near);
      if (ink === undefined) {
        const [nearX, nearY] = pixelOf(near, resolution);
        ink = moved(pinInkBox(pins, near), nearX, nearY);
        inks.set(near, ink);
      }
      return { pin: near, ink };
    });
    return { boxes, obstacles };
  };

  function* placeTravelNames(
    travel: ReadonlyArray<{ readonly pin: FeatureLike; readonly place: Place }>,
    resolution: number,
    covered: Covered,
    marks: ReadonlyArray<RestingBox>,
    player: ReadonlyArray<RestingBox>,
    suppressed: ReadonlySet<FeatureId>,
    { scores, top }: PlaceRanks,
  ): Gradual<Plan["sides"]> {
    const sides = new Map<FeatureId, LabelSide>();
    let count = 0;
    const inks = new Map<FeatureLike, RestingBox>();
    const placed: Array<RestingBox> = [];
    const ranked = rankOrder(scores);
    const around = new Map<FeatureLike, ReturnType<typeof sidesOf>>();
    // Names in the map first, so the rest, on sides wholly outside it, change none of them; a pan
    // or a zoom out then brings those in as placed.
    for (const beyond of [false, true])
      for (const { pin, place } of travel) {
        if (sides.has(place.feature.id)) continue;
        if (++count % TRAVEL_SLICE === 0) yield;
        const { boxes, obstacles } = around.get(pin) ?? sidesOf(pin, place, resolution, inks);
        around.set(pin, { boxes, obstacles });
        // A harbour and its signpost are one destination with one name: the other's pin is its own.
        const key = nameKey(place.text);
        const twin = (near: FeatureLike) => {
          const other = placeOf(pins, near);
          return (
            other !== undefined && suppressed.has(other.feature.id) && nameKey(other.text) === key
          );
        };
        const free = (box: RestingBox | undefined, { blocks, underMarks }: Tier) => {
          if (box === undefined) return false;
          const textBox = textOf(box);
          return (
            !placed.some((other) => overlaps(textBox, other)) &&
            !player.some((spot) => overlaps(textBox, spot)) &&
            !covered(textBox, beyond) &&
            (underMarks || !marks.some((mark) => overlaps(box, mark))) &&
            !obstacles.some(
              ({ pin: near, ink }) => overlaps(box, ink) && blocks(near) && !twin(near),
            )
          );
        };
        // A navigation hub matters more than a lesser signpost's or harbour's icon; of those, a
        // lesser hub's pin is covered last.
        const lesser = (hubs: boolean) => (near: FeatureLike) => {
          const members = clusterFeatures(near);
          const [only] = members;
          return (
            only !== undefined &&
            members.length === 1 &&
            isFastTravel(only.pinType) &&
            ranked(place.feature, only) < 0 &&
            (hubs || !top.has(only.id))
          );
        };
        // Pins come first: with no side clear of them, other names, panels and quest marks, the name
        // waits, unless it is a hub, which tries in turn a group's badge or a low-value pin, a lesser
        // signpost outside the top quarter, a lesser hub, and last a side under quest marks alone.
        const lesserHubs = (near: FeatureLike) => !yieldsToName(near) && !lesser(true)(near);
        const tiers: ReadonlyArray<Tier> = top.has(place.feature.id)
          ? [
              { blocks: () => true, underMarks: false },
              { blocks: (near) => !yieldsToName(near), underMarks: false },
              { blocks: (near) => !yieldsToName(near) && !lesser(false)(near), underMarks: false },
              { blocks: lesserHubs, underMarks: false },
              { blocks: lesserHubs, underMarks: true },
            ]
          : [{ blocks: () => true, underMarks: false }];
        let index = -1;
        for (const tier of tiers) {
          index = boxes.findIndex((box) => free(box, tier));
          if (index !== -1) break;
        }
        const box = boxes[index];
        const side = SIDES[index];
        if (box === undefined || side === undefined) continue;
        placed.push(box);
        sides.set(place.feature.id, side);
      }
    return sides;
  }

  // Ordinary names don't claim space from each other until decluttering. Only measure and draw
  // their sprites when they enter the render buffer, keeping the plan's original obstacles.
  const placeOtherNames = (
    others: ReadonlyArray<{ readonly pin: FeatureLike; readonly place: Place }>,
    clusters: Array<OlFeature>,
    resolution: number,
    covered: Covered,
    marks: ReadonlyArray<RestingBox>,
    player: ReadonlyArray<RestingBox>,
  ): Plan["underSide"] => {
    const revision = source.getRevision();
    let previous: RBush<OlFeature> | undefined;
    const pending = new Map(others.map((entry) => [entry.place.feature.id, entry]));
    const sides = new Map<FeatureId, LabelSide>();
    const inks = new Map<FeatureLike, RestingBox>();
    return (id) => {
      const entry = pending.get(id);
      if (entry === undefined) return sides.get(id);
      pending.delete(id);
      // A pinch can replace the spatial index mid-gesture. Rebuild the old index only if a new
      // name enters the buffer before the gesture ends and still needs the old obstacles.
      if (previous === undefined && source.getRevision() !== revision) {
        previous = new RBush();
        previous.load(
          clusters.map((pin) => pin.getGeometry()?.getExtent() ?? []),
          clusters,
        );
      }
      const { boxes, obstacles } = sidesOf(entry.pin, entry.place, resolution, inks, previous);
      const free = (box: RestingBox | undefined, beyond: boolean) => {
        if (box === undefined) return false;
        const textBox = textOf(box);
        return (
          !obstacles.some(({ ink }) => overlaps(textBox, ink)) &&
          !marks.some((mark) => overlaps(textBox, mark)) &&
          !player.some((spot) => overlaps(textBox, spot)) &&
          !covered(textBox, beyond)
        );
      };
      const inMap = boxes.findIndex((box) => free(box, false));
      const side = SIDES[inMap === -1 ? boxes.findIndex((box) => free(box, true)) : inMap];
      if (side !== undefined) sides.set(id, side);
      return side;
    };
  };

  const fresh = (resolution: number): Plan | undefined =>
    plan?.resolution === resolution &&
    plan.rotation === rotation &&
    plan.sourceRevision === source.getRevision() &&
    plan.version === version &&
    plan.cover === cover &&
    plan.ranks === placeRanks(pins)
      ? plan
      : undefined;

  function* planGradually(resolution: number): Gradual<Plan> {
    const known = fresh(resolution);
    if (known !== undefined) return known;
    const close = resolution <= MAX_RESOLUTION;
    const sourceRevision = source.getRevision();
    const ranks = placeRanks(pins);
    // A pinch keeps the resting placement within a tier. Crossing into the close tier needs
    // ordinary names immediately, before the gesture ends.
    const view = over.getMapInternal()?.getView();
    if (
      plan !== undefined &&
      view !== undefined &&
      view.getInteracting() &&
      plan.close === close &&
      plan.rotation === rotation &&
      plan.version === version &&
      plan.ranks === ranks
    )
      return plan;
    const clusters = source.getFeatures();
    const candidates: Array<{ readonly pin: OlFeature; readonly place: Place }> = [];
    for (let at = 0; at < clusters.length; at++) {
      if (at % 512 === 511) yield;
      const pin = clusters[at];
      const place = pin === undefined ? undefined : placeOf(pins, pin);
      if (pin !== undefined && place !== undefined && eligible(place, close))
        candidates.push({ pin, place });
    }
    // The duplicate decisions hold for a zoom tier; only the sides follow the resolution.
    const suppressed =
      plan?.close === close && plan.sourceRevision === sourceRevision && plan.version === version
        ? plan.suppressed
        : duplicateNames(candidates.map(({ place }) => place));
    // Hubs first within a priority, so the places players navigate by claim their sides.
    const ranked = rankOrder(ranks.scores);
    const travel = candidates
      .filter(
        ({ place }) => isFastTravel(place.feature.pinType) && !suppressed.has(place.feature.id),
      )
      .sort((a, b) => ranked(a.place.feature, b.place.feature));
    const others = close
      ? candidates.filter(
          ({ pin, place }) =>
            !isFastTravel(place.feature.pinType) &&
            // A hovered name keeps its resting side: unhover reuses this plan.
            (!place.active || pin === layerHovered(pins)) &&
            !suppressed.has(place.feature.id),
        )
      : [];
    const covered = coveredAt(resolution, view?.getCenter() ?? cover.centre);
    const marks = marksAt(resolution);
    const player = playerAt(resolution);
    const sides = yield* placeTravelNames(
      travel,
      resolution,
      covered,
      marks,
      player,
      suppressed,
      ranks,
    );
    plan = {
      close,
      resolution,
      rotation,
      sourceRevision,
      version,
      cover,
      covered,
      ranks,
      player,
      suppressed,
      sides,
      underSide: placeOtherNames(others, clusters, resolution, covered, marks, player),
    };
    return plan;
  }
  const planFor = (resolution: number): Plan => drain(planGradually(resolution));

  // Ordinary names under the pins, fast-travel names over them and under the quest marks, and the
  // hovered or selected name over the marks too, so it always reads.
  type NameLayer = "under" | "over" | "lit";
  const Z: Readonly<Record<NameLayer, number>> = {
    under: PLACE_LABEL_LAYER_Z,
    over: FAST_TRAVEL_LABEL_LAYER_Z,
    lit: HIGHLIGHT_LABEL_LAYER_Z,
  };
  const underSource = new VectorSource();
  const overSource = new VectorSource();
  // Holds at most the hovered/selected pin, so a spatial index would only add overhead.
  const litSource = new VectorSource({ useSpatialIndex: false });
  const litStyles = new Map<FeatureId, Style>();
  let frozen = false;
  const sourceByKind = (kind: NameLayer): VectorSource =>
    kind === "under" ? underSource : kind === "over" ? overSource : litSource;
  const replaceSource = (target: VectorSource, next: Array<OlFeature>): boolean => {
    const current = target.getFeatures();
    if (current.length === next.length && current.every((item, at) => item === next[at])) {
      return false;
    }
    if (current.length > 0) target.clear(true);
    if (next.length > 0) target.addFeatures(next);
    return true;
  };
  const syncSources = (): {
    readonly under: boolean;
    readonly over: boolean;
    readonly lit: boolean;
  } => {
    const nextUnder: Array<OlFeature> = [];
    const nextOver: Array<OlFeature> = [];
    const nextLit: Array<OlFeature> = [];
    for (const pin of source.getFeatures()) {
      const place = placeOf(pins, pin);
      if (place === undefined) continue;
      const own = ownLayer(place);
      if (own === "lit") nextLit.push(pin);
      else if (own === "over") nextOver.push(pin);
      else nextUnder.push(pin);
    }
    return {
      under: replaceSource(underSource, nextUnder),
      over: replaceSource(overSource, nextOver),
      lit: replaceSource(litSource, nextLit),
    };
  };
  const ownLayer = (place: Place): NameLayer =>
    place.active ? "lit" : isFastTravel(place.feature.pinType) ? "over" : "under";
  const layerOf = (kind: NameLayer): VectorLayer<VectorSource> => {
    const layer = new ZoomFrozenLayer(
      {
        source: sourceByKind(kind),
        zIndex: Z[kind],
        properties: { overlay: PLACE_LABEL_OVERLAY },
        // One group: names under the pins give way to the names over them.
        declutter: NAME_DECLUTTER,
        // An animated zoom places the names every NAME_STEP and once it lands (docs/ui.md 7.6).
        updateWhileInteracting: true,
        renderBuffer: PIN_RENDER_BUFFER,
        // OpenLayers maxResolution is exclusive; ordinary names appear at resolution <= MAX_RESOLUTION.
        ...(kind === "under" ? { maxResolution: MAX_RESOLUTION + 1e-9 } : {}),
        ...(kind === "under"
          ? {
              renderOrder: (left, right) => {
                const a = placeOf(pins, left);
                const b = placeOf(pins, right);
                const aOwn = a !== undefined && ownLayer(a) === "under";
                const bOwn = b !== undefined && ownLayer(b) === "under";
                if (!aOwn && !bOwn) return 0;
                if (!aOwn) return 1;
                if (!bOwn) return -1;
                return order(a) - order(b) || a.feature.id.localeCompare(b.feature.id);
              },
            }
          : {}),
        style: (feature, resolution): Style | undefined => {
          const place = placeOf(pins, feature);
          if (place === undefined || !eligible(place, resolution <= MAX_RESOLUTION)) return;
          if (gliding(pins, feature)) {
            glideHidden = true;
            return;
          }
          if (ownLayer(place) !== kind) return;
          if (kind === "lit") {
            if (frozen) return litStyles.get(place.feature.id);
            litStyles.delete(place.feature.id);
          }
          const { suppressed, sides, underSide, player, covered } = planFor(resolution);
          if (suppressed.has(place.feature.id)) return;
          if (kind === "under") {
            const side = underSide(place.feature.id);
            return side === undefined
              ? undefined
              : placeLabelStyle(pins, feature, place.text, side);
          }
          const side = sides.get(place.feature.id);
          if (kind === "over")
            return side === undefined
              ? undefined
              : placeLabelStyle(pins, feature, place.text, side, true);
          // A travel name planned for a pan may be wholly off screen. An active name can
          // cover another pin to stay in view, but still gives way to panels and the player.
          const [x, y] = pixelOf(feature, resolution);
          for (const candidate of side === undefined ? SIDES : [side, ...SIDES]) {
            const style = placeLabelStyle(pins, feature, place.text, candidate, true);
            const box = imageBox(style);
            if (box === undefined) continue;
            const text = textOf(moved(box, x, y));
            if (!covered(text, false) && !player.some((spot) => overlaps(text, spot))) {
              litStyles.set(place.feature.id, style);
              return style;
            }
          }
        },
      },
      NAME_STEP,
    );
    // Fast-travel names are placed non-overlapping and `lit` holds at most one active name, so skip OpenLayers' default UID sort.
    if (kind !== "under") layer.setRenderOrder(null);
    layer.set(NAME_KIND, kind);
    return layer;
  };

  const under = layerOf("under");
  const over = layerOf("over");
  const lit = layerOf("lit");
  // An empty canvas layer still costs a clear and a compose per frame (docs/performance.md, Lane 5).
  const showLit = () => lit.setVisible(litSource.getFeatures().length > 0);
  litSource.on("change", showLit);
  showLit();
  syncSources();
  source.on("change", () => {
    const hidden = !lit.getVisible();
    syncSources();
    // OpenLayers snapshots visibility before the first pin build. Refresh the shared states
    // through the root so a hidden parent still hides the newly populated name layer.
    if (hidden && lit.getVisible()) lit.getMapInternal()?.getLayerGroup().getLayerStatesArray();
  });
  const invalidate = () => {
    version++;
    const changed = syncSources();
    if (!changed.under) under.changed();
    if (!changed.over) over.changed();
    if (!changed.lit) lit.changed();
  };
  // Hover moves at most one pin onto or off `lit` without changing the resting placement plan.
  const restyle = () => {
    const hoveredPin = layerHovered(pins);
    const nextPlace = hoveredPin instanceof OlFeature ? placeOf(pins, hoveredPin) : undefined;
    const next:
      | { readonly pin: OlFeature; readonly id: FeatureId; readonly layer: NameLayer }
      | undefined =
      nextPlace === undefined || !(hoveredPin instanceof OlFeature)
        ? undefined
        : {
            pin: hoveredPin,
            id: nextPlace.feature.id,
            layer: isFastTravel(nextPlace.feature.pinType) ? "over" : "under",
          };
    const dataVersion = layerDataVersion(pins);
    if (dataVersion !== lastDataVersion) {
      lastDataVersion = dataVersion;
      // The sources are filled again with the hovered pin on `lit`, so unhover must move it back.
      lastHovered = next;
      hoverInvalidated = false;
      invalidate();
      return;
    }
    if (glideHidden && !pinsGliding(pins)) {
      glideHidden = false;
      under.changed();
      over.changed();
      lit.changed();
    }
    const prev = lastHovered;
    lastHovered = next;
    if (prev?.id === next?.id) return;
    if (hoverInvalidated || (next !== undefined && plan?.suppressed.has(next.id))) {
      hoverInvalidated = next !== undefined && plan?.suppressed.has(next.id) === true;
      invalidate();
      return;
    }
    if (prev !== undefined && placeOf(pins, prev.pin)?.active !== true) {
      if (litSource.hasFeature(prev.pin)) litSource.removeFeature(prev.pin);
      const home = sourceByKind(prev.layer);
      if (source.hasFeature(prev.pin) && !home.hasFeature(prev.pin)) home.addFeature(prev.pin);
    }
    if (next !== undefined) {
      const home = sourceByKind(next.layer);
      if (home.hasFeature(next.pin)) home.removeFeature(next.pin);
      if (!litSource.hasFeature(next.pin)) litSource.addFeature(next.pin);
    }
  };
  // A panel that opens, closes or resizes while the map rests draws the map once, which reads it.
  // Only while the names draw: the first frame after they return reads the panels again.
  let watched: { readonly map: OlMap; readonly stop: () => void } | undefined;
  const watch = (map: OlMap) => {
    if (watched?.map === map) return;
    watched?.stop();
    coversDirty = true;
    const sizes = new ResizeObserver(() => {
      coversDirty = true;
      map.render();
    });
    const targetElement = map.getTargetElement();
    // A panel the page moves by its style, as the plan panel beside its plan, covers other names.
    // A moving view draws anyway, and the panels are read only once it rests.
    const moved = new MutationObserver(() => {
      coversDirty = true;
      const view = map.getView();
      if (!view.getInteracting() && !view.getAnimating()) map.render();
    });
    let covers: ReadonlyArray<Element> = [];
    const observe = (): boolean => {
      const now = [...document.querySelectorAll(COVERS)];
      if (now.length === covers.length && now.every((cover, at) => cover === covers[at])) {
        return false;
      }
      sizes.disconnect();
      moved.disconnect();
      if (targetElement instanceof HTMLElement) sizes.observe(targetElement);
      covers = now;
      for (const cover of now) {
        sizes.observe(cover);
        moved.observe(cover, { attributes: true, attributeFilter: ["style"] });
      }
      coversDirty = true;
      return true;
    };
    if (targetElement instanceof HTMLElement) sizes.observe(targetElement);
    observe();
    // A panel may mount in a portal under the body, outside the map's own box, so the whole page is
    // watched; a change that adds, removes or marks no panel is skipped.
    const touchesCover = (node: Node) =>
      node instanceof Element && (node.matches(COVERS) || node.querySelector(COVERS) !== null);
    const appeared = new MutationObserver((records) => {
      const relevant = records.some(
        ({ type, addedNodes, removedNodes }) =>
          type === "attributes" ||
          [...addedNodes, ...removedNodes].some((node) => touchesCover(node)),
      );
      if (!relevant) return;
      coversDirty = true;
      if (observe()) map.render();
    });
    appeared.observe(document.body, {
      subtree: true,
      childList: true,
      attributeFilter: ["data-map-cover", "data-label-cover"],
    });
    const stop = () => {
      sizes.disconnect();
      moved.disconnect();
      appeared.disconnect();
      unByKey(detached);
      watched = undefined;
    };
    const detached = map.on("change:target", () => {
      if (map.getTarget() === undefined) stop();
    });
    watched = { map, stop };
  };

  // Style functions learn the resolution, not the rotation; a turn places the names again. The GL
  // layer calls this in each frame while it draws the names, since `over` then renders nothing.
  const watchFrame = (frameState: FrameState | null | undefined): void => {
    const turned = frameState?.viewState.rotation ?? 0;
    // The quest marks change with the quest chosen and the floor drawn.
    const objectives = objectivesOf();
    const revision = objectives instanceof VectorLayer ? markRevision(objectives) : -1;
    const player = playerOf();
    const playerRevision =
      player instanceof VectorLayer
        ? ((player.getSource() as VectorSource | null)?.getRevision() ?? -1)
        : -1;
    if (
      turned !== rotation ||
      objectives !== marksSeen.layer ||
      revision !== marksSeen.revision ||
      player !== marksSeen.player ||
      playerRevision !== marksSeen.playerRevision
    ) {
      rotation = turned;
      marksSeen = { layer: objectives, revision, player, playerRevision };
      invalidate();
    }
    // The panels are read only at rest: during a drag a name may pass under one for a moment.
    const map = over.getMapInternal();
    if (map !== null) watch(map);
    const target = map?.getTargetElement();
    const hints = frameState?.viewHints ?? [];
    if (!(target instanceof HTMLElement) || frameState === undefined || frameState === null) return;
    const moving = (hints[ViewHint.ANIMATING] ?? 0) > 0 || (hints[ViewHint.INTERACTING] ?? 0) > 0;
    // A selected name on canvas would otherwise rebuild the whole plan mid-zoom.
    const freeze = moving && map?.get(GL_DRAWS_NAMES) === true;
    if (frozen && !freeze) lit.changed();
    frozen = freeze;
    if (moving) return;
    for (const id of litStyles.keys())
      if (!litSource.getFeatures().some((pin) => placeOf(pins, pin)?.feature.id === id))
        litStyles.delete(id);
    const [x = 0, y = 0] = frameState.viewState.center;
    const [width = 0, height = 0] = frameState.size;
    const settledPlanStale =
      plan !== undefined &&
      (plan.resolution !== frameState.viewState.resolution ||
        plan.sourceRevision !== source.getRevision());
    // With no visible names no style asks for a new plan; invalidate just once at rest.
    if (settledPlanStale) plan = undefined;
    const sameView =
      cover.centre[0] === x &&
      cover.centre[1] === y &&
      cover.size[0] === width &&
      cover.size[1] === height;
    if (!coversDirty && sameView) {
      if (settledPlanStale) {
        under.changed();
        over.changed();
        lit.changed();
      }
      return;
    }
    coversDirty = false;
    const boxes = coverBoxes(target);
    const same =
      sameView &&
      cover.boxes.length === boxes.length &&
      cover.boxes.every((box, index) => box.every((edge, at) => edge === boxes[index]?.[at]));
    if (same && !settledPlanStale) return;
    if (!same) cover = { centre: [x, y], size: [width, height], boxes };
    under.changed();
    over.changed();
    lit.changed();
  };
  over.on("prerender", ({ frameState }) => watchFrame(frameState));
  const scene: NameScene = {
    pins,
    under,
    over,
    lit,
    panels: () => {
      const map = over.getMapInternal();
      const target = map?.getTargetElement();
      if (!map || !group.getVisible() || !(target instanceof HTMLElement)) return [];
      watch(map);
      if (coversDirty) {
        cover = { ...cover, boxes: coverBoxes(target) };
        coversDirty = false;
      }
      return cover.boxes;
    },
    frame: watchFrame,
    revision: () =>
      under.getRevision() +
      over.getRevision() +
      lit.getRevision() +
      underSource.getRevision() +
      overSource.getRevision(),
    ready: (resolution) => fresh(resolution) !== undefined,
    prepare: function* (resolution) {
      yield* planGradually(resolution);
    },
  };
  for (const layer of [under, over, lit]) layer.set(NAME_SCENE, scene);
  const group = new LayerGroup({ layers: [under, over, lit] });
  group.on("change:visible", () => {
    if (!group.getVisible()) watched?.stop();
  });
  return {
    group,
    restyle,
    dispose: () => {
      watched?.stop();
      clear();
    },
  };
}

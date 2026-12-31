import type {
  FeatureId,
  FloorId,
  Interior,
  InteriorFloor,
  InteriorId,
  InteriorIndex,
  PlanLevelImage,
  WorldPosition,
} from "../data/schema.ts";
import {
  ENTRANCE_NEAREST_METRES,
  RADIANS_PER_DEGREE,
  compareStrings,
  distanceToPolygon,
  isMapped,
  pointInPolygon,
  type MappedFloor,
  type PlanePoint,
} from "./model.ts";
import { hasFloorGeometryOnly } from "./scene-geometry.ts";

// The whole plan of a place: the game cuts a cave into separately triggered pieces, one picture
// each, and draws only the piece the player stands in. Without the browser: tests load it in Node.

interface PlanEntrance {
  readonly featureId: FeatureId;
  readonly position: WorldPosition;
  // Index into `levels` of the nearest piece.
  readonly level: number;
}

// A floor of the plan: a picture level, or a floor the game has no picture of.
interface PlanStop {
  // The floor the URL names: the level's first piece, or the floor without a picture.
  readonly floor: FloorId;
  // Index into `levels`; undefined for a floor without a picture.
  readonly level: number | undefined;
}

export interface Plan {
  // The plan's first interior by ID: stable across builds and shared with the extractor.
  readonly id: InteriorId;
  readonly interiors: ReadonlyArray<Interior>;
  // Lowest first; inside a level, lowest first, so a higher piece is drawn over a lower one.
  readonly levels: ReadonlyArray<ReadonlyArray<MappedFloor>>;
  // Per level: the extractor's seamless picture of a level of several pieces, if it made one.
  readonly images: ReadonlyArray<PlanLevelImage | undefined>;
  readonly floors: ReadonlyArray<InteriorFloor>;
  // Every level and every floor without a picture, lowest first, numbered as the level picker does.
  readonly stops: ReadonlyArray<PlanStop>;
  readonly entrances: ReadonlyArray<PlanEntrance>;
}

// docs/ui.md, 6.17, The whole plan: how far apart two pieces of one cave may lie, and the fallback
// level rule for data without the extractor's levels.
const GROUP_GAP_METRES = 10;
const STACKED_SHARE = 0.5;
const STACKED_AREA_RATIO = 3;
const SAMPLES = 16;

const byHeight = (a: InteriorFloor, b: InteriorFloor): number =>
  a.minZ - b.minZ || a.maxZ - b.maxZ || compareStrings(a.id, b.id);

export function pictureStem(name: string): string {
  return name.toLowerCase().replace(/_?\d+$/, "");
}

interface Box {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

function boxOf(points: ReadonlyArray<PlanePoint>): Box {
  const xs = points.map(({ x }) => x);
  const ys = points.map(({ y }) => y);
  return {
    minX: Math.min(...xs),
    minY: Math.min(...ys),
    maxX: Math.max(...xs),
    maxY: Math.max(...ys),
  };
}

// Exported for the extractor, which measures the same pictures.
export function pictureCorners(floor: MappedFloor): ReadonlyArray<PlanePoint> {
  const yaw = floor.yaw * RADIANS_PER_DEGREE;
  const halfW = (floor.image.width * floor.metresPerPixel) / 2;
  const halfH = (floor.image.height * floor.metresPerPixel) / 2;
  return [
    [-halfW, -halfH],
    [halfW, -halfH],
    [halfW, halfH],
    [-halfW, halfH],
  ].map(([a = 0, b = 0]) => ({
    x: floor.centre.x + a * Math.cos(yaw) - b * Math.sin(yaw),
    y: floor.centre.y + a * Math.sin(yaw) + b * Math.cos(yaw),
  }));
}

const near = (a: Box, b: Box): boolean =>
  a.minX - GROUP_GAP_METRES <= b.maxX &&
  b.minX - GROUP_GAP_METRES <= a.maxX &&
  a.minY - GROUP_GAP_METRES <= b.maxY &&
  b.minY - GROUP_GAP_METRES <= a.maxY;

function polygonArea(polygon: ReadonlyArray<PlanePoint>): number {
  let twice = 0;
  polygon.forEach((corner, index) => {
    const previous = polygon.at(index - 1) ?? corner;
    twice += (previous.x + corner.x) * (previous.y - corner.y);
  });
  return Math.abs(twice / 2);
}

// The share of `inner` that lies inside `outer`, sampled on a grid.
function shareInside(inner: ReadonlyArray<PlanePoint>, outer: ReadonlyArray<PlanePoint>): number {
  const box = boxOf(inner);
  let total = 0;
  let inside = 0;
  for (let i = 0; i < SAMPLES; i += 1) {
    for (let j = 0; j < SAMPLES; j += 1) {
      const point = {
        x: box.minX + ((i + 0.5) * (box.maxX - box.minX)) / SAMPLES,
        y: box.minY + ((j + 0.5) * (box.maxY - box.minY)) / SAMPLES,
      };
      if (!pointInPolygon(inner, point)) continue;
      total += 1;
      if (pointInPolygon(outer, point)) inside += 1;
    }
  }
  return total === 0 ? 0 : inside / total;
}

// Two pieces of similar size that mostly cover each other in plan are floors above one another.
// A small piece inside a cave piece's loose trigger box is not.
export function stacked(a: InteriorFloor, b: InteriorFloor): boolean {
  const [small, large] = polygonArea(a.footprint) <= polygonArea(b.footprint) ? [a, b] : [b, a];
  const smallArea = polygonArea(small.footprint);
  return (
    smallArea > 0 &&
    polygonArea(large.footprint) / smallArea <= STACKED_AREA_RATIO &&
    shareInside(small.footprint, large.footprint) >= STACKED_SHARE
  );
}

// The extractor's levels when every piece has one; otherwise footprints stacked in plan.
function levelsOf(floors: ReadonlyArray<MappedFloor>): Plan["levels"] {
  if (floors.length > 0 && floors.every((floor) => floor.level !== undefined)) {
    const byLevel: Array<Array<MappedFloor>> = [];
    for (const floor of floors) {
      const level = floor.level ?? 0;
      byLevel[level] = [...(byLevel[level] ?? []), floor];
    }
    return byLevel.filter((members) => members.length > 0);
  }
  const levels: Array<Array<MappedFloor>> = [];
  for (const floor of floors) {
    const level = levels.find((members) => members.every((member) => !stacked(member, floor)));
    if (level === undefined) levels.push([floor]);
    else level.push(floor);
  }
  return levels;
}

// A floor without a picture goes below the first level that starts higher than it does.
function stopsOf(
  levels: Plan["levels"],
  floors: ReadonlyArray<InteriorFloor>,
): ReadonlyArray<PlanStop> {
  const pictureless = floors.filter((floor) => !isMapped(floor));
  const stops: Array<PlanStop> = [];
  levels.forEach((members, level) => {
    const bottom = Math.min(...members.map(({ minZ }) => minZ));
    while ((pictureless[0]?.minZ ?? Infinity) < bottom) {
      const floor = pictureless.shift();
      if (floor !== undefined) stops.push({ floor: floor.id, level: undefined });
    }
    const first = members[0];
    if (first !== undefined) stops.push({ floor: first.id, level });
  });
  return [...stops, ...pictureless.map((floor) => ({ floor: floor.id, level: undefined }))];
}

function distanceToFloor(floor: InteriorFloor, position: WorldPosition): number {
  const dz = Math.max(floor.minZ - position.z, position.z - floor.maxZ, 0);
  return Math.hypot(distanceToPolygon(floor.footprint, position), dz);
}

const groupable = (interior: Interior): boolean =>
  interior.kind === "entity" &&
  interior.floors.some(
    (floor) => isMapped(floor) && !hasFloorGeometryOnly(floor) && floor.name !== "",
  );

// Entity-kind pieces of one cave share their layer and picture name stem and touch in plan.
// A component-kind interior is a building whose floors are already together.
function groupInteriors(index: InteriorIndex): ReadonlyArray<ReadonlyArray<Interior>> {
  const parent = index.interiors.map((_, at) => at);
  const root = (at: number): number => {
    let current = at;
    while (parent[current] !== current) current = parent[current] ?? current;
    return current;
  };
  const keyed = new Map<string, Array<{ readonly at: number; readonly box: Box }>>();
  index.interiors.forEach((interior, at) => {
    if (!groupable(interior)) return;
    const mapped = interior.floors.filter(isMapped);
    const key = `${interior.source.depotPath}\n${pictureStem(mapped[0]?.name ?? "")}`;
    const box = boxOf(mapped.flatMap(pictureCorners));
    const members = keyed.get(key) ?? [];
    for (const other of members) {
      if (near(box, other.box)) parent[root(at)] = root(other.at);
    }
    members.push({ at, box });
    keyed.set(key, members);
  });
  const groups = new Map<number, Array<Interior>>();
  index.interiors.forEach((interior, at) => {
    const group = groups.get(root(at)) ?? [];
    group.push(interior);
    groups.set(root(at), group);
  });
  return [...groups.values()];
}

function planOf(
  pins: ReadonlyMap<FeatureId, WorldPosition>,
  interiors: ReadonlyArray<Interior>,
  images: ReadonlyMap<string, PlanLevelImage>,
): Plan {
  const floors = interiors.flatMap((interior) => interior.floors).toSorted(byHeight);
  const levels = levelsOf(floors.filter(isMapped));
  const first = interiors.toSorted((a, b) => compareStrings(a.id, b.id))[0];
  if (first === undefined) throw new Error("a plan without an interior");
  const entrances = [...pins]
    .flatMap(([featureId, position]): ReadonlyArray<PlanEntrance> => {
      const nearest = floors
        .map((floor) => ({ floor, distance: distanceToFloor(floor, position) }))
        .toSorted((a, b) => a.distance - b.distance)
        .at(0);
      if (nearest === undefined || nearest.distance > ENTRANCE_NEAREST_METRES) return [];
      const level = Math.max(
        0,
        levels.findIndex((members) => members.some((member) => member.id === nearest.floor.id)),
      );
      return [{ featureId, position, level }];
    })
    .toSorted((a, b) => compareStrings(a.featureId, b.featureId));
  return {
    id: first.id,
    interiors,
    levels,
    images: levels.map((_, level) => images.get(`${first.id}\n${level}`)),
    floors,
    stops: stopsOf(levels, floors),
    entrances,
  };
}

const plans = new WeakMap<InteriorIndex, Map<FloorId, Plan>>();

function plansByFloor(index: InteriorIndex): Map<FloorId, Plan> {
  const known = plans.get(index);
  if (known !== undefined) return known;
  const byFloor = new Map<FloorId, Plan>();
  const images = new Map(
    (index.levelImages ?? []).map((image) => [`${image.interior}\n${image.level}`, image]),
  );
  const pins = new Map<FeatureId, WorldPosition>();
  for (const entrance of index.interiors.flatMap((interior) => interior.entrances)) {
    pins.set(entrance.featureId, entrance.position);
  }
  for (const group of groupInteriors(index)) {
    if (group.length === 0) continue;
    const plan = planOf(pins, group, images);
    for (const floor of plan.floors) byFloor.set(floor.id, plan);
  }
  plans.set(index, byFloor);
  return byFloor;
}

export function findPlan(index: InteriorIndex, floor: FloorId): Plan | undefined {
  return plansByFloor(index).get(floor);
}

const lists = new WeakMap<InteriorIndex, ReadonlyArray<Plan>>();

export function plansOf(index: InteriorIndex): ReadonlyArray<Plan> {
  const known = lists.get(index);
  if (known !== undefined) return known;
  const list = [...new Set(plansByFloor(index).values())];
  lists.set(index, list);
  return list;
}

// Picture extent in world metres, all levels together; undefined for a plan without a picture.
const extents = new WeakMap<Plan, readonly [number, number, number, number] | undefined>();

export function planExtent(plan: Plan): readonly [number, number, number, number] | undefined {
  if (extents.has(plan)) return extents.get(plan);
  const pieces = plan.levels.flat();
  const box = pieces.length === 0 ? undefined : boxOf(pieces.flatMap(pictureCorners));
  const extent =
    box === undefined ? undefined : ([box.minX, box.minY, box.maxX, box.maxY] as const);
  extents.set(plan, extent);
  return extent;
}

export const isBuilding = (plan: Plan): boolean =>
  plan.interiors.some((interior) => interior.kind === "component");

// docs/ui.md, 6.17: a cave whose picture box holds this many buildings, at least one per this many
// square metres, lies under a settlement.
const SETTLEMENT_BUILDINGS = 3;
const SETTLEMENT_SQUARE_METRES = 20_000;

const holds = (extent: readonly [number, number, number, number], point: PlanePoint): boolean =>
  extent[0] <= point.x && point.x <= extent[2] && extent[1] <= point.y && point.y <= extent[3];

const settlements = new WeakMap<InteriorIndex, ReadonlySet<InteriorId>>();

// Caves under a town, such as Novigrad's sewers, are drawn only when chosen, so zooming in shows
// the streets rather than the undercity.
export function settlementCaves(index: InteriorIndex): ReadonlySet<InteriorId> {
  const known = settlements.get(index);
  if (known !== undefined) return known;
  const all = plansOf(index);
  const centres = all.flatMap((plan) => {
    const extent = isBuilding(plan) ? planExtent(plan) : undefined;
    return extent === undefined
      ? []
      : [{ x: (extent[0] + extent[2]) / 2, y: (extent[1] + extent[3]) / 2 }];
  });
  const found = new Set(
    all.flatMap((plan) => {
      const extent = isBuilding(plan) ? undefined : planExtent(plan);
      if (extent === undefined) return [];
      const inside = centres.filter((centre) => holds(extent, centre)).length;
      const area = (extent[2] - extent[0]) * (extent[3] - extent[1]);
      const dense = inside * SETTLEMENT_SQUARE_METRES >= area;
      return inside >= SETTLEMENT_BUILDINGS && dense ? [plan.id] : [];
    }),
  );
  settlements.set(index, found);
  return found;
}

// The plan under a point: one whose own picture holds it, not the empty box between a cave's spread
// pieces; the smallest box of those, so a house inside a cave's box wins; `visible` says which
// plans the current zoom draws.
export function planAt(
  plans: ReadonlyArray<Plan>,
  point: PlanePoint,
  visible: (plan: Plan) => boolean,
): Plan | undefined {
  let best: { readonly plan: Plan; readonly area: number } | undefined;
  for (const plan of plans) {
    const extent = planExtent(plan);
    if (extent === undefined || !visible(plan) || !holds(extent, point)) continue;
    if (!plan.levels.some((pieces) => pieces.some((piece) => pictureHolds(piece, point)))) continue;
    const area = (extent[2] - extent[0]) * (extent[3] - extent[1]);
    if (best === undefined || area < best.area) best = { plan, area };
  }
  return best?.plan;
}

const pictureHolds = (piece: MappedFloor, point: PlanePoint): boolean =>
  pointInPolygon(hasFloorGeometryOnly(piece) ? piece.footprint : pictureCorners(piece), point);

// A floor's stop: its own when it has no picture, else its level's.
export function stopOf(plan: Plan, floor: FloorId): number {
  const level = plan.levels.findIndex((members) => members.some((member) => member.id === floor));
  return Math.max(
    0,
    plan.stops.findIndex((stop) => stop.floor === floor || (level >= 0 && stop.level === level)),
  );
}

// A level's number counts the floors without a picture below it.
export function levelNumber(plan: Plan, level: number): number {
  const stop = plan.stops.findIndex((candidate) => candidate.level === level);
  return (stop < 0 ? level : stop) + 1;
}

// Where a floor lies against the outdoor ground; "unknown" when the data cannot tell.
type LevelPlace = "below" | "ground" | "above" | "unknown";

// docs/ui.md, 6.17, Level numbers and places: how far a floor's top may lie under the ground
// height and still be the ground floor, and the picture names of spaces that lie underground.
const GROUND_TOLERANCE_METRES = 2;
const UNDERGROUND_WORDS = new Set([
  "barrow",
  "basement",
  "burrow",
  "catacomb",
  "catacombs",
  "cave",
  "caves",
  "cavern",
  "cellar",
  "crypt",
  "dungeon",
  "grave",
  "mine",
  "pit",
  "sewer",
  "sewers",
  "tomb",
  "tunnel",
  "tunnels",
  "underground",
  "vault",
]);

// The outdoor ground height at a plan: its lowest entrance stands on it, a linked one before one
// that is only near; a building's own position is the next best. A cave's position is its lowest
// floor, which says nothing.
function groundOf(plan: Plan): number | undefined {
  const linked = plan.interiors.flatMap(({ entrances }) => entrances);
  const doors = linked.length > 0 ? linked : plan.entrances;
  if (doors.length > 0) return Math.min(...doors.map(({ position }) => position.z));
  if (isBuilding(plan)) return Math.min(...plan.interiors.map(({ position }) => position.z));
  return undefined;
}

function stopTop(plan: Plan, stop: PlanStop): number {
  const members =
    stop.level === undefined
      ? plan.floors.filter((floor) => floor.id === stop.floor)
      : (plan.levels[stop.level] ?? []);
  return Math.max(...members.map(({ maxZ }) => maxZ));
}

function placesOf(plan: Plan): ReadonlyArray<LevelPlace> {
  const ground = groundOf(plan);
  if (ground === undefined) {
    const underground = plan.floors.some(({ name }) =>
      name
        .toLowerCase()
        .split(/[^a-z]+/)
        .some((word) => UNDERGROUND_WORDS.has(word)),
    );
    return plan.stops.map(() => (underground ? "below" : "unknown"));
  }
  const sunk = plan.stops.filter(
    (stop) => stopTop(plan, stop) < ground - GROUND_TOLERANCE_METRES,
  ).length;
  // A building whose every floor lies under its position was placed by its roof, not its floor.
  const below =
    sunk === plan.stops.length && isBuilding(plan) && plan.entrances.length === 0 ? 0 : sunk;
  return plan.stops.map((_, stop) =>
    stop < below ? "below" : stop === below ? "ground" : "above",
  );
}

const places = new WeakMap<Plan, ReadonlyArray<LevelPlace>>();

function placeOf(plan: Plan, stop: number): LevelPlace {
  let known = places.get(plan);
  if (known === undefined) {
    known = placesOf(plan);
    places.set(plan, known);
  }
  return known[stop] ?? "unknown";
}

// For the map's layers, without React: the plan of an indoor pin's floor, its level (undefined for a
// floor without a picture, which the map never draws), the number the level picker gives it and
// where it lies against the ground.
export function indoorLevel(
  index: InteriorIndex,
  floor: FloorId,
):
  | {
      readonly plan: Plan;
      readonly level: number | undefined;
      readonly number: number;
      readonly place: LevelPlace;
    }
  | undefined {
  const plan = findPlan(index, floor);
  if (plan === undefined) return undefined;
  const at = plan.levels.findIndex((members) => members.some((member) => member.id === floor));
  const level = at < 0 ? undefined : at;
  const stop = stopOf(plan, floor);
  return { plan, level, number: stop + 1, place: placeOf(plan, stop) };
}

export interface IndoorAt {
  readonly plan: string;
  readonly level: number | undefined;
  readonly number: number;
  readonly place: LevelPlace;
  readonly building: boolean;
  // The game has no picture of the floor.
  readonly unpictured: boolean;
  // Per picture level, the number the level picker gives it.
  readonly levelNumbers: ReadonlyArray<number>;
}

const levelNumbersOf = new WeakMap<Plan, ReadonlyArray<number>>();

export function indoorAt(
  index: InteriorIndex | undefined,
  floor: FloorId | undefined,
): IndoorAt | undefined {
  const at = index === undefined || floor === undefined ? undefined : indoorLevel(index, floor);
  if (at === undefined) return undefined;
  let levelNumbers = levelNumbersOf.get(at.plan);
  if (levelNumbers === undefined) {
    const plan = at.plan;
    levelNumbers = plan.levels.map((_, level) => levelNumber(plan, level));
    levelNumbersOf.set(plan, levelNumbers);
  }
  return {
    plan: at.plan.id,
    level: at.level,
    number: at.number,
    place: at.place,
    building: isBuilding(at.plan),
    unpictured: at.level === undefined,
    levelNumbers,
  };
}

// The level badge says which floor a pin is on when that is not the floor drawn at its spot, and
// which way it lies from the floor drawn.
export interface LevelBadge {
  readonly number: number;
  readonly direction: "down" | "up";
}

const OUTDOOR_SHOWN: { readonly hidden: boolean; readonly badge: LevelBadge | undefined } = {
  hidden: false,
  badge: undefined,
};

// Level hiding for anything with a floor, pins or not (docs/ui.md, 6.17): on a drawn plan it shows
// only on the level drawn, and a floor without a picture, which the map never draws, shows with a
// badge pointing from the level drawn; on a plan not drawn the surface is what the map shows, so
// only a floor known to lie underground or upstairs gets a badge.
export function levelShown(
  at: IndoorAt | undefined,
  shown: ReadonlyMap<string, number>,
): { readonly hidden: boolean; readonly badge: LevelBadge | undefined } {
  if (at === undefined) return OUTDOOR_SHOWN;
  const drawn = shown.get(at.plan);
  if (drawn !== undefined && at.level === drawn) return OUTDOOR_SHOWN;
  if (drawn !== undefined) {
    const from = at.levelNumbers[drawn] ?? drawn + 1;
    return {
      hidden: at.level !== undefined,
      badge: { number: at.number, direction: at.number < from ? "down" : "up" },
    };
  }
  if (at.place === "below")
    return { hidden: false, badge: { number: at.number, direction: "down" } };
  if (at.place === "above") return { hidden: false, badge: { number: at.number, direction: "up" } };
  return OUTDOOR_SHOWN;
}

// The picture level the map draws for a floor: its own, or for a floor without a picture the
// nearest stop that has one, the lower on a tie.
export function nearestLevel(plan: Plan, floor: FloorId): number {
  const own = plan.levels.findIndex((members) => members.some((member) => member.id === floor));
  if (own >= 0) return own;
  const at = plan.stops.findIndex((stop) => stop.floor === floor);
  if (at < 0) return 0;
  const pictured = plan.stops.flatMap((stop, index) =>
    stop.level === undefined ? [] : [{ index, level: stop.level }],
  );
  const nearest = pictured.toSorted(
    (a, b) => Math.abs(a.index - at) - Math.abs(b.index - at) || a.index - b.index,
  )[0];
  return nearest?.level ?? 0;
}

// The floor to put in the URL for a level: its first piece.
export function levelFloor(plan: Plan, level: number): FloorId | undefined {
  return plan.levels[level]?.[0]?.id;
}

export function levelFloors(plan: Plan): ReadonlyArray<FloorId> {
  return plan.levels.flatMap((_, level) => levelFloor(plan, level) ?? []);
}

// docs/ui.md, 6.17, Plan names: how far from a plan's middle the place it takes its name from may lie.
export const PLAN_NAME_METRES = 150;

// The place a plan belongs to: the nearest of `places` to the middle of its picture, within reach.
export function nearestPlace<P extends { readonly position: PlanePoint }>(
  plan: Plan,
  places: ReadonlyArray<P>,
): P | undefined {
  const extent = planExtent(plan);
  if (extent === undefined) return undefined;
  const x = (extent[0] + extent[2]) / 2;
  const y = (extent[1] + extent[3]) / 2;
  let nearest: P | undefined;
  let least = PLAN_NAME_METRES;
  for (const place of places) {
    const apart = Math.hypot(place.position.x - x, place.position.y - y);
    if (apart <= least) {
      least = apart;
      nearest = place;
    }
  }
  return nearest;
}

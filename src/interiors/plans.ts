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
  distanceToPolygon,
  isMapped,
  pointInPolygon,
  type MappedFloor,
  type PlanePoint,
} from "./model.ts";

// The whole plan of a place: the game cuts a cave into separately triggered pieces, one picture
// each, and draws only the piece the player stands in. Without the browser: tests load it in Node.

export interface PlanEntrance {
  readonly featureId: FeatureId;
  readonly position: WorldPosition;
  // Index into `levels` of the nearest piece.
  readonly level: number;
}

// A choice in the dialog: a picture level, or a floor the game has no picture of.
export interface PlanStop {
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
  // Every level and every floor without a picture, lowest first: the dialog's choices.
  readonly stops: ReadonlyArray<PlanStop>;
  readonly entrances: ReadonlyArray<PlanEntrance>;
}

// docs/ui.md, 6.10: how far apart two pieces of one cave may lie, and the fallback level rule
// for data without the extractor's levels.
const GROUP_GAP_METRES = 10;
const STACKED_SHARE = 0.5;
const STACKED_AREA_RATIO = 3;
const SAMPLES = 16;

const compareStrings = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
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
function levelsOf(floors: ReadonlyArray<MappedFloor>): ReadonlyArray<ReadonlyArray<MappedFloor>> {
  if (floors.length > 0 && floors.every((floor) => floor.level !== undefined)) {
    const byLevel: Array<Array<MappedFloor>> = [];
    for (const floor of floors.toSorted(byHeight)) {
      const level = floor.level ?? 0;
      byLevel[level] = [...(byLevel[level] ?? []), floor];
    }
    return byLevel.filter((members) => members.length > 0);
  }
  const levels: Array<Array<MappedFloor>> = [];
  for (const floor of floors.toSorted(byHeight)) {
    const level = levels.find((members) => members.every((member) => !stacked(member, floor)));
    if (level === undefined) levels.push([floor]);
    else level.push(floor);
  }
  return levels;
}

// A floor without a picture goes below the first level that starts higher than it does.
function stopsOf(
  levels: ReadonlyArray<ReadonlyArray<MappedFloor>>,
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
  interior.floors.some((floor) => isMapped(floor) && floor.name !== "");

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
  index: InteriorIndex,
  interiors: ReadonlyArray<Interior>,
  images: ReadonlyMap<string, PlanLevelImage>,
): Plan {
  const floors = interiors.flatMap((interior) => interior.floors).toSorted(byHeight);
  const levels = levelsOf(floors.filter(isMapped));
  const first = interiors.toSorted((a, b) => compareStrings(a.id, b.id))[0];
  if (first === undefined) throw new Error("a plan without an interior");
  const pins = new Map<FeatureId, WorldPosition>();
  for (const entrance of index.interiors.flatMap((interior) => interior.entrances)) {
    pins.set(entrance.featureId, entrance.position);
  }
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
  for (const group of groupInteriors(index)) {
    if (group.length === 0) continue;
    const plan = planOf(index, group, images);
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

// The plan in focus is the one under the view's centre: `kept` when it is there, else the smallest,
// so a house inside a cave's box wins; `visible` says which plans the current zoom draws.
export function planAt(
  plans: ReadonlyArray<Plan>,
  point: PlanePoint,
  visible: (plan: Plan) => boolean,
  kept?: Plan,
): Plan | undefined {
  const keptExtent = kept === undefined ? undefined : planExtent(kept);
  if (kept !== undefined && keptExtent !== undefined && visible(kept) && holds(keptExtent, point)) {
    return kept;
  }
  let best: { readonly plan: Plan; readonly area: number } | undefined;
  for (const plan of plans) {
    const extent = planExtent(plan);
    if (extent === undefined || !visible(plan) || !holds(extent, point)) continue;
    const area = (extent[2] - extent[0]) * (extent[3] - extent[1]);
    if (best === undefined || area < best.area) best = { plan, area };
  }
  return best?.plan;
}

export function levelOfFloor(plan: Plan, floor: FloorId): number {
  return Math.max(
    0,
    plan.levels.findIndex((members) => members.some((member) => member.id === floor)),
  );
}

// The dialog's choice for a floor: its own when it has no picture, else its level's.
export function stopOf(plan: Plan, floor: FloorId): number {
  const level = plan.levels.findIndex((members) => members.some((member) => member.id === floor));
  return Math.max(
    0,
    plan.stops.findIndex((stop) => stop.floor === floor || (level >= 0 && stop.level === level)),
  );
}

// A level's number counts the floors without a picture below it, as the dialog's choices do.
export function levelNumber(plan: Plan, level: number): number {
  const stop = plan.stops.findIndex((candidate) => candidate.level === level);
  return (stop < 0 ? level : stop) + 1;
}

// For the map's layers, without React: the plan of an indoor pin's floor, its level (undefined for a
// floor without a picture, which the map never draws) and the number the level picker gives it.
export function indoorLevel(
  index: InteriorIndex,
  floor: FloorId,
):
  | { readonly plan: Plan; readonly level: number | undefined; readonly number: number }
  | undefined {
  const plan = findPlan(index, floor);
  if (plan === undefined) return undefined;
  const at = plan.levels.findIndex((members) => members.some((member) => member.id === floor));
  const level = at < 0 ? undefined : at;
  return { plan, level, number: stopOf(plan, floor) + 1 };
}

export interface IndoorAt {
  readonly plan: string;
  readonly level: number | undefined;
  readonly number: number;
}

export function indoorAt(
  index: InteriorIndex | undefined,
  floor: FloorId | undefined,
): IndoorAt | undefined {
  const at = index === undefined || floor === undefined ? undefined : indoorLevel(index, floor);
  return at === undefined ? undefined : { plan: at.plan.id, level: at.level, number: at.number };
}

// Level hiding for anything with a floor, pins or not: on a drawn plan it shows only on the level
// drawn; on a plan not drawn, or a floor the map never draws, it shows with its level's number.
export function levelShown(
  at: IndoorAt | undefined,
  shown: ReadonlyMap<string, number>,
): { readonly hidden: boolean; readonly badge: number | undefined } {
  if (at === undefined) return { hidden: false, badge: undefined };
  const drawn = shown.get(at.plan);
  if (drawn !== undefined && at.level === drawn) return { hidden: false, badge: undefined };
  return { hidden: drawn !== undefined && at.level !== undefined, badge: at.number };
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

export interface PlacedPiece {
  readonly floor: MappedFloor;
  // Picture pixels in the plan's frame, the piece's top left corner before its rotation.
  readonly left: number;
  readonly top: number;
  // Degrees clockwise on screen.
  readonly rotate: number;
}

export interface PlanLayout {
  // Degrees: the first piece's yaw, which the frame turns with.
  readonly yaw: number;
  readonly width: number;
  readonly height: number;
  readonly pieces: ReadonlyArray<PlacedPiece>;
  readonly toPixel: (point: PlanePoint) => { readonly u: number; readonly v: number };
}

// The frame turns with the first piece, so a building's pictures stay upright as in the game;
// a cave's pieces all have yaw 0 and the frame is north up.
export function layoutPlan(pieces: ReadonlyArray<MappedFloor>): PlanLayout | undefined {
  const first = pieces[0];
  if (first === undefined) return undefined;
  const yaw = first.yaw * RADIANS_PER_DEGREE;
  const mpp = first.metresPerPixel;
  const frame = ({ x, y }: PlanePoint) => ({
    u: (x * Math.cos(yaw) + y * Math.sin(yaw)) / mpp,
    v: -(-x * Math.sin(yaw) + y * Math.cos(yaw)) / mpp,
  });
  const corners = pieces.flatMap(pictureCorners).map(frame);
  const minU = Math.min(...corners.map(({ u }) => u));
  const minV = Math.min(...corners.map(({ v }) => v));
  const toPixel = (point: PlanePoint) => {
    const { u, v } = frame(point);
    return { u: u - minU, v: v - minV };
  };
  return {
    yaw: first.yaw,
    width: Math.ceil(Math.max(...corners.map(({ u }) => u)) - minU),
    height: Math.ceil(Math.max(...corners.map(({ v }) => v)) - minV),
    pieces: pieces.map((floor) => {
      const { u, v } = toPixel(floor.centre);
      return {
        floor,
        left: u - floor.image.width / 2,
        top: v - floor.image.height / 2,
        rotate: first.yaw - floor.yaw,
      };
    }),
    toPixel,
  };
}

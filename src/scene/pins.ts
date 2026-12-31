import i18next from "i18next";
import Feature, { type FeatureLike } from "ol/Feature";
import type { Coordinate } from "ol/coordinate";
import Circle from "ol/geom/Circle";
import Point from "ol/geom/Point";
import Polygon from "ol/geom/Polygon";
import ImageState from "ol/ImageState";
import type BaseLayer from "ol/layer/Base";
import VectorLayer from "ol/layer/Vector";
import type OlMap from "ol/Map";
import type { Pixel } from "ol/pixel";
import { toContext } from "ol/render";
import type CanvasImmediateRenderer from "ol/render/canvas/Immediate";
import type VectorSource from "ol/source/Vector";
import type ImageStyle from "ol/style/Image";
import type Style from "ol/style/Style";
import type { SceneProjection } from "../map/atlas-ol-map.ts";
import { coverBoxes } from "../map/covers.ts";
import {
  clusterFeatures,
  hoverStyles,
  isFastTravel,
  layerBadgeVersion,
  layerDrawsNames,
  layerHovered,
  layerLevelOf,
  layerLookVersion,
  pinInkBox,
  placeLabelStyle,
  placeOf,
  placeRanks,
  sceneCluster,
  sceneFloor,
  sceneHeight,
  scenePins,
  type IndoorPins,
  type ScenePins,
  withinRestingSprite,
  yieldsToName,
} from "../map/features.ts";
import { OBJECTIVE_OVERLAY, PIN_OVERLAY } from "../map/layer-order.ts";
import { canvasArtEpoch, pinArtEpoch } from "../map/pin-art.ts";
import { GLOW_ROOM } from "../map/pin-symbols.ts";
import {
  createNameMatcher,
  eligible,
  MAX_RESOLUTION,
  NAME_SCENE,
  type NameScene,
  type Place,
  priority,
  SIDES,
} from "../map/place-labels.ts";
import { imageBox, LABEL_ROOM, type LabelSide, type RestingBox } from "../map/symbols.ts";
import { readMapTokens, type MapTokens } from "../map/tokens.ts";
import { markLookRevision, markParts, startPinStyle } from "../quests/objective-layer.ts";
import { PLAYER_OVERLAY, playerBox } from "../saves/player-layer.ts";
import { type Frame, LENS, project, seen } from "./camera.ts";
import type { Dungeon } from "./dungeon.ts";
import type { CreatureLayer, CreaturePin } from "./creatures.ts";

type Layer = VectorLayer<VectorSource>;

interface Group {
  readonly cluster: Feature;
  readonly pins: ReadonlyArray<Feature<Point>>;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly chosen: boolean;
  readonly isBadge: boolean;
}
interface Grouped {
  readonly key: string;
  readonly ground: number;
  readonly groups: ReadonlyArray<Group>;
}
interface SurfaceCache {
  readonly xs: Float64Array;
  readonly ys: Float64Array;
  readonly ground: number;
  readonly floor: Dungeon | undefined;
  readonly zs: Float64Array;
}
interface FloorCache {
  readonly pins: ReadonlyArray<Feature<Point>>;
  readonly floor: Dungeon;
  readonly levelOf: IndoorPins["levelOf"];
  readonly indices: Int32Array;
}
interface AtlasSlot {
  readonly page: HTMLCanvasElement;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}
interface CompositeSprite {
  readonly page: HTMLCanvasElement;
  readonly sx: number;
  readonly sy: number;
  readonly w: number;
  readonly h: number;
  readonly dx: number;
  readonly dy: number;
}
interface SpriteStack {
  ready: boolean;
  composite: CompositeSprite | undefined;
  single: ResolvedSprite | undefined;
}
interface CachedPinStyle extends SpriteStack {
  ink?: RestingBox;
  readonly styles: ReadonlyArray<Style>;
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}
interface PinStyleCache {
  look: number;
  badge: number;
  language: string | undefined;
  hovered: FeatureLike | undefined;
  entries: WeakMap<FeatureLike, CachedPinStyle>;
  shared: WeakMap<Style | ReadonlyArray<Style>, CachedPinStyle>;
}
interface LabelCacheEntry {
  readonly side: LabelSide;
  readonly style: Style;
  readonly box: RestingBox | undefined;
  sprite: ResolvedSprite | undefined;
}
interface LabelCache {
  look: number;
  badge: number;
  language: string | undefined;
  entries: WeakMap<FeatureLike, Partial<Record<LabelSide, LabelCacheEntry>>>;
}
interface MarkCacheEntry extends SpriteStack {
  readonly shapeStyle: Style | undefined;
  readonly spriteStyles: ReadonlyArray<Style>;
  readonly startMinX: number;
  readonly startMinY: number;
  readonly startMaxX: number;
  readonly startMaxY: number;
}
interface MarkStyleCache {
  revision: string;
  hideTypeMark: boolean;
  language: string | undefined;
  entries: WeakMap<FeatureLike, MarkCacheEntry>;
}
interface MarkSurface {
  readonly ground: number;
  readonly floor: Dungeon | undefined;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}
interface AreaSurface {
  readonly ground: number;
  readonly floor: Dungeon | undefined;
  readonly cx: number;
  readonly cy: number;
  readonly radius: number;
  readonly xs: Float64Array;
  readonly ys: Float64Array;
  readonly zs: Float64Array;
}
interface ResolvedSprite {
  readonly image: ImageStyle;
  readonly img: CanvasImageSource;
  readonly ox: number;
  readonly oy: number;
  readonly sw: number;
  readonly sh: number;
  readonly dx: number;
  readonly dy: number;
  readonly dw: number;
  readonly dh: number;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly sx: number;
  readonly sy: number;
  readonly opacity: number;
  // A sub-sprite may need packing later. A failed allocation stays on the direct drawing path.
  readonly slot: AtlasSlot | null | undefined;
}
interface Item {
  readonly index: number;
  pinStyle: CachedPinStyle | undefined;
  markStyle: MarkCacheEntry | undefined;
  layer: Layer;
  feature: FeatureLike;
  x: number;
  y: number;
  depth: number;
  order: number;
  // CSS px from the pin down to its spot.
  lift: number;
  isBadge: boolean;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}
interface LayerPool {
  readonly items: Array<Item>;
  readonly sorted: Array<Item>;
}
interface RankedName {
  item: Item;
  place: Place;
  hub: boolean;
  rank: number;
}

interface AtlasPage {
  readonly canvas: HTMLCanvasElement;
  readonly context: CanvasRenderingContext2D;
  x: number;
  y: number;
  shelfHeight: number;
}
interface CanvasWatch {
  readonly canvas: WeakRef<HTMLCanvasElement>;
  copied: number;
  readonly repaint: () => void;
}

interface LayerPlan {
  readonly layer: Layer;
  readonly overlay: unknown;
  readonly items: ReadonlyArray<Item>;
}
interface DrawnLabel {
  entry: LabelCacheEntry;
  active: boolean;
  x: number;
  y: number;
}

const intersects = (
  left: number,
  top: number,
  right: number,
  bottom: number,
  box: RestingBox,
  x = 0,
  y = 0,
): boolean => left < x + box[2] && right > x + box[0] && top < y + box[3] && bottom > y + box[1];

// Shelf-packed 2D canvas atlas so SVGs and per-label/per-count canvases blit from one texture.
const ATLAS_PAGE_SIZE = 1024;
const MAX_ATLAS_PAGES = 8;

class SpriteAtlas {
  #pages: Array<AtlasPage> = [];
  #imageSlots = new WeakMap<object, Map<string, AtlasSlot>>();
  #composites = new WeakMap<ReadonlyArray<Style>, CompositeSprite>();
  #watches: Array<CanvasWatch> = [];
  #epoch = pinArtEpoch();

  reset(): void {
    this.#pages = [];
    this.#imageSlots = new WeakMap();
    this.#composites = new WeakMap();
    this.#watches = [];
    this.#epoch = pinArtEpoch();
  }

  refresh(): void {
    const epoch = pinArtEpoch();
    if (epoch === this.#epoch) return;
    this.#epoch = epoch;
    let write = 0;
    for (let i = 0; i < this.#watches.length; i++) {
      const watch = this.#watches[i]!;
      const canvas = watch.canvas.deref();
      if (canvas === undefined) continue;
      if (canvasArtEpoch(canvas) > watch.copied) {
        watch.repaint();
        watch.copied = epoch;
      }
      this.#watches[write++] = watch;
    }
    this.#watches.length = write;
  }

  #allocate(
    w: number,
    h: number,
  ): { readonly page: AtlasPage; readonly slot: AtlasSlot } | undefined {
    if (w <= 0 || h <= 0 || w > ATLAS_PAGE_SIZE - 2 || h > ATLAS_PAGE_SIZE - 2) return undefined;
    for (let i = 0; i < this.#pages.length; i++) {
      const page = this.#pages[i]!;
      const placed = this.#placeOn(page, w, h);
      if (placed !== undefined) return { page, slot: placed };
    }
    if (this.#pages.length >= MAX_ATLAS_PAGES) return undefined;
    const canvas = document.createElement("canvas");
    canvas.width = ATLAS_PAGE_SIZE;
    canvas.height = ATLAS_PAGE_SIZE;
    const context = canvas.getContext("2d");
    if (context === null) return undefined;
    const page: AtlasPage = { canvas, context, x: 1, y: 1, shelfHeight: 0 };
    this.#pages.push(page);
    const placed = this.#placeOn(page, w, h);
    return placed === undefined ? undefined : { page, slot: placed };
  }

  #placeOn(page: AtlasPage, w: number, h: number): AtlasSlot | undefined {
    const wrap = page.x + w + 1 > ATLAS_PAGE_SIZE;
    const x = wrap ? 1 : page.x;
    const y = wrap ? page.y + page.shelfHeight + 1 : page.y;
    if (y + h + 1 > ATLAS_PAGE_SIZE) return undefined;
    page.x = x + w + 1;
    page.y = y;
    page.shelfHeight = wrap ? h : Math.max(page.shelfHeight, h);
    return { page: page.canvas, x, y, w, h };
  }

  slotForImage(
    img: CanvasImageSource,
    ox: number,
    oy: number,
    sw: number,
    sh: number,
    dw: number,
    dh: number,
  ): AtlasSlot | undefined {
    const w = Math.max(1, Math.ceil(dw));
    const h = Math.max(1, Math.ceil(dh));
    const key = `${ox},${oy},${sw},${sh}|${dw}x${dh}`;
    let byKey = this.#imageSlots.get(img);
    const existing = byKey?.get(key);
    if (existing !== undefined) return existing;
    const allocated = this.#allocate(w, h);
    if (allocated === undefined) return undefined;
    const { page, slot } = allocated;
    const paint = () => {
      page.context.clearRect(slot.x, slot.y, slot.w, slot.h);
      page.context.drawImage(img, ox, oy, sw, sh, slot.x, slot.y, dw, dh);
    };
    paint();
    if (byKey === undefined) {
      byKey = new Map();
      this.#imageSlots.set(img, byKey);
    }
    byKey.set(key, slot);
    this.#watch(img, paint);
    return slot;
  }

  #watch(img: CanvasImageSource, repaint: () => void): void {
    if (img instanceof HTMLCanvasElement)
      this.#watches.push({ canvas: new WeakRef(img), copied: this.#epoch, repaint });
  }

  slotForComposite(
    styles: ReadonlyArray<Style>,
    sprites: ReadonlyArray<ResolvedSprite>,
  ): CompositeSprite | undefined {
    const existing = this.#composites.get(styles);
    if (existing !== undefined) return existing;
    let minDx = Infinity;
    let minDy = Infinity;
    let maxDx = -Infinity;
    let maxDy = -Infinity;
    for (let i = 0; i < sprites.length; i++) {
      const s = sprites[i]!;
      if (s.dx < minDx) minDx = s.dx;
      if (s.dy < minDy) minDy = s.dy;
      if (s.dx + s.dw > maxDx) maxDx = s.dx + s.dw;
      if (s.dy + s.dh > maxDy) maxDy = s.dy + s.dh;
    }
    const dx = Math.floor(minDx);
    const dy = Math.floor(minDy);
    const w = Math.max(1, Math.ceil(maxDx) - dx);
    const h = Math.max(1, Math.ceil(maxDy) - dy);
    const allocated = this.#allocate(w, h);
    if (allocated === undefined) return undefined;
    const { page, slot } = allocated;
    const captured = sprites.slice();
    const paint = () => {
      const ctx = page.context;
      ctx.clearRect(slot.x, slot.y, slot.w, slot.h);
      for (let i = 0; i < captured.length; i++) {
        const s = captured[i]!;
        if (s.opacity !== 1) ctx.globalAlpha = s.opacity;
        ctx.drawImage(
          s.img,
          s.ox,
          s.oy,
          s.sw,
          s.sh,
          slot.x + s.dx - dx,
          slot.y + s.dy - dy,
          s.dw,
          s.dh,
        );
        if (s.opacity !== 1) ctx.globalAlpha = 1;
      }
    };
    paint();
    const composite: CompositeSprite = {
      page: slot.page,
      sx: slot.x,
      sy: slot.y,
      w: slot.w,
      h: slot.h,
      dx,
      dy,
    };
    this.#composites.set(styles, composite);
    for (let i = 0; i < captured.length; i++) this.#watch(captured[i]!.img, paint);
    return composite;
  }
}

// How far a pin stands over its spot, in CSS px, so a wall does not hide which house it marks.
const LIFT = 16;
const HIT_TOLERANCE = 4;
const HIT_PAD = GLOW_ROOM + HIT_TOLERANCE + 4;
const BADGE_REACH = 26;
const BADGE_REACH_SQ = BADGE_REACH * BADGE_REACH;
// Room past the screen's edge in which pins still group, so a short pan shows complete groups.
const MARGIN = 120;
// Includes the wings and height of the largest packed bodies, measured from the feet.
const CREATURE_RADIUS = 11;
// Pins at one spot of the screen but this many times farther apart are not one group.
const DEPTH_RATIO = 1.35;
const INV_DEPTH_RATIO = 1 / DEPTH_RATIO;
const RING = 64;
const RING_COS = Float64Array.from({ length: RING + 1 }, (_, step) =>
  Math.cos((2 * Math.PI * step) / RING),
);
const RING_SIN = Float64Array.from({ length: RING + 1 }, (_, step) =>
  Math.sin((2 * Math.PI * step) / RING),
);
// Mirrors MARK_STEP in quests/objective-layer.ts so markParts is invalidated across the same boundary.
const MARK_STEP = 1.01;
const MAX_GRID_CELLS = 262_144;
const HIT_CELL = 64;
const INV_HIT_CELL = 1 / HIT_CELL;
const OFF_SCREEN: Pixel = [-1e5, -1e5];

const farthest = (frame: Frame): number => Math.max(1200, frame.distance * 6);
const liftOf = (frame: Frame): number => LIFT * Math.min(1, 2 * frame.up[2]);
const within = ([left, top, right, bottom]: RestingBox, dx: number, dy: number): boolean =>
  dx >= left - HIT_TOLERANCE &&
  dx <= right + HIT_TOLERANCE &&
  dy >= top - HIT_TOLERANCE &&
  dy <= bottom + HIT_TOLERANCE;

function sameFrame(a: Frame, b: Frame | undefined): boolean {
  return (
    b !== undefined &&
    a.x === b.x &&
    a.y === b.y &&
    a.z === b.z &&
    a.distance === b.distance &&
    a.width === b.width &&
    a.height === b.height &&
    a.right[0] === b.right[0] &&
    a.right[1] === b.right[1] &&
    a.right[2] === b.right[2] &&
    a.up[0] === b.up[0] &&
    a.up[1] === b.up[1] &&
    a.up[2] === b.up[2] &&
    a.forward[0] === b.forward[0] &&
    a.forward[1] === b.forward[1] &&
    a.forward[2] === b.forward[2]
  );
}

function cssColour(color: unknown): string | undefined {
  if (typeof color === "string") return color;
  if (Array.isArray(color))
    return `rgba(${color[0] ?? 0},${color[1] ?? 0},${color[2] ?? 0},${color[3] ?? 1})`;
  return undefined;
}

function grownCapacity(current: number, size: number): number {
  let next = Math.max(64, current);
  while (next < size) next *= 2;
  return next;
}

function sortIndices(values: Int32Array, count: number): void {
  if (count <= 1) return;
  if (count <= 12) {
    for (let i = 1; i < count; i++) {
      const value = values[i]!;
      let j = i - 1;
      while (j >= 0 && values[j]! > value) {
        values[j + 1] = values[j]!;
        j--;
      }
      values[j + 1] = value;
    }
    return;
  }
  values.subarray(0, count).sort();
}

const byOrderDesc = (one: Item, other: Item): number =>
  other.order - one.order || one.index - other.index;
const byRankDesc = (one: RankedName, other: RankedName): number =>
  other.rank - one.rank ||
  priority(one.place) - priority(other.place) ||
  one.place.feature.id.localeCompare(other.place.feature.id);

// A pan usually preserves the last depth order. Equal depths always use source order.
function drawOrder({ items, sorted }: LayerPool, count: number): ReadonlyArray<Item> {
  if (sorted.length !== count) {
    for (let i = 0; i < count; i++) sorted[i] = items[i]!;
    sorted.length = count;
  }
  for (let i = 1; i < count; i++) {
    if (byOrderDesc(sorted[i - 1]!, sorted[i]!) > 0) {
      sorted.sort(byOrderDesc);
      break;
    }
  }
  return sorted;
}

// The atlas's own pin layers, looks and filters, drawn where the 3D camera sees them.
export class PinOverlay {
  readonly creatures: CreaturePin[] = [];
  locateCreature: CreatureLayer["locate"] | undefined;
  readonly #map: OlMap;
  readonly #canvas: HTMLCanvasElement;
  readonly #context: CanvasRenderingContext2D;
  readonly #surface: (x: number, y: number) => number;
  readonly #terrain: (x: number, y: number) => number;
  readonly #tokens: MapTokens;
  readonly #grouped = new Map<BaseLayer, Grouped>();
  readonly #surfaces = new WeakMap<BaseLayer, SurfaceCache>();
  readonly #floorIndices = new WeakMap<BaseLayer, FloorCache>();
  #pinStyles = new WeakMap<BaseLayer, PinStyleCache>();
  #labelCache = new WeakMap<BaseLayer, LabelCache>();
  #markStyles = new WeakMap<BaseLayer, MarkStyleCache>();
  readonly #markSurfaces = new WeakMap<FeatureLike, MarkSurface>();
  readonly #areaSurfaces = new WeakMap<Circle, AreaSurface>();
  readonly #waiting = new WeakSet<object>();
  readonly #kept = new Map<Feature<Point>, Group>();
  readonly #atlas = new SpriteAtlas();
  #layerPools = new WeakMap<BaseLayer, LayerPool>();
  #sprites = new WeakMap<Style, ResolvedSprite>();
  #spriteRatio = 0;
  #spriteLanguage: string | undefined;
  #groupedFrame: Frame | undefined;
  #frame: Frame | undefined;
  #pinItems: Array<Item> = [];
  #markItems: Array<Item> = [];
  #namedItems: Array<Item> = [];
  #nameFeatures: Array<FeatureLike> = [];
  #nameL = new Float64Array(64);
  #nameT = new Float64Array(64);
  #nameR = new Float64Array(64);
  #nameB = new Float64Array(64);
  #nameCount = 0;
  readonly #matcher = createNameMatcher();
  #shownNames = new Map<FeatureLike, LabelSide>();
  #suppressed: ReadonlySet<string> = new Set();
  #panels: ReadonlyArray<RestingBox> = [];
  #rankedNames: Array<RankedName> = [];
  #drawnLabels: Array<DrawnLabel> = [];
  // Bumped when finer ground arrives, which moves the pins on it.
  #ground = 0;
  #floor: Dungeon | undefined;
  #floorEntrances: ReadonlySet<string | number> | undefined;

  // Reusable typed scratch buffers so #group, #marks and #paintLayer allocate nothing per frame.
  #freeAt = new Int32Array(0);
  #freeX = new Float64Array(0);
  #freeY = new Float64Array(0);
  #freeZ = new Float64Array(0);
  #freeDepth = new Float64Array(0);
  #freeCol = new Int32Array(0);
  #freeRow = new Int32Array(0);
  #cellNext = new Int32Array(0);
  #taken = new Uint8Array(0);
  #members = new Int32Array(0);
  #cellHead = new Int32Array(0);
  #touchedCells = new Int32Array(0);
  #badgeX = new Float64Array(0);
  #badgeY = new Float64Array(0);
  #drawPx = new Int32Array(0);
  #drawPy = new Int32Array(0);
  #drawAlpha = new Float64Array(0);
  #drawLift = new Int32Array(0);
  #drawIndices = new Int32Array(0);
  #scratchSprites: Array<ResolvedSprite> = [];
  #areaScreenX = new Float64Array(RING + 1);
  #areaScreenY = new Float64Array(RING + 1);
  // Lazy hit-test grid built only on repeated pinAt queries against the same drawn frame.
  #pinHitCalls = 0;
  #pinHitBuilt = false;
  #pinHitHead = new Int32Array(0);
  #pinHitNext = new Int32Array(0);
  #pinHitTouched = new Int32Array(0);
  #pinHitTouchedCount = 0;
  #pinHitCols = 0;
  #pinHitRows = 0;
  #pinHitMinCol = 0;
  #pinHitMinRow = 0;
  #pinHitReachCells = 1;
  #pinHitOverflow: Array<number> = [];

  setDungeon(floor: Dungeon | undefined): void {
    this.#floor = floor;
    this.#floorEntrances =
      floor === undefined
        ? undefined
        : new Set(
            floor.plan.entrances
              .filter((entrance) => entrance.level === floor.level)
              .map((entrance) => entrance.featureId),
          );
    this.#grouped.clear();
    this.#groupedFrame = undefined;
  }

  constructor(
    map: OlMap,
    canvas: HTMLCanvasElement,
    surface: (x: number, y: number) => number,
    terrain = surface,
  ) {
    const context = canvas.getContext("2d");
    if (context === null) throw new Error("no 2D context for the pins");
    this.#map = map;
    this.#canvas = canvas;
    this.#context = context;
    this.#surface = surface;
    this.#terrain = terrain;
    this.#tokens = readMapTokens(document.documentElement);
  }

  groundChanged(): void {
    this.#ground++;
  }

  readonly pixelOf = (coordinate: Coordinate): Pixel => {
    const frame = this.#frame;
    const [x = 0, y = 0] = coordinate;
    const at = frame === undefined ? undefined : project(frame, x, y, this.#surface(x, y));
    return at === undefined || frame === undefined ? OFF_SCREEN : [at.x, at.y - liftOf(frame)];
  };

  #resetPinHitGrid(): void {
    this.#pinHitCalls = 0;
    if (!this.#pinHitBuilt) return;
    const head = this.#pinHitHead;
    const touched = this.#pinHitTouched;
    for (let i = 0; i < this.#pinHitTouchedCount; i++) head[touched[i]!] = -1;
    this.#pinHitTouchedCount = 0;
    this.#pinHitOverflow.length = 0;
    this.#pinHitBuilt = false;
  }

  #buildPinHitGrid(): void {
    const items = this.#pinItems;
    const count = items.length;
    const frame = this.#frame;
    if (frame === undefined || count === 0) return;
    const minCol = Math.floor(-MARGIN * INV_HIT_CELL);
    const maxCol = Math.floor((frame.width + MARGIN) * INV_HIT_CELL);
    const minRow = Math.floor(-MARGIN * INV_HIT_CELL);
    const maxRow = Math.floor((frame.height + MARGIN) * INV_HIT_CELL);
    const cols = maxCol - minCol + 1;
    const rows = maxRow - minRow + 1;
    const cellCount = cols * rows;
    if (cellCount <= 0 || cellCount > MAX_GRID_CELLS) return;
    if (this.#pinHitHead.length < cellCount) {
      this.#pinHitHead = new Int32Array(cellCount);
      this.#pinHitHead.fill(-1);
    }
    if (this.#pinHitNext.length < count) {
      const next = grownCapacity(this.#pinHitNext.length, count);
      this.#pinHitNext = new Int32Array(next);
      this.#pinHitTouched = new Int32Array(next);
    }
    const head = this.#pinHitHead;
    const next = this.#pinHitNext;
    const touched = this.#pinHitTouched;
    const overflow = this.#pinHitOverflow;
    overflow.length = 0;
    let touchedCount = 0;
    let maxReach = HIT_CELL;
    for (let i = 0; i < count; i++) {
      const item = items[i]!;
      const reach = Math.max(-item.minX, item.maxX, -item.minY, item.maxY);
      if (!Number.isFinite(reach) || reach > HIT_CELL * 4) {
        overflow.push(i);
        continue;
      }
      if (reach > maxReach) maxReach = reach;
      const col = Math.floor(item.x * INV_HIT_CELL);
      const row = Math.floor(item.y * INV_HIT_CELL);
      if (col < minCol || col > maxCol || row < minRow || row > maxRow) {
        overflow.push(i);
        continue;
      }
      const slot = col - minCol + (row - minRow) * cols;
      const prev = head[slot]!;
      if (prev === -1) touched[touchedCount++] = slot;
      next[i] = prev;
      head[slot] = i;
    }
    this.#pinHitCols = cols;
    this.#pinHitRows = rows;
    this.#pinHitMinCol = minCol;
    this.#pinHitMinRow = minRow;
    this.#pinHitReachCells = Math.ceil(maxReach * INV_HIT_CELL);
    this.#pinHitTouchedCount = touchedCount;
    this.#pinHitBuilt = true;
  }

  readonly pinAt: SceneProjection["pinAt"] = ([px = 0, py = 0]) => {
    const items = this.#pinItems;
    const count = items.length;
    if (count === 0) return undefined;
    if (!this.#pinHitBuilt && count > 64 && ++this.#pinHitCalls >= 2) this.#buildPinHitGrid();
    let nearest: Item | undefined;
    let nearestIdx = -1;
    let leastSq = Infinity;
    if (this.#pinHitBuilt) {
      const cols = this.#pinHitCols;
      const rows = this.#pinHitRows;
      const minCol = this.#pinHitMinCol;
      const minRow = this.#pinHitMinRow;
      const reach = this.#pinHitReachCells;
      const col = Math.floor(px * INV_HIT_CELL);
      const row = Math.floor(py * INV_HIT_CELL);
      const c0 = Math.max(0, col - reach - minCol);
      const c1 = Math.min(cols - 1, col + reach - minCol);
      const r0 = Math.max(0, row - reach - minRow);
      const r1 = Math.min(rows - 1, row + reach - minRow);
      const head = this.#pinHitHead;
      const next = this.#pinHitNext;
      for (let r = r0; r <= r1; r++) {
        const rowBase = r * cols;
        for (let c = c0; c <= c1; c++) {
          let idx = head[rowBase + c]!;
          while (idx !== -1) {
            const item = items[idx]!;
            const dx = px - item.x;
            if (dx >= item.minX && dx <= item.maxX) {
              const dy = py - item.y;
              if (dy >= item.minY && dy <= item.maxY) {
                const distSq = dx * dx + dy * dy;
                // Preserve draw-order tie-breaking: higher index is drawn on top.
                if (
                  (distSq < leastSq || (distSq === leastSq && idx > nearestIdx)) &&
                  withinRestingSprite(item.layer, item.feature, dx, dy, HIT_TOLERANCE)
                ) {
                  nearest = item;
                  nearestIdx = idx;
                  leastSq = distSq;
                }
              }
            }
            idx = next[idx]!;
          }
        }
      }
      const overflow = this.#pinHitOverflow;
      for (let o = 0; o < overflow.length; o++) {
        const idx = overflow[o]!;
        const item = items[idx]!;
        const dx = px - item.x;
        if (dx < item.minX || dx > item.maxX) continue;
        const dy = py - item.y;
        if (dy < item.minY || dy > item.maxY) continue;
        const distSq = dx * dx + dy * dy;
        if (
          (distSq < leastSq || (distSq === leastSq && idx > nearestIdx)) &&
          withinRestingSprite(item.layer, item.feature, dx, dy, HIT_TOLERANCE)
        ) {
          nearest = item;
          nearestIdx = idx;
          leastSq = distSq;
        }
      }
      return nearest === undefined ? undefined : { pin: nearest.feature, layer: nearest.layer };
    }
    for (let i = 0; i < count; i++) {
      const item = items[i]!;
      const dx = px - item.x;
      if (dx < item.minX || dx > item.maxX) continue;
      const dy = py - item.y;
      if (dy < item.minY || dy > item.maxY) continue;
      const distSq = dx * dx + dy * dy;
      // The items lie in drawing order, so a tie goes to the pin on top.
      if (distSq > leastSq || !withinRestingSprite(item.layer, item.feature, dx, dy, HIT_TOLERANCE))
        continue;
      nearest = item;
      leastSq = distSq;
    }
    return nearest === undefined ? undefined : { pin: nearest.feature, layer: nearest.layer };
  };

  readonly startAt: SceneProjection["startAt"] = ([px = 0, py = 0]) => {
    let nearest: Item | undefined;
    let leastSq = Infinity;
    const items = this.#markItems;
    for (let i = 0; i < items.length; i++) {
      const item = items[i]!;
      const dx = px - item.x;
      if (dx < item.minX || dx > item.maxX) continue;
      const dy = py - item.y;
      if (dy < item.minY || dy > item.maxY) continue;
      const distSq = dx * dx + dy * dy;
      if (distSq > leastSq) continue;
      // Unloaded custom icons leave minX = -Infinity and verify live against imageBox.
      if (item.minX === -Infinity) {
        const style = startPinStyle(item.layer, item.feature);
        const box = style === undefined ? undefined : imageBox(style);
        if (box === undefined || !within(box, dx, dy)) continue;
      }
      nearest = item;
      leastSq = distSq;
    }
    const centre = nearest === undefined ? undefined : centreOf(nearest.feature);
    return nearest === undefined || centre === undefined
      ? undefined
      : { start: nearest.feature, layer: nearest.layer, centre };
  };

  readonly nameAt: SceneProjection["nameAt"] = ([px = 0, py = 0]) => {
    const nameL = this.#nameL;
    const nameT = this.#nameT;
    const nameR = this.#nameR;
    const nameB = this.#nameB;
    for (let i = this.#nameCount - 1; i >= 0; i--) {
      if (px >= nameL[i]! && px <= nameR[i]! && py >= nameT[i]! && py <= nameB[i]!)
        return this.#nameFeatures[i];
    }
    return undefined;
  };

  draw(frame: Frame, turn: number, moving: boolean): void {
    this.creatures.length = 0;
    this.#frame = frame;
    this.#resetPinHitGrid();
    const ratio = this.#canvas.width / frame.width;
    const ratioY = this.#canvas.height / frame.height;
    const language = i18next.language;
    if (ratio !== this.#spriteRatio || language !== this.#spriteLanguage) {
      this.#pinStyles = new WeakMap();
      this.#markStyles = new WeakMap();
      this.#labelCache = new WeakMap();
      this.#layerPools = new WeakMap();
      this.#scratchSprites.length = 0;
      this.#drawnLabels.length = 0;
      this.#rankedNames.length = 0;
      this.#sprites = new WeakMap();
      this.#atlas.reset();
      this.#spriteRatio = ratio;
      this.#spriteLanguage = language;
    } else {
      this.#atlas.refresh();
    }
    const context = this.#context;
    // Keep the main context at identity so integer atlas blits skip resampling when canvas height rounds.
    const scaleY = ratioY / ratio;
    let render: CanvasImmediateRenderer | undefined;
    const getRender = (): CanvasImmediateRenderer =>
      (render ??= toContext(context, { pixelRatio: ratio }));
    const layers = this.#map
      .getAllLayers()
      .filter((layer): layer is Layer => layer instanceof VectorLayer && layer.getVisible())
      .toSorted((one, other) => (one.getZIndex() ?? 0) - (other.getZIndex() ?? 0));
    const strayed = this.#strayed(frame);
    const chooseNames = !moving || strayed;
    const regroup = (!moving && !sameFrame(frame, this.#groupedFrame)) || strayed;
    if (regroup) this.#groupedFrame = frame;
    const view = this.#map.getView();
    const resolution = view.getResolution() ?? 1;
    const maxResolution = view.getMaxResolution() ?? Infinity;
    const far = farthest(frame);
    const lift = liftOf(frame);
    const pinItems = this.#pinItems;
    const markItems = this.#markItems;
    const named = this.#namedItems;
    let pinCount = 0;
    let markCount = 0;
    let namedCount = 0;

    // Phase 1: project, cluster, and pack all new atlas sprites before any drawImage on the main canvas
    // so mutating an atlas page never triggers mid-frame copy-on-write flushes in Chromium Skia.
    const plans: Array<LayerPlan> = [];
    for (let li = 0; li < layers.length; li++) {
      const layer = layers[li]!;
      const overlay: unknown = layer.get("overlay");
      let own: ReadonlyArray<Item>;
      if (overlay === PIN_OVERLAY) own = this.#pins(layer, frame, regroup, resolution, far, lift);
      else if (overlay === OBJECTIVE_OVERLAY || overlay === PLAYER_OVERLAY) {
        pinItems.length = pinCount;
        own = this.#marks(
          layer,
          frame,
          overlay === PLAYER_OVERLAY ? "player" : "mark",
          pinItems,
          far,
          lift,
        );
      } else continue;
      if (own.length === 0) continue;
      if (overlay === PIN_OVERLAY) {
        const pinCache = this.#pinStyleCacheFor(layer);
        for (let i = 0; i < own.length; i++) {
          const item = own[i]!;
          pinItems[pinCount++] = item;
          const cached = this.#pinStyleOf(layer, item.feature, pinCache);
          item.pinStyle = cached;
          item.minX = cached.minX;
          item.minY = cached.minY;
          item.maxX = cached.maxX;
          item.maxY = cached.maxY;
          if (!cached.ready) this.#prepareStyleStack(cached, cached.styles, ratio);
        }
        if (layerDrawsNames(layer)) {
          for (let i = 0; i < own.length; i++) named[namedCount++] = own[i]!;
        }
      } else if (overlay === OBJECTIVE_OVERLAY) {
        const markCache = this.#markStyleCacheFor(layer, resolution, maxResolution);
        for (let i = 0; i < own.length; i++) {
          const item = own[i]!;
          markItems[markCount++] = item;
          const entry = this.#markEntryOf(layer, item.feature, resolution, markCache);
          item.markStyle = entry;
          item.minX = entry.startMinX;
          item.minY = entry.startMinY;
          item.maxX = entry.startMaxX;
          item.maxY = entry.startMaxY;
          if (!entry.ready) this.#prepareStyleStack(entry, entry.spriteStyles, ratio);
        }
      } else {
        for (let i = 0; i < own.length; i++) {
          const feature = own[i]!.feature;
          const style = feature instanceof Feature ? feature.getStyle() : undefined;
          if (typeof style === "object" && style !== null && !Array.isArray(style)) {
            if (style.getText() === null) this.#resolveSprite(style, ratio);
          }
        }
      }
      plans.push({ layer, overlay, items: own });
    }
    pinItems.length = pinCount;
    markItems.length = markCount;
    named.length = namedCount;
    if (!moving && namedCount > 0) {
      const scene = layers.find((layer) => layer.get(NAME_SCENE))?.get(NAME_SCENE) as
        | NameScene
        | undefined;
      const target = this.#map.getTargetElement();
      this.#panels = scene?.panels() ?? (target ? coverBoxes(target) : []);
    }
    this.#prepareNames(named, ratio, chooseNames, frame, resolution, plans);

    // Phase 2: paint every layer and label without mutating any atlas page.
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, this.#canvas.width, this.#canvas.height);
    let paintedNames = false;
    for (let pi = 0; pi < plans.length; pi++) {
      const { layer, overlay, items: own } = plans[pi]!;
      if (overlay === OBJECTIVE_OVERLAY && !paintedNames) {
        this.#paintNames(ratio, ratioY, scaleY, getRender, false);
        paintedNames = true;
      }
      context.save();
      if (this.#floor?.mesh.elevation !== undefined && overlay === PIN_OVERLAY) {
        context.save();
        context.scale(ratio, ratio);
        for (const item of own) {
          const feature = clusterFeatures(item.feature)[0];
          if (!feature || !this.#floorEntrances?.has(feature.id)) continue;
          const { x, y, z } = feature.position;
          const top = this.#terrain(x, y);
          if (top <= z + 1) continue;
          const at = project(frame, x, y, top);
          if (!at || item.y - at.y < 26) continue;
          context.beginPath();
          context.moveTo(at.x, at.y);
          context.lineTo(item.x, item.y);
          context.strokeStyle = "rgba(44,30,20,.78)";
          context.lineWidth = 3;
          context.stroke();
          context.strokeStyle = "#f5dca3";
          context.lineWidth = 1.5;
          context.setLineDash([4, 3]);
          context.stroke();
          context.setLineDash([]);
          context.beginPath();
          context.arc(at.x, at.y, 4, 0, 2 * Math.PI);
          context.fillStyle = "#49311d";
          context.fill();
          context.stroke();
        }
        context.restore();
      }
      this.#paintLayer(layer, overlay, own, frame, ratio, ratioY, scaleY, far, turn, getRender);
      context.restore();
    }
    for (const layer of this.#grouped.keys())
      if (!layers.some((shown) => shown === layer)) this.#grouped.delete(layer);
    this.#paintNames(ratio, ratioY, scaleY, getRender, paintedNames ? true : undefined);
  }

  // Groups hold while the camera moves a little, so pins do not regroup on every frame.
  #strayed(frame: Frame): boolean {
    const last = this.#groupedFrame;
    if (last === undefined) return true;
    const zoom = frame.distance / last.distance;
    const facing =
      frame.forward[0] * last.forward[0] +
      frame.forward[1] * last.forward[1] +
      frame.forward[2] * last.forward[2];
    const dx = frame.x - last.x;
    const dy = frame.y - last.y;
    const limit = 0.25 * frame.distance;
    return (
      zoom > 1.4 ||
      zoom < 1 / 1.4 ||
      facing < 0.96 ||
      dx * dx + dy * dy > limit * limit ||
      frame.width !== last.width ||
      frame.height !== last.height
    );
  }

  #surfaceCacheFor(layer: Layer, xs: Float64Array, ys: Float64Array): Float64Array {
    const floor = this.#floor;
    const cached = this.#surfaces.get(layer);
    if (
      cached !== undefined &&
      cached.xs === xs &&
      cached.ys === ys &&
      cached.ground === this.#ground &&
      cached.floor === floor
    )
      return cached.zs;
    const zs = cached?.zs.length === xs.length ? cached.zs : new Float64Array(xs.length);
    zs.fill(Number.NaN);
    this.#surfaces.set(layer, { xs, ys, ground: this.#ground, floor, zs });
    return zs;
  }

  #floorIndicesFor(layer: Layer, pins: ReadonlyArray<Feature<Point>>, floor: Dungeon): Int32Array {
    const levelOf = layerLevelOf(layer);
    const cached = this.#floorIndices.get(layer);
    if (
      cached !== undefined &&
      cached.pins === pins &&
      cached.floor === floor &&
      cached.levelOf === levelOf
    )
      return cached.indices;
    const { plan, level } = floor;
    const entrances = this.#floorEntrances;
    const matched: Array<number> = [];
    for (let at = 0; at < pins.length; at++) {
      const pin = pins[at]!;
      const entry = sceneFloor(layer, pin);
      if (entry?.plan === plan.id && entry.level === level) {
        matched.push(at);
        continue;
      }
      const id = pin.getId();
      if (id !== undefined && entrances?.has(id) === true) matched.push(at);
    }
    const indices = Int32Array.from(matched);
    this.#floorIndices.set(layer, { pins, floor, levelOf, indices });
    return indices;
  }

  #ensureFreeCapacity(size: number): void {
    if (this.#freeAt.length >= size) return;
    const next = grownCapacity(this.#freeAt.length, size);
    this.#freeAt = new Int32Array(next);
    this.#freeX = new Float64Array(next);
    this.#freeY = new Float64Array(next);
    this.#freeZ = new Float64Array(next);
    this.#freeDepth = new Float64Array(next);
    this.#freeCol = new Int32Array(next);
    this.#freeRow = new Int32Array(next);
    this.#cellNext = new Int32Array(next);
    this.#taken = new Uint8Array(next);
    this.#members = new Int32Array(next);
    this.#touchedCells = new Int32Array(next);
  }

  #ensureCellHead(cellCount: number): Int32Array {
    if (this.#cellHead.length < cellCount) {
      this.#cellHead = new Int32Array(cellCount);
      this.#cellHead.fill(-1);
    }
    return this.#cellHead;
  }

  #ensureBadgeCapacity(size: number): void {
    if (this.#badgeX.length >= size) return;
    const next = grownCapacity(this.#badgeX.length, size);
    this.#badgeX = new Float64Array(next);
    this.#badgeY = new Float64Array(next);
  }

  #ensureDrawCapacity(size: number): void {
    if (this.#drawPx.length >= size) return;
    const next = grownCapacity(this.#drawPx.length, size);
    this.#drawPx = new Int32Array(next);
    this.#drawPy = new Int32Array(next);
    this.#drawAlpha = new Float64Array(next);
    this.#drawLift = new Int32Array(next);
    this.#drawIndices = new Int32Array(next);
  }

  #ensureNameCapacity(size: number): void {
    if (this.#nameL.length >= size) return;
    const next = grownCapacity(this.#nameL.length, size);
    const grow = (prev: Float64Array<ArrayBuffer>): Float64Array<ArrayBuffer> => {
      const copy = new Float64Array(next);
      copy.set(prev);
      return copy;
    };
    this.#nameL = grow(this.#nameL);
    this.#nameT = grow(this.#nameT);
    this.#nameR = grow(this.#nameR);
    this.#nameB = grow(this.#nameB);
  }

  #layerPoolFor(layer: Layer): LayerPool {
    let pool = this.#layerPools.get(layer);
    if (pool === undefined) {
      pool = { items: [], sorted: [] };
      this.#layerPools.set(layer, pool);
    }
    return pool;
  }

  #pins(
    layer: Layer,
    frame: Frame,
    regroup: boolean,
    resolution: number,
    far: number,
    lift: number,
  ): ReadonlyArray<Item> {
    const source = scenePins(layer, resolution);
    if (source === undefined) return [];
    let known = this.#grouped.get(layer);
    if (
      known === undefined ||
      regroup ||
      known.key !== source.key ||
      known.ground !== this.#ground
    ) {
      const groundSame = known !== undefined && known.ground === this.#ground;
      known = {
        key: source.key,
        ground: this.#ground,
        groups: this.#group(layer, source, frame, known?.groups ?? [], groundSame, far),
      };
      this.#grouped.set(layer, known);
    }
    const groups = known.groups;
    const count = groups.length;
    if (count === 0) return [];
    const fx0 = frame.x;
    const fy0 = frame.y;
    const fz0 = frame.z;
    const dist = frame.distance;
    const rx = frame.right[0];
    const ry = frame.right[1];
    const ux = frame.up[0];
    const uy = frame.up[1];
    const uz = frame.up[2];
    const fx = frame.forward[0];
    const fy = frame.forward[1];
    const fz = frame.forward[2];
    const halfW = frame.width / 2;
    const halfH = frame.height / 2;
    const focal = (frame.height * LENS) / 2;
    const minX = -MARGIN;
    const maxX = frame.width + MARGIN;
    const minY = -MARGIN;
    const maxY = frame.height + MARGIN;
    const pool = this.#layerPoolFor(layer);
    let outCount = 0;
    for (let i = 0; i < count; i++) {
      const group = groups[i]!;
      const dx = group.x - fx0;
      const dy = group.y - fy0;
      const dz = group.z - fz0;
      const depth = dist + dx * fx + dy * fy + dz * fz;
      if (depth <= 1 || depth > far) continue;
      const scale = focal / depth;
      let sx = halfW + scale * (dx * rx + dy * ry);
      let sy = halfH - scale * (dx * ux + dy * uy + dz * uz);
      // A cluster can cover unrelated spawns. Test the whole body before clipping its icon.
      if (scale >= 6 && group.pins.length === 1 && !group.isBadge) {
        const pin = clusterFeatures(group.cluster)[0];
        if (
          pin?.pinType.startsWith("Monster:") &&
          (this.#floor || !pin.floorId) &&
          seen(frame, group.x, group.y, group.z, CREATURE_RADIUS) !== undefined
        ) {
          const entry = pin.pinType.slice(8);
          const body = { entry, id: pin.id, x: group.x, y: group.y, z: group.z };
          const support = this.locateCreature?.(body, this.#ground, this.#floor, pin.position.z);
          if (support) {
            body.z = support.z;
            const top = project(frame, body.x, body.y, body.z + support.height);
            if (top) {
              sx = top.x;
              sy = top.y - Math.max(0, 20 - lift) - scale * 0.5;
            }
          }
          this.creatures.push(body);
        }
      }
      if (sx <= minX || sx >= maxX || sy <= minY || sy >= maxY) continue;
      const slot = pool.items[outCount];
      if (slot === undefined) {
        pool.items.push({
          index: outCount,
          pinStyle: undefined,
          markStyle: undefined,
          layer,
          feature: group.cluster,
          x: sx,
          y: sy - lift,
          depth,
          lift,
          order: group.chosen ? 0 : depth,
          isBadge: group.isBadge,
          minX: -Infinity,
          minY: -Infinity,
          maxX: Infinity,
          maxY: Infinity,
        });
      } else {
        slot.feature = group.cluster;
        slot.x = sx;
        slot.y = sy - lift;
        slot.depth = depth;
        slot.lift = lift;
        slot.order = group.chosen ? 0 : depth;
        slot.isBadge = group.isBadge;
      }
      outCount++;
    }
    return drawOrder(pool, outCount);
  }

  // As the 2D map groups: each pin in turn takes the free pins within the distance, on the screen.
  #group(
    layer: Layer,
    { pins, xs, ys, alone, selected, distance }: ScenePins,
    frame: Frame,
    before: ReadonlyArray<Group>,
    groundSame: boolean,
    far: number,
  ): ReadonlyArray<Group> {
    const kept = this.#kept;
    kept.clear();
    for (let i = 0; i < before.length; i++) {
      const group = before[i]!;
      const first = group.pins[0];
      if (first !== undefined) kept.set(first, group);
    }

    const zs = this.#surfaceCacheFor(layer, xs, ys);
    const floor = this.#floor;
    const floorIndices =
      floor === undefined ? undefined : this.#floorIndicesFor(layer, pins, floor);
    const total = floorIndices === undefined ? pins.length : floorIndices.length;

    const fx0 = frame.x;
    const fy0 = frame.y;
    const fz0 = frame.z;
    const dist = frame.distance;
    const rx = frame.right[0];
    const ry = frame.right[1];
    const ux = frame.up[0];
    const uy = frame.up[1];
    const uz = frame.up[2];
    const fx = frame.forward[0];
    const fy = frame.forward[1];
    const fz = frame.forward[2];
    const halfW = frame.width / 2;
    const halfH = frame.height / 2;
    const focal = (frame.height * LENS) / 2;
    const margin = Math.max(MARGIN, (2 * CREATURE_RADIUS * focal) / dist);
    const minScreenX = -margin;
    const maxScreenX = frame.width + margin;
    const minScreenY = -margin;
    const maxScreenY = frame.height + margin;

    // Exact z-independent 2D frustum bounds: right[2] === 0 and uz*depth - fz*upDot cancels dz.
    const eps = 1e-6 * far;
    const maxAcross = (far * (halfW + margin)) / focal + eps;
    const kY = (halfH + margin) / focal;
    const absFz = Math.abs(fz);
    const uMin = uz - absFz * kY;
    const uMax = uz + absFz * kY;
    const minAlong = Math.min(uMin, uMin * far) - eps;
    const maxAlong = Math.max(uMax, uMax * far) + eps;
    const ax = uz * fx - fz * ux;
    const ay = uz * fy - fz * uy;
    const baseAlong = uz * dist;

    const invDistance = 1 / distance;
    const minCol = Math.floor(-margin * invDistance);
    const maxCol = Math.floor((frame.width + margin) * invDistance);
    const minRow = Math.floor(-margin * invDistance);
    const maxRow = Math.floor((frame.height + margin) * invDistance);
    const cols = maxCol - minCol + 1;
    const rows = maxRow - minRow + 1;
    const cellCount = cols * rows;
    const useFlatGrid = cellCount > 0 && cellCount <= MAX_GRID_CELLS;

    this.#ensureFreeCapacity(total);
    const freeAt = this.#freeAt;
    const freeX = this.#freeX;
    const freeY = this.#freeY;
    const freeZ = this.#freeZ;
    const freeDepth = this.#freeDepth;
    const freeCol = this.#freeCol;
    const freeRow = this.#freeRow;
    const cellNext = this.#cellNext;
    const touchedCells = this.#touchedCells;
    const cellHead = useFlatGrid ? this.#ensureCellHead(cellCount) : undefined;
    const cellMap = useFlatGrid ? undefined : new Map<number, number>();

    const groups: Array<Group> = [];
    let freeCount = 0;
    let touchedCount = 0;
    let selectedRemaining = selected;

    for (let idx = 0; idx < total; idx++) {
      const at = floorIndices === undefined ? idx : floorIndices[idx]!;
      const x = xs[at]!;
      const y = ys[at]!;
      const dx = x - fx0;
      const dy = y - fy0;
      const across = dx * rx + dy * ry;
      if (across > maxAcross || across < -maxAcross) continue;
      const along = dx * ax + dy * ay + baseAlong;
      if (along < minAlong || along > maxAlong) continue;

      let z = zs[at]!;
      if (Number.isNaN(z)) {
        const actual = floor?.mesh.elevation !== undefined;
        const height = sceneHeight(layer, pins[at]!, actual);
        z = height !== undefined && (actual || floor === undefined) ? height : this.#surface(x, y);
        zs[at] = z;
      }
      const dz = z - fz0;
      const depth = dist + dx * fx + dy * fy + dz * fz;
      if (depth <= 1 || depth > far) continue;
      const scale = focal / depth;
      const sx = halfW + scale * across;
      if (sx <= minScreenX || sx >= maxScreenX) continue;
      const sy = halfH - scale * (dx * ux + dy * uy + dz * uz);
      if (sy <= minScreenY || sy >= maxScreenY) continue;

      const pin = pins[at]!;
      let isSelected = false;
      if (selectedRemaining !== undefined && pin.getId() === selectedRemaining) {
        isSelected = true;
        selectedRemaining = undefined;
      }
      if (alone[at] === 1 || isSelected) {
        const group = this.#loneGroup(layer, pin, x, y, z, isSelected);
        if (group !== undefined) groups.push(group);
        continue;
      }

      const col = Math.floor(sx * invDistance);
      const row = Math.floor(sy * invDistance);
      const fi = freeCount++;
      freeAt[fi] = at;
      freeX[fi] = sx;
      freeY[fi] = sy;
      freeZ[fi] = z;
      freeDepth[fi] = depth;
      freeCol[fi] = col;
      freeRow[fi] = row;
      if (cellHead !== undefined) {
        const slot = col - minCol + (row - minRow) * cols;
        const head = cellHead[slot]!;
        if (head === -1) touchedCells[touchedCount++] = slot;
        cellNext[fi] = head;
        cellHead[slot] = fi;
      } else {
        const key = (col + 1_048_576) * 2_097_152 + (row + 1_048_576);
        const head = cellMap!.get(key) ?? -1;
        cellNext[fi] = head;
        cellMap!.set(key, fi);
      }
    }

    const taken = this.#taken;
    taken.fill(0, 0, freeCount);
    const members = this.#members;

    for (let index = 0; index < freeCount; index++) {
      if (taken[index] === 1) continue;
      const firstX = freeX[index]!;
      const firstY = freeY[index]!;
      const firstDepth = freeDepth[index]!;
      const minX = firstX - distance;
      const maxX = firstX + distance;
      const minY = firstY - distance;
      const maxY = firstY + distance;
      const maxDepth = firstDepth * DEPTH_RATIO;
      const minDepth = firstDepth * INV_DEPTH_RATIO;
      const column = freeCol[index]!;
      const row = freeRow[index]!;
      let memberCount = 0;

      if (cellHead !== undefined) {
        const c0 = column > minCol ? column - 1 : minCol;
        const c1 = column < maxCol ? column + 1 : maxCol;
        const r0 = row > minRow ? row - 1 : minRow;
        const r1 = row < maxRow ? row + 1 : maxRow;
        for (let r = r0; r <= r1; r++) {
          const rowBase = (r - minRow) * cols - minCol;
          for (let c = c0; c <= c1; c++) {
            const slot = rowBase + c;
            let other = cellHead[slot]!;
            if (other === -1) continue;
            let prev = -1;
            if (c === column && r === row) {
              // Same cell guarantees |dx| < distance and |dy| < distance.
              while (other !== -1) {
                const next = cellNext[other]!;
                const d = freeDepth[other]!;
                if (d <= maxDepth && d >= minDepth) {
                  taken[other] = 1;
                  if (prev === -1) cellHead[slot] = next;
                  else cellNext[prev] = next;
                  members[memberCount++] = other;
                } else {
                  prev = other;
                }
                other = next;
              }
            } else {
              while (other !== -1) {
                const next = cellNext[other]!;
                const ox = freeX[other]!;
                const oy = freeY[other]!;
                const d = freeDepth[other]!;
                if (
                  ox >= minX &&
                  ox <= maxX &&
                  oy >= minY &&
                  oy <= maxY &&
                  d <= maxDepth &&
                  d >= minDepth
                ) {
                  taken[other] = 1;
                  if (prev === -1) cellHead[slot] = next;
                  else cellNext[prev] = next;
                  members[memberCount++] = other;
                } else {
                  prev = other;
                }
                other = next;
              }
            }
          }
        }
      } else {
        for (let dc = -1; dc <= 1; dc++) {
          for (let dr = -1; dr <= 1; dr++) {
            const key = (column + dc + 1_048_576) * 2_097_152 + (row + dr + 1_048_576);
            let prev = -1;
            let other = cellMap!.get(key) ?? -1;
            while (other !== -1) {
              const next = cellNext[other]!;
              const ox = freeX[other]!;
              const oy = freeY[other]!;
              const d = freeDepth[other]!;
              if (
                ox >= minX &&
                ox <= maxX &&
                oy >= minY &&
                oy <= maxY &&
                d <= maxDepth &&
                d >= minDepth
              ) {
                taken[other] = 1;
                if (prev === -1) {
                  if (next === -1) cellMap!.delete(key);
                  else cellMap!.set(key, next);
                } else cellNext[prev] = next;
                members[memberCount++] = other;
              } else {
                prev = other;
              }
              other = next;
            }
          }
        }
      }

      if (memberCount === 1) {
        const at = freeAt[index]!;
        const group = this.#loneGroup(layer, pins[at]!, xs[at]!, ys[at]!, freeZ[index]!, false);
        if (group !== undefined) groups.push(group);
        continue;
      }

      sortIndices(members, memberCount);
      const firstPin = pins[freeAt[index]!]!;
      const old = kept.get(firstPin);
      let same = old !== undefined && old.pins.length === memberCount;
      if (same) {
        for (let k = 1; k < memberCount; k++) {
          if (old!.pins[k] !== pins[freeAt[members[k]!]!]) {
            same = false;
            break;
          }
        }
      }

      if (same) {
        const previous = old!;
        const z = groundSame ? previous.z : this.#surface(previous.x, previous.y);
        groups.push(previous.z === z ? previous : { ...previous, z });
      } else {
        const own = new Array<Feature<Point>>(memberCount);
        let sumX = 0;
        let sumY = 0;
        for (let k = 0; k < memberCount; k++) {
          const at = freeAt[members[k]!]!;
          own[k] = pins[at]!;
          sumX += xs[at]!;
          sumY += ys[at]!;
        }
        const cx = sumX / memberCount;
        const cy = sumY / memberCount;
        const cluster = sceneCluster(layer, own, [cx, cy]);
        if (cluster !== undefined) {
          // On a ridge the ground at the cluster centre can be far above its members' mean height.
          const z = this.#surface(cx, cy);
          groups.push({
            cluster,
            pins: own,
            x: cx,
            y: cy,
            z,
            chosen: false,
            isBadge: true,
          });
        }
      }
    }

    if (cellHead !== undefined) {
      for (let i = 0; i < touchedCount; i++) cellHead[touchedCells[i]!] = -1;
    }
    kept.clear();
    return groups;
  }

  #loneGroup(
    layer: Layer,
    pin: Feature<Point>,
    x: number,
    y: number,
    z: number,
    chosen: boolean,
  ): Group | undefined {
    const old = this.#kept.get(pin);
    if (old !== undefined && old.pins.length === 1) {
      if (old.chosen === chosen && old.z === z) return old;
      return {
        cluster: old.cluster,
        pins: old.pins,
        x: old.x,
        y: old.y,
        z,
        chosen,
        isBadge: false,
      };
    }
    const pins = [pin];
    const cluster = sceneCluster(layer, pins, [x, y]);
    return cluster === undefined ? undefined : { cluster, pins, x, y, z, chosen, isBadge: false };
  }

  #markSurfaceZ(feature: FeatureLike, x: number, y: number): number {
    const floor = this.#floor;
    const cached = this.#markSurfaces.get(feature);
    if (
      cached !== undefined &&
      cached.ground === this.#ground &&
      cached.floor === floor &&
      cached.x === x &&
      cached.y === y
    )
      return cached.z;
    const z = this.#surface(x, y);
    this.#markSurfaces.set(feature, { ground: this.#ground, floor, x, y, z });
    return z;
  }

  #marks(
    layer: Layer,
    frame: Frame,
    kind: "mark" | "player",
    pins: ReadonlyArray<Item>,
    far: number,
    lift: number,
  ): ReadonlyArray<Item> {
    const features = layer.getSource()?.getFeatures();
    if (features === undefined || features.length === 0) return [];

    let badgeCount = 0;
    if (kind === "mark") {
      this.#ensureBadgeCapacity(pins.length);
      for (let i = 0; i < pins.length; i++) {
        const item = pins[i]!;
        if (!item.isBadge) continue;
        this.#badgeX[badgeCount] = item.x;
        this.#badgeY[badgeCount] = item.y;
        badgeCount++;
      }
    }
    const badgeX = this.#badgeX;
    const badgeY = this.#badgeY;

    // Index badges into the shared flat linked-list grid when many badges are on screen.
    const invReach = 1 / BADGE_REACH;
    const bMinCol = Math.floor(-MARGIN * invReach);
    const bMaxCol = Math.floor((frame.width + MARGIN) * invReach);
    const bMinRow = Math.floor(-MARGIN * invReach);
    const bMaxRow = Math.floor((frame.height + MARGIN) * invReach);
    const bCols = bMaxCol - bMinCol + 1;
    const bRows = bMaxRow - bMinRow + 1;
    const bCellCount = bCols * bRows;
    const useBadgeGrid = badgeCount > 24 && bCellCount > 0 && bCellCount <= MAX_GRID_CELLS;
    let badgeHead: Int32Array | undefined;
    let badgeTouched = 0;
    if (useBadgeGrid) {
      this.#ensureFreeCapacity(badgeCount);
      badgeHead = this.#ensureCellHead(bCellCount);
      const cellNext = this.#cellNext;
      const touchedCells = this.#touchedCells;
      for (let i = 0; i < badgeCount; i++) {
        const col = Math.floor(badgeX[i]! * invReach);
        const row = Math.floor(badgeY[i]! * invReach);
        if (col < bMinCol || col > bMaxCol || row < bMinRow || row > bMaxRow) continue;
        const slot = col - bMinCol + (row - bMinRow) * bCols;
        const head = badgeHead[slot]!;
        if (head === -1) touchedCells[badgeTouched++] = slot;
        cellNext[i] = head;
        badgeHead[slot] = i;
      }
    }

    const fx0 = frame.x;
    const fy0 = frame.y;
    const fz0 = frame.z;
    const dist = frame.distance;
    const rx = frame.right[0];
    const ry = frame.right[1];
    const ux = frame.up[0];
    const uy = frame.up[1];
    const uz = frame.up[2];
    const fx = frame.forward[0];
    const fy = frame.forward[1];
    const fz = frame.forward[2];
    const halfW = frame.width / 2;
    const halfH = frame.height / 2;
    const focal = (frame.height * LENS) / 2;
    const minScreenX = -MARGIN;
    const maxScreenX = frame.width + MARGIN;
    const minScreenY = -MARGIN;
    const maxScreenY = frame.height + MARGIN;
    const cellNext = this.#cellNext;
    const floor = this.#floor;

    const pool = this.#layerPoolFor(layer);
    let outCount = 0;
    for (let i = 0; i < features.length; i++) {
      const feature = features[i]!;
      const geometry = feature.getGeometry();
      const area = geometry instanceof Circle;
      if (!area && !(geometry instanceof Point)) continue;
      const centre = geometry.getFlatCoordinates();
      const x = centre[0];
      const y = centre[1];
      if (x === undefined || y === undefined) continue;
      if (floor !== undefined && !floor.mesh.contains(x, y)) continue;
      const z = this.#markSurfaceZ(feature, x, y);
      const dx = x - fx0;
      const dy = y - fy0;
      const dz = z - fz0;
      const depth = dist + dx * fx + dy * fy + dz * fz;
      if (depth <= 1 || depth > far) continue;
      const scale = focal / depth;
      const sx = halfW + scale * (dx * rx + dy * ry);
      const sy = halfH - scale * (dx * ux + dy * uy + dz * uz);
      // An area can reach onto the screen from a centre far off it.
      if (!area && (sx <= minScreenX || sx >= maxScreenX || sy <= minScreenY || sy >= maxScreenY))
        continue;
      const own = sy - lift;
      // Over a group's badge a quest mark stands higher, so both read.
      let covers = false;
      if (kind === "mark" && badgeCount > 0) {
        if (badgeHead !== undefined) {
          const col = Math.floor(sx * invReach);
          const row = Math.floor(own * invReach);
          const c0 = Math.max(bMinCol, col - 1);
          const c1 = Math.min(bMaxCol, col + 1);
          const r0 = Math.max(bMinRow, row - 1);
          const r1 = Math.min(bMaxRow, row + 1);
          for (let r = r0; r <= r1 && !covers; r++) {
            const rowBase = (r - bMinRow) * bCols - bMinCol;
            for (let c = c0; c <= c1; c++) {
              let bi = badgeHead[rowBase + c]!;
              while (bi !== -1) {
                const bdx = badgeX[bi]! - sx;
                const bdy = badgeY[bi]! - own;
                if (bdx * bdx + bdy * bdy < BADGE_REACH_SQ) {
                  covers = true;
                  break;
                }
                bi = cellNext[bi]!;
              }
              if (covers) break;
            }
          }
        } else {
          for (let bi = 0; bi < badgeCount; bi++) {
            const bdx = badgeX[bi]! - sx;
            const bdy = badgeY[bi]! - own;
            if (bdx * bdx + bdy * bdy < BADGE_REACH_SQ) {
              covers = true;
              break;
            }
          }
        }
      }
      const top = covers ? own - BADGE_REACH : own;
      const slot = pool.items[outCount];
      if (slot === undefined) {
        pool.items.push({
          index: outCount,
          pinStyle: undefined,
          markStyle: undefined,
          layer,
          feature,
          x: sx,
          y: top,
          depth,
          order: depth,
          lift: sy - top,
          isBadge: false,
          minX: -Infinity,
          minY: -Infinity,
          maxX: Infinity,
          maxY: Infinity,
        });
      } else {
        slot.feature = feature;
        slot.x = sx;
        slot.y = top;
        slot.depth = depth;
        slot.order = depth;
        slot.lift = sy - top;
        slot.isBadge = false;
      }
      outCount++;
    }

    if (badgeHead !== undefined) {
      const touchedCells = this.#touchedCells;
      for (let i = 0; i < badgeTouched; i++) badgeHead[touchedCells[i]!] = -1;
    }

    return drawOrder(pool, outCount);
  }

  #pinStyleCacheFor(layer: Layer): PinStyleCache {
    const look = layerLookVersion(layer);
    const badge = layerBadgeVersion(layer);
    const hovered = layerHovered(layer);
    const language = i18next.language;
    let cache = this.#pinStyles.get(layer);
    if (cache === undefined) {
      cache = { look, badge, language, hovered, entries: new WeakMap(), shared: new WeakMap() };
      this.#pinStyles.set(layer, cache);
      return cache;
    }
    if (cache.look !== look || cache.badge !== badge || cache.language !== language) {
      cache.look = look;
      cache.badge = badge;
      cache.language = language;
      cache.hovered = hovered;
      cache.entries = new WeakMap();
      cache.shared = new WeakMap();
      return cache;
    }
    if (cache.hovered !== hovered) {
      if (cache.hovered !== undefined) cache.entries.delete(cache.hovered);
      if (hovered !== undefined) cache.entries.delete(hovered);
      cache.hovered = hovered;
    }
    return cache;
  }

  #pinStyleOf(layer: Layer, feature: FeatureLike, cache: PinStyleCache): CachedPinStyle {
    let entry = cache.entries.get(feature);
    if (entry !== undefined) return entry;
    const raw = hoverStyles(layer, feature);
    entry = cache.shared.get(raw);
    if (entry !== undefined) {
      cache.entries.set(feature, entry);
      return entry;
    }
    const styles = Array.isArray(raw) ? raw : [raw];
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < styles.length; i++) {
      const box = imageBox(styles[i]!);
      if (box === undefined) {
        minX = -Infinity;
        minY = -Infinity;
        maxX = Infinity;
        maxY = Infinity;
        break;
      }
      if (box[0] < minX) minX = box[0];
      if (box[1] < minY) minY = box[1];
      if (box[2] > maxX) maxX = box[2];
      if (box[3] > maxY) maxY = box[3];
    }
    entry = {
      styles,
      minX: minX - HIT_PAD,
      minY: minY - HIT_PAD,
      maxX: maxX + HIT_PAD,
      maxY: maxY + HIT_PAD,
      ready: false,
      composite: undefined,
      single: undefined,
    };
    cache.shared.set(raw, entry);
    cache.entries.set(feature, entry);
    return entry;
  }

  #markEntryOf(
    layer: Layer,
    feature: FeatureLike,
    resolution: number,
    cache: MarkStyleCache,
  ): MarkCacheEntry {
    let entry = cache.entries.get(feature);
    if (entry !== undefined) return entry;
    const parts = markParts(layer, feature, resolution) ?? [];
    const isCircle = feature.getGeometry() instanceof Circle;
    let shapeStyle: Style | undefined;
    const spriteStyles: Array<Style> = [];
    for (let p = 0; p < parts.length; p++) {
      const part = parts[p]!;
      if (isCircle && part.role === "shape") {
        shapeStyle ??= part.style;
      } else {
        spriteStyles.push(part.style);
      }
    }
    const startStyle = startPinStyle(layer, feature);
    let startMinX = Infinity;
    let startMinY = Infinity;
    let startMaxX = -Infinity;
    let startMaxY = -Infinity;
    if (startStyle !== undefined) {
      const box = imageBox(startStyle);
      if (box === undefined) {
        startMinX = -Infinity;
        startMinY = -Infinity;
        startMaxX = Infinity;
        startMaxY = Infinity;
      } else {
        startMinX = box[0] - HIT_TOLERANCE;
        startMinY = box[1] - HIT_TOLERANCE;
        startMaxX = box[2] + HIT_TOLERANCE;
        startMaxY = box[3] + HIT_TOLERANCE;
      }
    }
    entry = {
      shapeStyle,
      spriteStyles,
      startMinX,
      startMinY,
      startMaxX,
      startMaxY,
      ready: false,
      composite: undefined,
      single: undefined,
    };
    cache.entries.set(feature, entry);
    return entry;
  }

  #markStyleCacheFor(layer: Layer, resolution: number, maxResolution: number): MarkStyleCache {
    const revision = markLookRevision(layer);
    const hideTypeMark = resolution * MARK_STEP > maxResolution;
    const language = i18next.language;
    let cache = this.#markStyles.get(layer);
    if (cache === undefined) {
      cache = { revision, hideTypeMark, language, entries: new WeakMap() };
      this.#markStyles.set(layer, cache);
      return cache;
    }
    if (
      cache.revision !== revision ||
      cache.hideTypeMark !== hideTypeMark ||
      cache.language !== language
    ) {
      cache.revision = revision;
      cache.hideTypeMark = hideTypeMark;
      cache.language = language;
      cache.entries = new WeakMap();
    }
    return cache;
  }

  #prepareStyleStack(entry: SpriteStack, styles: ReadonlyArray<Style>, ratio: number): void {
    const count = styles.length;
    if (count === 0) {
      entry.ready = true;
      return;
    }
    if (count === 1) {
      const style = styles[0]!;
      if (style.getText() !== null) return;
      const sprite = this.#resolveSprite(style, ratio);
      if (sprite === undefined || sprite.image.getRotation() !== 0) return;
      entry.single = sprite;
      entry.ready = true;
      return;
    }
    const scratch = this.#scratchSprites;
    scratch.length = 0;
    for (let s = 0; s < count; s++) {
      const style = styles[s]!;
      if (style.getText() !== null) return;
      // Skip standalone atlas slots for sub-sprites that will be composited together.
      const sprite = this.#resolveSprite(style, ratio, false);
      if (sprite === undefined || sprite.image.getRotation() !== 0) return;
      scratch.push(sprite);
    }
    entry.composite = this.#atlas.slotForComposite(styles, scratch);
    if (entry.composite === undefined)
      for (const style of styles) this.#resolveSprite(style, ratio);
    entry.ready = true;
  }

  #drawComposite(composite: CompositeSprite, px: number, py: number): void {
    const { page, sx, sy, w, h, dx, dy } = composite;
    this.#context.drawImage(page, sx, sy, w, h, px + dx, py + dy, w, h);
  }

  #drawSingle(sprite: ResolvedSprite, px: number, py: number, baseAlpha: number): void {
    const context = this.#context;
    const opacity = sprite.opacity;
    if (opacity !== 1) context.globalAlpha = baseAlpha * opacity;
    const slot = sprite.slot;
    if (slot != null) {
      context.drawImage(
        slot.page,
        slot.x,
        slot.y,
        slot.w,
        slot.h,
        px + Math.round(sprite.dx),
        py + Math.round(sprite.dy),
        slot.w,
        slot.h,
      );
    } else {
      context.drawImage(
        sprite.img,
        sprite.ox,
        sprite.oy,
        sprite.sw,
        sprite.sh,
        px + Math.round(sprite.dx),
        py + Math.round(sprite.dy),
        sprite.dw,
        sprite.dh,
      );
    }
    if (opacity !== 1) context.globalAlpha = baseAlpha;
  }

  #paintLayer(
    layer: Layer,
    overlay: unknown,
    items: ReadonlyArray<Item>,
    frame: Frame,
    ratio: number,
    ratioY: number,
    scaleY: number,
    far: number,
    turn: number,
    getRender: () => CanvasImmediateRenderer,
  ): void {
    const context = this.#context;
    const layerOpacity = layer.getOpacity();
    const fadeStart = far * 0.75;
    const fadeScale = 4 / far;
    const outline = this.#tokens.outline;
    const label = this.#tokens.label;
    const outlineW = Math.max(1, Math.round(3 * ratio));
    const outlineLeft = Math.floor(outlineW / 2);
    const labelW = Math.max(1, Math.round(ratio));
    const labelLeft = Math.floor(labelW / 2);
    const count = items.length;

    if (overlay === PIN_OVERLAY) {
      this.#ensureDrawCapacity(count);
      const indices = this.#drawIndices;
      const drawPx = this.#drawPx;
      const drawPy = this.#drawPy;
      const drawAlpha = this.#drawAlpha;
      const width = this.#canvas.width;
      const height = this.#canvas.height;
      const lift = items[0]!.lift;
      const ph = Math.round(lift * ratioY);
      let visible = 0;
      let allOpaque = true;
      for (let i = 0; i < count; i++) {
        const item = items[i]!;
        const px = Math.round(item.x * ratio);
        const py = Math.round(item.y * ratioY);
        // Pins in the grouping margin still take part in label placement and hit testing.
        if (px < 0 || px >= width || py < 0 || py >= height) {
          const style = item.pinStyle!;
          const sprite = style.composite ?? style.single?.slot;
          if (
            sprite != null &&
            (px - outlineLeft >= width ||
              px - outlineLeft + outlineW <= 0 ||
              py >= height ||
              py + ph <= 0)
          ) {
            const x = px + (style.composite?.dx ?? Math.round(style.single!.dx));
            const y = py + (style.composite?.dy ?? Math.round(style.single!.dy));
            if (x >= width || x + sprite.w <= 0 || y >= height || y + sprite.h <= 0) continue;
          }
        }
        indices[visible] = i;
        drawPx[visible] = px;
        drawPy[visible] = py;
        if (item.depth > fadeStart) {
          allOpaque = false;
          drawAlpha[visible] = layerOpacity * (far - item.depth) * fadeScale;
        } else {
          drawAlpha[visible] = layerOpacity;
        }
        visible++;
      }
      if (visible === 0) return;

      // Batch stem fills into two passes before sprites to avoid per-pin fillStyle and pipeline switches.
      if (lift >= 2) {
        if (allOpaque) {
          context.globalAlpha = layerOpacity;
          context.fillStyle = outline;
          for (let i = 0; i < visible; i++)
            context.fillRect(drawPx[i]! - outlineLeft, drawPy[i]!, outlineW, ph);
          context.fillStyle = label;
          for (let i = 0; i < visible; i++)
            context.fillRect(drawPx[i]! - labelLeft, drawPy[i]!, labelW, ph);
        } else {
          let lastAlpha = -1;
          context.fillStyle = outline;
          for (let i = 0; i < visible; i++) {
            const alpha = drawAlpha[i]!;
            if (alpha !== lastAlpha) {
              context.globalAlpha = alpha;
              lastAlpha = alpha;
            }
            context.fillRect(drawPx[i]! - outlineLeft, drawPy[i]!, outlineW, ph);
          }
          context.fillStyle = label;
          for (let i = 0; i < visible; i++) {
            const alpha = drawAlpha[i]!;
            if (alpha !== lastAlpha) {
              context.globalAlpha = alpha;
              lastAlpha = alpha;
            }
            context.fillRect(drawPx[i]! - labelLeft, drawPy[i]!, labelW, ph);
          }
        }
      }

      let lastAlpha = -1;
      if (allOpaque) {
        context.globalAlpha = layerOpacity;
        lastAlpha = layerOpacity;
      }
      for (let i = 0; i < visible; i++) {
        const item = items[indices[i]!]!;
        const alpha = allOpaque ? layerOpacity : drawAlpha[i]!;
        if (alpha !== lastAlpha) {
          context.globalAlpha = alpha;
          lastAlpha = alpha;
        }
        const cached = item.pinStyle!;
        const px = drawPx[i]!;
        const py = drawPy[i]!;
        const comp = cached.composite;
        if (comp !== undefined) {
          this.#drawComposite(comp, px, py);
          continue;
        }
        const single = cached.single;
        if (single !== undefined) {
          this.#drawSingle(single, px, py, alpha);
          continue;
        }
        const styles = cached.styles;
        for (let s = 0; s < styles.length; s++)
          this.#sprite(styles[s]!, item.x, item.y, ratio, ratioY, scaleY, alpha, getRender);
      }
      return;
    }

    if (overlay === OBJECTIVE_OVERLAY) {
      this.#ensureDrawCapacity(count);
      const drawPx = this.#drawPx;
      const drawPy = this.#drawPy;
      const drawAlpha = this.#drawAlpha;
      const drawLift = this.#drawLift;
      let anyStems = false;
      let lastAlpha = -1;
      for (let i = 0; i < count; i++) {
        const item = items[i]!;
        drawPx[i] = Math.round(item.x * ratio);
        drawPy[i] = Math.round(item.y * ratioY);
        const alpha =
          item.depth > fadeStart ? layerOpacity * (far - item.depth) * fadeScale : layerOpacity;
        drawAlpha[i] = alpha;
        const ph = item.lift >= 2 ? Math.round(item.lift * ratioY) : 0;
        drawLift[i] = ph;
        if (ph > 0) anyStems = true;
        const entry = item.markStyle!;
        if (entry.shapeStyle !== undefined) {
          if (alpha !== lastAlpha) {
            context.globalAlpha = alpha;
            lastAlpha = alpha;
          }
          this.#area(
            item.feature.getGeometry() as Circle,
            entry.shapeStyle,
            frame,
            ratio,
            ratioY,
            scaleY,
            getRender,
          );
        }
      }
      if (anyStems) {
        context.fillStyle = outline;
        for (let i = 0; i < count; i++) {
          const ph = drawLift[i]!;
          if (ph === 0) continue;
          const alpha = drawAlpha[i]!;
          if (alpha !== lastAlpha) {
            context.globalAlpha = alpha;
            lastAlpha = alpha;
          }
          context.fillRect(drawPx[i]! - outlineLeft, drawPy[i]!, outlineW, ph);
        }
        context.fillStyle = label;
        for (let i = 0; i < count; i++) {
          const ph = drawLift[i]!;
          if (ph === 0) continue;
          const alpha = drawAlpha[i]!;
          if (alpha !== lastAlpha) {
            context.globalAlpha = alpha;
            lastAlpha = alpha;
          }
          context.fillRect(drawPx[i]! - labelLeft, drawPy[i]!, labelW, ph);
        }
      }
      for (let i = 0; i < count; i++) {
        const item = items[i]!;
        const alpha = drawAlpha[i]!;
        if (alpha !== lastAlpha) {
          context.globalAlpha = alpha;
          lastAlpha = alpha;
        }
        const entry = item.markStyle!;
        const px = drawPx[i]!;
        const py = drawPy[i]!;
        const comp = entry.composite;
        if (comp !== undefined) {
          this.#drawComposite(comp, px, py);
          continue;
        }
        const single = entry.single;
        if (single !== undefined) {
          this.#drawSingle(single, px, py, alpha);
          continue;
        }
        const styles = entry.spriteStyles;
        for (let s = 0; s < styles.length; s++)
          this.#sprite(styles[s]!, item.x, item.y, ratio, ratioY, scaleY, alpha, getRender);
      }
      return;
    }

    let lastAlpha = -1;
    for (let i = 0; i < count; i++) {
      const item = items[i]!;
      const fade = (far - item.depth) * fadeScale;
      const alpha = layerOpacity * (fade < 1 ? fade : 1);
      if (alpha !== lastAlpha) {
        context.globalAlpha = alpha;
        lastAlpha = alpha;
      }
      const { feature, x, y, lift } = item;
      if (lift >= 2) {
        const px = Math.round(x * ratio);
        const py = Math.round(y * ratioY);
        const ph = Math.round(lift * ratioY);
        context.fillStyle = outline;
        context.fillRect(px - outlineLeft, py, outlineW, ph);
        context.fillStyle = label;
        context.fillRect(px - labelLeft, py, labelW, ph);
      }
      const style = feature instanceof Feature ? feature.getStyle() : undefined;
      if (typeof style !== "object" || style === null || Array.isArray(style)) continue;
      const image = style.getImage();
      const heading = image?.getRotation() ?? 0;
      // The layer's own style, turned for this drawing only.
      image?.setRotation(heading - (turn * Math.PI) / 180);
      this.#sprite(style, x, y, ratio, ratioY, scaleY, alpha, getRender);
      image?.setRotation(heading);
    }
  }

  #areaSurfaceFor(circle: Circle): AreaSurface {
    const [cx = 0, cy = 0] = circle.getCenter();
    const radius = circle.getRadius();
    const floor = this.#floor;
    const cached = this.#areaSurfaces.get(circle);
    if (
      cached !== undefined &&
      cached.ground === this.#ground &&
      cached.floor === floor &&
      cached.cx === cx &&
      cached.cy === cy &&
      cached.radius === radius
    )
      return cached;
    const xs = new Float64Array(RING + 1);
    const ys = new Float64Array(RING + 1);
    const zs = new Float64Array(RING + 1);
    for (let step = 0; step <= RING; step++) {
      const x = cx + radius * RING_COS[step]!;
      const y = cy + radius * RING_SIN[step]!;
      xs[step] = x;
      ys[step] = y;
      zs[step] = this.#surface(x, y);
    }
    const next: AreaSurface = { ground: this.#ground, floor, cx, cy, radius, xs, ys, zs };
    this.#areaSurfaces.set(circle, next);
    return next;
  }

  #area(
    circle: Circle,
    shape: Style,
    frame: Frame,
    ratio: number,
    ratioY: number,
    scaleY: number,
    getRender: () => CanvasImmediateRenderer,
  ): void {
    const { xs, ys, zs } = this.#areaSurfaceFor(circle);
    const fx0 = frame.x;
    const fy0 = frame.y;
    const fz0 = frame.z;
    const dist = frame.distance;
    const rx = frame.right[0];
    const ry = frame.right[1];
    const ux = frame.up[0];
    const uy = frame.up[1];
    const uz = frame.up[2];
    const fx = frame.forward[0];
    const fy = frame.forward[1];
    const fz = frame.forward[2];
    const halfW = frame.width / 2;
    const halfH = frame.height / 2;
    const focal = (frame.height * LENS) / 2;
    const screenX = this.#areaScreenX;
    const screenY = this.#areaScreenY;
    for (let step = 0; step <= RING; step++) {
      const dx = xs[step]! - fx0;
      const dy = ys[step]! - fy0;
      const dz = zs[step]! - fz0;
      const depth = dist + dx * fx + dy * fy + dz * fz;
      if (depth <= 1) return;
      const scale = focal / depth;
      screenX[step] = halfW + scale * (dx * rx + dy * ry);
      screenY[step] = halfH - scale * (dx * ux + dy * uy + dz * uz);
    }

    const context = this.#context;
    const fill = shape.getFill();
    const stroke = shape.getStroke();
    const fillColour = fill === null ? null : cssColour(fill.getColor());
    const strokeColour = stroke === null ? null : cssColour(stroke.getColor());
    if (
      (fill !== null && fillColour === undefined) ||
      (stroke !== null && strokeColour === undefined)
    ) {
      const ring: Array<Coordinate> = new Array(RING + 1);
      for (let step = 0; step <= RING; step++) ring[step] = [screenX[step]!, screenY[step]!];
      if (scaleY !== 1) {
        context.save();
        context.scale(1, scaleY);
      }
      const render = getRender();
      render.setStyle(shape);
      render.drawPolygon(new Polygon([ring]));
      if (scaleY !== 1) context.restore();
      return;
    }

    context.save();
    context.beginPath();
    context.moveTo(screenX[0]! * ratio, screenY[0]! * ratioY);
    for (let step = 1; step < RING; step++)
      context.lineTo(screenX[step]! * ratio, screenY[step]! * ratioY);
    context.closePath();
    if (fillColour !== null && fillColour !== undefined) {
      context.fillStyle = fillColour;
      context.fill();
    }
    if (stroke !== null && strokeColour !== null && strokeColour !== undefined) {
      context.strokeStyle = strokeColour;
      context.lineWidth = (stroke.getWidth() ?? 1) * ratio;
      context.lineCap = stroke.getLineCap() ?? "round";
      context.lineJoin = stroke.getLineJoin() ?? "round";
      context.miterLimit = stroke.getMiterLimit() ?? 10;
      const dash = stroke.getLineDash();
      if (dash !== null) {
        context.setLineDash(ratio === 1 ? dash : dash.map((part) => part * ratio));
        context.lineDashOffset = (stroke.getLineDashOffset() ?? 0) * ratio;
      }
      context.stroke();
    }
    context.restore();
  }

  #awaitImage(image: ImageStyle, state: ReturnType<ImageStyle["getImageState"]>): void {
    if (this.#waiting.has(image) || state === ImageState.ERROR) return;
    this.#waiting.add(image);
    image.listenImageChange(() => this.#map.render());
    if (state === ImageState.IDLE) image.load();
  }

  #resolveSprite(style: Style, ratio: number, pack = true): ResolvedSprite | undefined {
    const cached = this.#sprites.get(style);
    if (cached !== undefined) {
      if (pack && cached.slot === undefined) {
        const slot = this.#atlas.slotForImage(
          cached.img,
          cached.ox,
          cached.oy,
          cached.sw,
          cached.sh,
          cached.dw,
          cached.dh,
        );
        const packed = { ...cached, slot: slot ?? null };
        this.#sprites.set(style, packed);
        return packed;
      }
      return cached;
    }
    const image = style.getImage();
    if (image === null) return undefined;
    const state = image.getImageState();
    if (state !== ImageState.LOADED) {
      this.#awaitImage(image, state);
      return undefined;
    }
    const size = image.getSize();
    const anchor = image.getAnchor();
    const origin = image.getOrigin();
    if (!size || !anchor || !origin) return undefined;
    const imagePixelRatio = image.getPixelRatio(ratio);
    const img = image.getImage(ratio);
    if (!img) return undefined;
    const anchorX = anchor[0]! * imagePixelRatio;
    const anchorY = anchor[1]! * imagePixelRatio;
    const sw = size[0]! * imagePixelRatio;
    const sh = size[1]! * imagePixelRatio;
    const [scaleX = 1, scaleY = 1] = image.getScaleArray();
    const sx = (scaleX * ratio) / imagePixelRatio;
    const sy = (scaleY * ratio) / imagePixelRatio;
    const ox = origin[0]!;
    const oy = origin[1]!;
    const dw = sw * sx;
    const dh = sh * sy;
    const slot = pack
      ? (this.#atlas.slotForImage(img as CanvasImageSource, ox, oy, sw, sh, dw, dh) ?? null)
      : undefined;
    const resolved: ResolvedSprite = {
      image,
      img: img as CanvasImageSource,
      ox,
      oy,
      sw,
      sh,
      dx: -anchorX * sx,
      dy: -anchorY * sy,
      dw,
      dh,
      anchorX,
      anchorY,
      sx,
      sy,
      opacity: image.getOpacity(),
      slot,
    };
    this.#sprites.set(style, resolved);
    return resolved;
  }

  #sprite(
    style: Style,
    x: number,
    y: number,
    ratio: number,
    ratioY: number,
    scaleY: number,
    baseAlpha: number,
    getRender: () => CanvasImmediateRenderer,
  ): void {
    if (style.getText() !== null) {
      const image = style.getImage();
      if (image !== null) {
        const state = image.getImageState();
        if (state !== ImageState.LOADED) {
          this.#awaitImage(image, state);
          return;
        }
      }
      const context = this.#context;
      if (scaleY !== 1) {
        context.save();
        context.scale(1, scaleY);
      }
      const render = getRender();
      render.setStyle(style);
      render.drawPoint(new Point([x, y]));
      if (scaleY !== 1) context.restore();
      return;
    }
    const sprite = this.#resolveSprite(style, ratio);
    if (sprite === undefined) return;
    const context = this.#context;
    const rotation = sprite.image.getRotation();
    if (rotation === 0) {
      this.#drawSingle(sprite, Math.round(x * ratio), Math.round(y * ratioY), baseAlpha);
      return;
    }
    const opacity = sprite.opacity;
    if (opacity !== 1) context.globalAlpha = baseAlpha * opacity;
    context.save();
    context.translate(x * ratio, y * ratioY);
    context.rotate(rotation);
    context.scale(sprite.sx, sprite.sy);
    context.drawImage(
      sprite.img,
      sprite.ox,
      sprite.oy,
      sprite.sw,
      sprite.sh,
      -sprite.anchorX,
      -sprite.anchorY,
      sprite.sw,
      sprite.sh,
    );
    context.restore();
    if (opacity !== 1) context.globalAlpha = baseAlpha;
  }

  #labelCacheFor(layer: Layer): LabelCache {
    const look = layerLookVersion(layer);
    const badge = layerBadgeVersion(layer);
    const language = i18next.language;
    let cache = this.#labelCache.get(layer);
    if (cache === undefined) {
      cache = { look, badge, language, entries: new WeakMap() };
      this.#labelCache.set(layer, cache);
      return cache;
    }
    if (cache.look !== look || cache.badge !== badge || cache.language !== language) {
      cache.look = look;
      cache.badge = badge;
      cache.language = language;
      cache.entries = new WeakMap();
    }
    return cache;
  }

  #placeLabelOf(
    layer: Layer,
    feature: FeatureLike,
    text: string,
    cache: LabelCache,
    side: LabelSide,
  ): LabelCacheEntry {
    let sides = cache.entries.get(feature);
    if (sides === undefined) {
      sides = {};
      cache.entries.set(feature, sides);
    }
    const entry = sides[side];
    if (entry !== undefined) return entry;
    const style = placeLabelStyle(layer, feature, text, side, true);
    const created = { side, style, box: imageBox(style), sprite: undefined };
    sides[side] = created;
    return created;
  }

  // docs/ui.md section 7.6, Hubs. A lower tier covers fewer kinds of pins.
  #nameTier(
    name: RankedName,
    box: RestingBox,
    frame: Frame,
    choose: boolean,
    players: ReadonlyArray<RestingBox>,
    marks: ReadonlyArray<RestingBox>,
  ): number {
    const { item, place, hub } = name;
    const left = item.x + box[0] + LABEL_ROOM;
    const top = item.y + box[1] + LABEL_ROOM;
    const right = item.x + box[2] - LABEL_ROOM;
    const bottom = item.y + box[3] - LABEL_ROOM;
    if (choose) {
      if (left < 0 || top < 0 || right > frame.width || bottom > frame.height) return Infinity;
      for (const panel of this.#panels)
        if (intersects(left, top, right, bottom, panel)) return Infinity;
      for (const player of players)
        if (intersects(left, top, right, bottom, player)) return Infinity;
    }
    if (place.active) return 0;
    for (let j = 0; j < this.#nameCount; j++) {
      if (
        left < this.#nameR[j]! &&
        right > this.#nameL[j]! &&
        top < this.#nameB[j]! &&
        bottom > this.#nameT[j]!
      )
        return Infinity;
    }
    if (!choose) return 0;
    let tier = 0;
    const pad = isFastTravel(place.feature.pinType) ? LABEL_ROOM : 0;
    for (const other of this.#pinItems) {
      if (
        other === item ||
        left - pad >= other.x + other.maxX ||
        right + pad <= other.x + other.minX ||
        top - pad >= other.y + other.maxY ||
        bottom + pad <= other.y + other.minY
      )
        continue;
      const ink = (other.pinStyle!.ink ??= pinInkBox(other.layer, other.feature));
      if (!intersects(left - pad, top - pad, right + pad, bottom + pad, ink, other.x, other.y))
        continue;
      if (hub && yieldsToName(other.feature)) {
        tier = Math.max(tier, 1);
        continue;
      }
      const near = placeOf(other.layer, other.feature);
      if (
        near &&
        this.#suppressed.has(near.feature.id) &&
        this.#matcher.nameKey(near.text) === this.#matcher.nameKey(place.text)
      )
        continue;
      if (!hub || !near || !isFastTravel(near.feature.pinType)) return Infinity;
      const ranks = placeRanks(other.layer);
      const rank = ranks.scores.get(near.feature.id) ?? 0;
      if (rank >= name.rank) return Infinity;
      tier = Math.max(tier, ranks.top.has(near.feature.id) ? 3 : 2);
    }
    for (const mark of marks) {
      if (intersects(left - pad, top - pad, right + pad, bottom + pad, mark))
        return hub ? 4 : Infinity;
    }
    return tier;
  }

  #prepareNames(
    items: ReadonlyArray<Item>,
    ratio: number,
    choose: boolean,
    frame: Frame,
    resolution: number,
    plans: ReadonlyArray<LayerPlan>,
  ): void {
    const shown = choose ? new Map<FeatureLike, LabelSide>() : undefined;
    const ranked = this.#rankedNames;
    let rankedCount = 0;
    const shownPrev = this.#shownNames;
    let lastLayer: Layer | undefined;
    let ranks: ReturnType<typeof placeRanks> | undefined;
    let lastHovered: FeatureLike | undefined;
    for (let i = 0; i < items.length; i++) {
      const item = items[i]!;
      // Multi-pin clusters never carry a place name.
      if (item.isBadge) continue;
      if (item.layer !== lastLayer) {
        lastLayer = item.layer;
        ranks = placeRanks(item.layer);
        lastHovered = layerHovered(item.layer);
      }
      if (
        !choose &&
        item.order !== 0 &&
        item.feature !== lastHovered &&
        !shownPrev.has(item.feature)
      )
        continue;
      const place = placeOf(item.layer, item.feature);
      if (
        place === undefined ||
        !eligible(place, resolution <= MAX_RESOLUTION) ||
        (!choose && !place.active && !shownPrev.has(item.feature))
      )
        continue;
      const rank = place.active ? Infinity : (ranks!.scores.get(place.feature.id) ?? 0);
      const hub = ranks!.top.has(place.feature.id);
      const slot = ranked[rankedCount];
      if (slot === undefined) {
        ranked.push({ item, place, hub, rank });
      } else {
        slot.item = item;
        slot.place = place;
        slot.hub = hub;
        slot.rank = rank;
      }
      rankedCount++;
    }
    this.#nameCount = 0;
    if (shown !== undefined) this.#shownNames = shown;
    ranked.length = rankedCount;
    if (rankedCount === 0) return;
    if (rankedCount > 1) ranked.sort(byRankDesc);

    const players: Array<RestingBox> = [];
    const marks: Array<RestingBox> = [];
    if (choose) {
      this.#suppressed = this.#matcher.duplicateNames(ranked.map(({ place }) => place));
      for (const plan of plans) {
        if (plan.overlay === PLAYER_OVERLAY) {
          for (const { feature, x, y } of plan.items) {
            const box = playerBox(feature);
            if (box) players.push([x + box[0], y + box[1], x + box[2], y + box[3]]);
          }
        } else if (plan.overlay === OBJECTIVE_OVERLAY) {
          for (const { markStyle, x, y } of plan.items) {
            for (const style of markStyle!.spriteStyles) {
              const box = imageBox(style);
              if (box) marks.push([x + box[0], y + box[1], x + box[2], y + box[3]]);
            }
          }
        }
      }
    }

    this.#ensureNameCapacity(rankedCount);
    const nameL = this.#nameL;
    const nameT = this.#nameT;
    const nameR = this.#nameR;
    const nameB = this.#nameB;
    const nameFeatures = this.#nameFeatures;
    const drawn = this.#drawnLabels;
    let lastCacheLayer: Layer | undefined;
    let lastCache: LabelCache | undefined;

    for (let i = 0; i < rankedCount; i++) {
      const name = ranked[i]!;
      const { item, place } = name;
      if (this.#suppressed.has(place.feature.id)) continue;
      if (item.layer !== lastCacheLayer) {
        lastCacheLayer = item.layer;
        lastCache = this.#labelCacheFor(item.layer);
      }
      let entry: LabelCacheEntry | undefined;
      let best = Infinity;
      const held = place.active ? "below" : (shownPrev.get(item.feature) ?? "below");
      for (let n = 0; n < (choose ? SIDES.length : 1); n++) {
        const side = choose ? SIDES[n]! : held;
        const candidate = this.#placeLabelOf(
          item.layer,
          item.feature,
          place.text,
          lastCache!,
          side,
        );
        if (!candidate.box) continue;
        const tier = this.#nameTier(name, candidate.box, frame, choose, players, marks);
        if (tier < best) {
          entry = candidate;
          best = tier;
          if (best === 0) break;
        }
      }
      if (!entry) continue;
      const box = entry.box!;
      const left = item.x + box[0];
      const top = item.y + box[1];
      const right = item.x + box[2];
      const bottom = item.y + box[3];
      if (entry.sprite === undefined && entry.style.getText() === null) {
        const sprite = this.#resolveSprite(entry.style, ratio);
        if (sprite?.image.getRotation() === 0) entry.sprite = sprite;
      }
      const nameCount = this.#nameCount++;
      const slot = drawn[nameCount];
      if (slot === undefined) {
        drawn.push({ entry, x: item.x, y: item.y, active: place.active });
      } else {
        slot.entry = entry;
        slot.active = place.active;
        slot.x = item.x;
        slot.y = item.y;
      }
      nameFeatures[nameCount] = item.feature;
      nameL[nameCount] = left;
      nameT[nameCount] = top;
      nameR[nameCount] = right;
      nameB[nameCount] = bottom;
      shown?.set(item.feature, entry.side);
    }
  }

  #paintNames(
    ratio: number,
    ratioY: number,
    scaleY: number,
    getRender: () => CanvasImmediateRenderer,
    active: boolean | undefined,
  ): void {
    const count = this.#nameCount;
    if (count === 0) return;
    this.#context.globalAlpha = 1;
    const drawn = this.#drawnLabels;
    for (let i = 0; i < count; i++) {
      const { entry, x, y, active: lit } = drawn[i]!;
      if (active !== undefined && active !== lit) continue;
      if (entry.sprite !== undefined) {
        this.#drawSingle(entry.sprite, Math.round(x * ratio), Math.round(y * ratioY), 1);
      } else {
        this.#sprite(entry.style, x, y, ratio, ratioY, scaleY, 1, getRender);
      }
    }
  }
}

function centreOf(feature: FeatureLike): Coordinate | undefined {
  const geometry = feature.getGeometry();
  if (geometry instanceof Circle) return geometry.getCenter();
  return geometry instanceof Point ? geometry.getCoordinates() : undefined;
}

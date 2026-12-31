import Collection from "ol/Collection";
import Feature, { type FeatureLike } from "ol/Feature";
import type BaseLayer from "ol/layer/Base";
import Point from "ol/geom/Point";
import Polygon from "ol/geom/Polygon";
import type VectorLayer from "ol/layer/Vector";
import VectorSource from "ol/source/Vector";
import Style from "ol/style/Style";
import type { InteriorId, InteriorIndex } from "../data/schema.ts";
import { INDOOR_LAYER_Z, INDOOR_OVERLAY } from "../map/layer-order.ts";
import { SameOriginIcon } from "../map/same-origin-icon.ts";
import { ZoomFrozenLayer } from "../map/zoom-frozen-layer.ts";
import { RADIANS_PER_DEGREE, type PlanePoint } from "./model.ts";
import { isBuilding, pictureCorners, plansOf, settlementCaves, type Plan } from "./plans.ts";
import { hasFloorGeometryOnly } from "./scene-geometry.ts";

// Metres per screen pixel at which plans appear (docs/ui.md, 6.17).
export const CAVE_MAX_RESOLUTION = 1.5;
export const BUILDING_MAX_RESOLUTION = 0.5;
// A building's storey lets the street around it show faintly; a cave hides the land above it, and
// the cave in focus darkens a soft band round its passages (docs/ui.md, 6.17).
const BUILDING_OPACITY = 0.85;
export const SHADE_OPACITY = 0.7;
const SHADE_METRES = 16;
// Caves under buildings, and the plan in focus over both, so no house hides under an opaque cave.
const SHADE_Z = 0;
const CAVE_Z = 1;
const BUILDING_Z = 2;
const FOCUS_Z = 3;
// The shade is drawn small and stretched: a blur needs no detail.
const SHADE_MAX_PIXELS = 256;
// A wide blur thins out round a narrow passage; each pass draws the shade over itself, which gains
// its faint edge back while SHADE_OPACITY still caps the darkest point (docs/ui.md, 6.17).
const SHADE_PASSES = 3;

export const drawnAt = (plan: Plan, resolution: number): boolean =>
  resolution <= (isBuilding(plan) ? BUILDING_MAX_RESOLUTION : CAVE_MAX_RESOLUTION);

// A cave under a settlement that the URL's floor is not in: indoor maps never draw it (docs/ui.md,
// 6.17).
export const hiddenUnderTown = (index: InteriorIndex, plan: Plan, chosen: Plan | undefined) =>
  plan !== chosen && settlementCaves(index).has(plan.id);

// One drawn picture: a piece, or the extractor's joined picture of a whole level.
interface Drawn {
  readonly plan: Plan;
  readonly level: number;
  readonly underground: boolean;
  readonly minZ: number;
  readonly src: string;
  readonly width: number;
  readonly height: number;
  readonly centre: PlanePoint;
  readonly yaw: number;
  readonly metresPerPixel: number;
  readonly corners: ReadonlyArray<PlanePoint>;
}

function drawnPictures(index: InteriorIndex, baseUrl: string): ReadonlyArray<Drawn> {
  return plansOf(index).flatMap((plan) => {
    const underground = !isBuilding(plan);
    return plan.levels.flatMap((pieces, level): ReadonlyArray<Drawn> => {
      const joined = plan.images[level];
      if (joined !== undefined) {
        const halfW = (joined.image.width * joined.metresPerPixel) / 2;
        const halfH = (joined.image.height * joined.metresPerPixel) / 2;
        const { x, y } = joined.centre;
        return [
          {
            plan,
            level,
            underground,
            minZ: Math.min(...pieces.map(({ minZ }) => minZ)),
            src: baseUrl + joined.image.path,
            width: joined.image.width,
            height: joined.image.height,
            centre: joined.centre,
            yaw: 0,
            metresPerPixel: joined.metresPerPixel,
            corners: [
              { x: x - halfW, y: y - halfH },
              { x: x + halfW, y: y - halfH },
              { x: x + halfW, y: y + halfH },
              { x: x - halfW, y: y + halfH },
            ],
          },
        ];
      }
      return pieces
        .filter((floor) => !hasFloorGeometryOnly(floor))
        .map((floor) => ({
          plan,
          level,
          underground,
          minZ: floor.minZ,
          src: baseUrl + floor.image.path,
          width: floor.image.width,
          height: floor.image.height,
          centre: floor.centre,
          yaw: floor.yaw,
          metresPerPixel: floor.metresPerPixel,
          corners: pictureCorners(floor),
        }));
    });
  });
}

// The picture's drawn pixels, blurred and black, at most SHADE_MAX_PIXELS on a side.
async function shadeOf(
  drawn: Drawn,
): Promise<{ readonly canvas: HTMLCanvasElement; readonly perPixel: number }> {
  const image = new Image();
  image.src = drawn.src;
  await image.decode();
  const scale = Math.min(1, SHADE_MAX_PIXELS / Math.max(image.naturalWidth, image.naturalHeight));
  const perPixel = drawn.metresPerPixel / scale;
  const blur = SHADE_METRES / perPixel;
  const pad = Math.ceil(2 * blur);
  const width = Math.ceil(image.naturalWidth * scale);
  const height = Math.ceil(image.naturalHeight * scale);
  const canvas = document.createElement("canvas");
  canvas.width = width + 2 * pad;
  canvas.height = height + 2 * pad;
  const context = canvas.getContext("2d");
  if (context === null) throw new Error("a canvas without a 2d context");
  context.filter = `blur(${blur}px)`;
  context.drawImage(image, pad, pad, width, height);
  context.filter = "none";
  for (let pass = 0; pass < SHADE_PASSES; pass += 1) context.drawImage(canvas, 0, 0);
  context.globalCompositeOperation = "source-in";
  context.fillStyle = "#000";
  context.fillRect(0, 0, canvas.width, canvas.height);
  return { canvas, perPixel };
}

// One picture as the GL layer draws it (src/map/gl/plans.ts): the icon the canvas path draws.
export interface PlanPicture {
  readonly src: string;
  readonly width: number;
  readonly height: number;
  readonly centre: PlanePoint;
  readonly metresPerPixel: number;
  // Clockwise on the screen, as the icon's rotation.
  readonly rotation: number;
  readonly opacity: number;
  readonly building: boolean;
  // Metres from the centre to the farthest corner.
  readonly reach: number;
}

export interface PlanShade {
  readonly canvas: HTMLCanvasElement;
  // Metres per pixel of the shade's canvas.
  readonly perPixel: number;
}

export interface ShownPicture {
  readonly picture: PlanPicture;
  readonly chosen: boolean;
  // The focused cave's shade, once made; drawn under every cave.
  readonly shade: PlanShade | undefined;
}

// What the overlay shows, in drawing order; a new object whenever it changes.
export interface PlanScene {
  readonly shown: ReadonlyArray<ShownPicture>;
}

const scenes = new WeakMap<BaseLayer, () => PlanScene>();

// The plans the indoor overlay shows now, for the GL layer that draws them instead of its canvas.
export const planScene = (layer: BaseLayer): PlanScene | undefined => scenes.get(layer)?.();

export interface IndoorOverlay {
  readonly layer: VectorLayer<VectorSource<Feature<Polygon>>>;
  // The level drawn of each plan, wherever its zoom limit is reached; a plan missing from the map
  // is not drawn.
  readonly show: (
    levels: ReadonlyMap<InteriorId, number>,
    focus: InteriorId | undefined,
    chosen?: InteriorId,
  ) => void;
}

export function createIndoorOverlay(
  index: InteriorIndex,
  baseUrl: string,
  minResolution: number,
): IndoorOverlay {
  const pictures = drawnPictures(index, baseUrl);
  // OpenLayers drops a picture whose centre lies outside the view grown by renderBuffer pixels, so
  // the buffer reaches the farthest corner of the largest picture at the closest zoom.
  const reach = Math.max(
    0,
    ...pictures.flatMap(({ centre, corners }) =>
      corners.map(({ x, y }) => Math.hypot(x - centre.x, y - centre.y)),
    ),
  );
  interface Entry {
    readonly drawn: Drawn;
    readonly picture: PlanPicture;
    readonly feature: Feature<Polygon>;
    readonly style: Style;
    shade:
      | { readonly style: Style; readonly perPixel: number; readonly canvas: HTMLCanvasElement }
      | "loading"
      | undefined;
    // The last answer, kept while neither the overlay's state nor the resolution changed.
    version: number;
    resolution: number;
    answer: Style | Array<Style> | undefined;
  }
  const entries = pictures.map((drawn): Entry => {
    // The picture's rectangle is the feature's geometry; the style draws the picture at its centre.
    const ring = drawn.corners.map(({ x, y }) => [x, y]);
    const feature = new Feature(new Polygon([[...ring, ...ring.slice(0, 1)]]));
    // The game turns the picture by −yaw on a screen whose y points down (docs/data-sources.md).
    const rotation = -drawn.yaw * RADIANS_PER_DEGREE;
    const icon = new SameOriginIcon({
      src: drawn.src,
      rotation,
      opacity: drawn.underground ? 1 : BUILDING_OPACITY,
    });
    const centre = new Point([drawn.centre.x, drawn.centre.y]);
    const style = new Style({ image: icon, geometry: centre });
    return {
      drawn,
      picture: {
        src: drawn.src,
        width: drawn.width,
        height: drawn.height,
        centre: drawn.centre,
        metresPerPixel: drawn.metresPerPixel,
        rotation,
        opacity: drawn.underground ? 1 : BUILDING_OPACITY,
        building: !drawn.underground,
        reach: Math.max(
          ...drawn.corners.map(({ x, y }) => Math.hypot(x - drawn.centre.x, y - drawn.centre.y)),
        ),
      },
      feature,
      style,
      shade: undefined,
      version: -1,
      resolution: 0,
      answer: undefined,
    };
  });
  const entryOf = new Map<FeatureLike, Entry>(entries.map((entry) => [entry.feature, entry]));
  // Higher pieces over lower ones, as the dialog draws them: sorted once here, so the layer, which
  // draws its source's features in their order, sorts nothing per frame.
  const ordered = entries.toSorted((a, b) => a.drawn.minZ - b.drawn.minZ);
  // Every change to what the style answers bumps the version, which drops the kept answers.
  let version = 0;
  let shownVersion = 0;
  const startShade = (entry: Entry) => {
    entry.shade = "loading";
    shadeOf(entry.drawn).then(
      ({ canvas, perPixel }) => {
        const image = new SameOriginIcon({
          img: canvas,
          size: [canvas.width, canvas.height],
          rotation: -entry.drawn.yaw * RADIANS_PER_DEGREE,
          opacity: SHADE_OPACITY,
        });
        const geometry = new Point([entry.drawn.centre.x, entry.drawn.centre.y]);
        entry.shade = {
          style: new Style({ image, geometry, zIndex: SHADE_Z }),
          perPixel,
          canvas,
        };
        version += 1;
        layer.changed();
      },
      // A picture that fails to load draws nothing, so it needs no shade either.
      () => {},
    );
  };
  let focus: InteriorId | undefined;
  let chosen: InteriorId | undefined;
  const answer = (entry: Entry, resolution: number): Style | Array<Style> | undefined => {
    const { drawn, style } = entry;
    if (!drawnAt(drawn.plan, resolution)) return undefined;
    style.getImage()?.setScale(drawn.metresPerPixel / resolution);
    const inFocus = drawn.plan.id === focus;
    style.setZIndex(inFocus ? FOCUS_Z : drawn.underground ? CAVE_Z : BUILDING_Z);
    if (!drawn.underground || !inFocus) return style;
    if (entry.shade === undefined) startShade(entry);
    if (entry.shade === undefined || entry.shade === "loading") return style;
    entry.shade.style.getImage()?.setScale(entry.shade.perPixel / resolution);
    return [entry.shade.style, style];
  };
  // Only the pictures of the levels shown are in the source; the layer collects nothing else.
  const shownFeatures = new Collection<Feature<Polygon>>();
  // Step 0 keeps zoom-frame picture scaling while reusing the pan replay across drag/fling frames.
  const layer = new ZoomFrozenLayer(
    {
      // Without a spatial index the source hands the layer its features in the order added.
      source: new VectorSource({ features: shownFeatures, useSpatialIndex: false }),
      zIndex: INDOOR_LAYER_Z,
      // OpenLayers excludes the upper bound, while drawnAt includes the cave limit.
      maxResolution: CAVE_MAX_RESOLUTION + Number.EPSILON,
      updateWhileInteracting: true,
      renderBuffer: Math.ceil(reach / minResolution),
      style: (feature, resolution) => {
        const entry = entryOf.get(feature);
        if (entry === undefined) return undefined;
        if (entry.version !== version || entry.resolution !== resolution) {
          entry.answer = answer(entry, resolution);
          entry.version = version;
          entry.resolution = resolution;
        }
        return entry.answer;
      },
    },
    0,
  );
  // Left undefined, OpenLayers sorts the features by creation on every frame; its options take no
  // null, its setter does.
  layer.setRenderOrder(null);
  layer.set("overlay", INDOOR_OVERLAY);
  // OpenLayers' order: by z-index, then in the source's order, which `ordered` already holds.
  let scene:
    | { readonly version: number; readonly shownVersion: number; readonly made: PlanScene }
    | undefined;
  scenes.set(layer, () => {
    if (scene?.version === version && scene.shownVersion === shownVersion) return scene.made;
    const shown = shownFeatures.getArray().flatMap((feature) => {
      const entry = entryOf.get(feature);
      return entry === undefined ? [] : [entry];
    });
    const zOf = ({ drawn }: Entry) =>
      drawn.plan.id === focus ? FOCUS_Z : drawn.underground ? CAVE_Z : BUILDING_Z;
    const sorted = shown.toSorted((a, b) => zOf(a) - zOf(b));
    const made: PlanScene = {
      shown: sorted.map((entry) => {
        const shaded = entry.drawn.underground && entry.drawn.plan.id === focus;
        if (shaded && entry.shade === undefined) startShade(entry);
        const shade = typeof entry.shade === "object" ? entry.shade : undefined;
        return {
          picture: entry.picture,
          chosen: entry.drawn.plan.id === chosen,
          shade: shaded && shade !== undefined ? shade : undefined,
        };
      }),
    };
    scene = { version, shownVersion, made };
    return made;
  });
  return {
    layer,
    show: (levels, inFocus, selected) => {
      const wanted = ordered.filter(({ drawn }) => levels.get(drawn.plan.id) === drawn.level);
      const now = shownFeatures.getArray();
      if (wanted.length !== now.length || wanted.some(({ feature }, at) => now[at] !== feature)) {
        shownFeatures.clear();
        shownFeatures.extend(wanted.map(({ feature }) => feature));
        shownVersion += 1;
        // Drawn by the GL layer, the overlay draws nothing that would tell the map to render.
        layer.changed();
      }
      if (focus === inFocus && chosen === selected) return;
      chosen = selected;
      focus = inFocus;
      version += 1;
      layer.changed();
    },
  };
}

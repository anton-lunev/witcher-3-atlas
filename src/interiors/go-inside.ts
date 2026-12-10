import type OlMap from "ol/Map";
import type { Coordinate } from "ol/coordinate";
import { boundingExtent, type Extent } from "ol/extent";
import { prefersReducedMotion, MOVE_DURATION_MS } from "../map/motion.ts";
import { CLUSTER_FIT_PADDING } from "../map/selection.ts";
import { BUILDING_MAX_RESOLUTION, CAVE_MAX_RESOLUTION } from "./overlay.ts";
import { isBuilding, planExtent, type Plan } from "./plans.ts";

// Top, right, bottom, left in CSS px, as OpenLayers orders padding.
type Padding = readonly [number, number, number, number];

// docs/ui.md, 6.17, Go inside: the room kept between a plan and a panel, and the least room an axis
// must leave open; with less, that axis ignores its panels.
const PANEL_GUTTER = 16;
const LEAST_OPEN = 96;

// The panels marked `data-map-cover` that lie over the map, each with the side it names.
const SIDES = ["top", "right", "bottom", "left"];

interface Cover {
  readonly side: number;
  readonly rect: DOMRect;
}

function mapCovers(map: OlMap): { readonly box: DOMRect; readonly covers: ReadonlyArray<Cover> } {
  const target = map.getTargetElement();
  if (!(target instanceof HTMLElement)) return { box: new DOMRect(), covers: [] };
  const box = target.getBoundingClientRect();
  const covers = [...document.querySelectorAll("[data-map-cover]")].flatMap((cover) => {
    const rect = cover.getBoundingClientRect();
    const { position } = getComputedStyle(cover);
    const side = SIDES.indexOf(cover.getAttribute("data-map-cover") ?? "");
    const over =
      side >= 0 &&
      (position === "absolute" || position === "fixed") &&
      rect.width > 0 &&
      rect.height > 0 &&
      rect.right > box.left &&
      rect.left < box.right &&
      rect.bottom > box.top &&
      rect.top < box.bottom;
    return over ? [{ side, rect }] : [];
  });
  return { box, covers };
}

// How far the panels reach into the map from each side; only the camera's padding uses it, as a
// corner inset such as the overview would otherwise count as covering its whole side.
function coveredRoom(map: OlMap): ReadonlyArray<number> {
  const room = [0, 0, 0, 0];
  const { box, covers } = mapCovers(map);
  for (const { side, rect } of covers) {
    const reach = [
      rect.bottom - box.top,
      box.right - rect.left,
      box.bottom - rect.top,
      rect.right - box.left,
    ][side];
    room[side] = Math.max(room[side] ?? 0, reach ?? 0);
  }
  return room;
}

export function coveredPadding(map: OlMap, width: number, height: number): Padding {
  const [top = 0, right = 0, bottom = 0, left = 0] = coveredRoom(map).map((room) =>
    Math.max(CLUSTER_FIT_PADDING, room === 0 ? 0 : room + PANEL_GUTTER),
  );
  const across = width - left - right >= LEAST_OPEN;
  const down = height - top - bottom >= LEAST_OPEN;
  return [
    down ? top : CLUSTER_FIT_PADDING,
    across ? right : CLUSTER_FIT_PADDING,
    down ? bottom : CLUSTER_FIT_PADDING,
    across ? left : CLUSTER_FIT_PADDING,
  ];
}

// The middle half of the part of the map no panel covers, where "Go inside" puts a plan; a half,
// not a point, so the plan stays there when the card that pushed it up closes.
export function openMiddle(map: OlMap): Extent | undefined {
  const size = map.getSize();
  if (size === undefined) return undefined;
  const [width = 0, height = 0] = size;
  const [top, right, bottom, left] = coveredPadding(map, width, height);
  const quarterWidth = (width - left - right) / 4;
  const quarterHeight = (height - top - bottom) / 4;
  const corners = [
    [left + quarterWidth, top + quarterHeight],
    [width - right - quarterWidth, top + quarterHeight],
    [width - right - quarterWidth, height - bottom - quarterHeight],
    [left + quarterWidth, height - bottom - quarterHeight],
  ].flatMap((pixel) => {
    const coordinate = map.getCoordinateFromPixel(pixel);
    return coordinate === null ? [] : [coordinate];
  });
  return corners.length === 4 ? boundingExtent(corners) : undefined;
}

// The view centre that puts `coordinate` at `position` on a turned view, as OpenLayers' centerOn.
function centreFor(
  coordinate: Coordinate,
  size: readonly [number, number],
  position: readonly [number, number],
  resolution: number,
  rotation: number,
): Coordinate {
  const [x = 0, y = 0] = coordinate;
  const cos = Math.cos(-rotation);
  const sin = Math.sin(-rotation);
  const turnedX = x * cos - y * sin + (size[0] / 2 - position[0]) * resolution;
  const turnedY = y * cos + x * sin + (position[1] - size[1] / 2) * resolution;
  return [turnedX * cos + turnedY * sin, turnedY * cos - turnedX * sin];
}

// Fits the plan into the part of the map no panel covers, but never zooms out past the zoom that
// draws it, so a big cave such as the Novigrad sewers lands drawn with its middle in view.
export function flyInside(map: OlMap, plan: Plan): void {
  const extent = planExtent(plan);
  const size = map.getSize();
  if (extent === undefined || size === undefined) return;
  const view = map.getView();
  const [width = 0, height = 0] = size;
  const [top, right, bottom, left] = coveredPadding(map, width, height);
  const openWidth = width - left - right;
  const openHeight = height - top - bottom;
  const fit = view.getResolutionForExtent(
    [...extent],
    [Math.max(1, openWidth), Math.max(1, openHeight)],
  );
  const limit = isBuilding(plan) ? BUILDING_MAX_RESOLUTION : CAVE_MAX_RESOLUTION;
  // The view's zoom levels that draw the plan, coarsest first: the finest that shows it whole, else
  // the coarsest, where a plan too big for the open part shows its middle.
  const drawn = (view.getResolutions() ?? []).filter((level) => level <= limit);
  const resolution = drawn.findLast((level) => level >= fit) ?? drawn[0] ?? view.getMinResolution();
  const center = centreFor(
    [(extent[0] + extent[2]) / 2, (extent[1] + extent[3]) / 2],
    [width, height],
    [left + openWidth / 2, top + openHeight / 2],
    resolution,
    view.getRotation(),
  );
  if (prefersReducedMotion()) {
    view.setCenter(center);
    view.setResolution(resolution);
  } else {
    view.animate({ center, resolution, duration: MOVE_DURATION_MS });
  }
}

// Where `coordinate` lies: in the part of the map no panel covers, under a panel (or within the
// gutter of an edge), or off the map.
export type OpenPlace = "open" | "covered" | "off";

function openRoom(map: OlMap): {
  readonly size: readonly [number, number];
  readonly room: readonly [number, number, number, number];
  readonly across: boolean;
  readonly down: boolean;
} {
  const [width = 0, height = 0] = map.getSize() ?? [];
  const [top = 0, right = 0, bottom = 0, left = 0] = coveredRoom(map).map((reach) =>
    reach === 0 ? PANEL_GUTTER : reach + PANEL_GUTTER,
  );
  return {
    size: [width, height],
    room: [top, right, bottom, left],
    across: width - left - right >= LEAST_OPEN,
    down: height - top - bottom >= LEAST_OPEN,
  };
}

// Judged by each panel's own box, grown by the gutter, so the strip beside a corner inset is open.
export function openPlace(map: OlMap, coordinate: Coordinate): OpenPlace {
  const pixel = map.getPixelFromCoordinate([...coordinate]);
  if (pixel === null || map.getSize() === undefined) return "off";
  const { size, across, down } = openRoom(map);
  const [width, height] = size;
  const [x = 0, y = 0] = pixel;
  if (x < 0 || x > width || y < 0 || y > height) return "off";
  const nearEdge =
    (across && (x < PANEL_GUTTER || x > width - PANEL_GUTTER)) ||
    (down && (y < PANEL_GUTTER || y > height - PANEL_GUTTER));
  const { box, covers } = mapCovers(map);
  const left = box.left + x;
  const top = box.top + y;
  const under = covers.some(
    ({ side, rect }) =>
      (side % 2 === 1 ? across : down) &&
      left >= rect.left - PANEL_GUTTER &&
      left <= rect.right + PANEL_GUTTER &&
      top >= rect.top - PANEL_GUTTER &&
      top <= rect.bottom + PANEL_GUTTER,
  );
  return nearEdge || under ? "covered" : "open";
}

// Puts `coordinate` in the middle of the part of the map no panel covers (docs/ui.md section 9.5).
export function showInOpen(map: OlMap, coordinate: Coordinate): void {
  const view = map.getView();
  const resolution = view.getResolution();
  if (resolution === undefined || map.getSize() === undefined) return;
  const { size, room, across, down } = openRoom(map);
  const [width, height] = size;
  const [top, right, bottom, left] = room;
  const middle: [number, number] = [
    across ? left + (width - left - right) / 2 : width / 2,
    down ? top + (height - top - bottom) / 2 : height / 2,
  ];
  const center = centreFor(coordinate, size, middle, resolution, view.getRotation());
  view.cancelAnimations();
  if (prefersReducedMotion()) view.setCenter(center);
  else view.animate({ center, duration: MOVE_DURATION_MS });
}

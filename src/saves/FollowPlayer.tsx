import { useAtom, useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useEffectEvent, useRef } from "react";
import type { RegionId } from "../data/schema.ts";
import type OlMap from "ol/Map";
import { coveredPadding } from "../interiors/go-inside.ts";
import { useMap } from "../map/MapContext.ts";
import { moveAndZoomTo, moveTo } from "../map/motion.ts";
import { parseRegionSearch } from "../state/url.ts";
import { useLayout } from "../ui/layout.ts";
import { followPlayerAtom, shownSaveAtom } from "./save-view.ts";

// A centre within this many CSS px of the player still counts as on it: the view rounds the
// centre and may hold it inside the region's extent.
const ON_PLAYER_PX = 2;
// The first follow in a region zooms in to this level when the view is further out (docs/ui.md
// 6.26).
const FOLLOW_ZOOM = 2;

// The view centre that puts a point in the middle of the map the panels leave open, as OpenLayers'
// centerOn does for a turned view. Under the phone's sheet the window's middle is not in view.
function centreInOpen(
  map: OlMap,
  [x, y]: readonly [number, number],
  resolution: number,
): [number, number] {
  const [width = 0, height = 0] = map.getSize() ?? [];
  const [top, right, bottom, left] = coveredPadding(map, width, height);
  const rotation = map.getView().getRotation();
  const cos = Math.cos(-rotation);
  const sin = Math.sin(-rotation);
  const turnedX =
    x * cos - y * sin + (width / 2 - (left + (width - left - right) / 2)) * resolution;
  const turnedY = y * cos + x * sin + (top + (height - top - bottom) / 2 - height / 2) * resolution;
  return [turnedX * cos + turnedY * sin, turnedY * cos - turnedX * sin];
}

// Follow player (docs/ui.md 6.26): each new snapshot centres the map on the player at the current
// zoom, switching region when needed; on a phone the player sits in the part the sheet leaves open.
// A move that leaves the player, or a selection, turns it off; the zoom buttons zoom about the
// centre, so they keep it on.
export function FollowPlayer(props: {
  readonly region: RegionId;
  readonly selected: string | undefined;
}): null {
  const map = useMap();
  const navigate = useNavigate();
  const [follow, setFollow] = useAtom(followPlayerAtom);
  const source = useAtomValue(shownSaveAtom);
  const player = source?.player;
  const target = player?.region;
  const x = player?.x;
  const y = player?.y;
  const synced = source?.syncedAt;
  const layout = useLayout();

  // The region the map has followed the player in since Follow went on.
  const placed = useRef<RegionId | undefined>(undefined);
  // The centre the last placement asked for, which the view may hold inside the region's extent.
  const placedCentre = useRef<ReadonlyArray<number> | undefined>(undefined);
  const goTo = useEffectEvent((region: RegionId, centre: readonly [number, number]) => {
    if (region !== props.region) {
      // Another region's resolutions mean nothing here: it opens at its own last view, and the
      // first follow there places the camera.
      void navigate({
        to: "/$region",
        params: { region },
        search: parseRegionSearch({ x: centre[0], y: centre[1] }),
        replace: true,
      });
      return;
    }
    const view = map.getView();
    const first = placed.current !== region;
    placed.current = region;
    const zoom = view.getZoom();
    const into = Math.min(FOLLOW_ZOOM, view.getMaxZoom() - 1);
    const zoomIn = first && zoom !== undefined && zoom < into;
    const resolution = zoomIn ? view.getResolutionForZoom(into) : view.getResolution();
    // Desktop panels are drawn over a map the user can pan; only the phone's sheet and side panel
    // hide the window's middle.
    const aim =
      layout === "desktop" || resolution === undefined
        ? centre
        : centreInOpen(map, centre, resolution);
    placedCentre.current =
      resolution === undefined ? aim : view.getConstrainedCenter([...aim], resolution);
    if (zoomIn) moveAndZoomTo(view, aim, into);
    else moveTo(view, aim);
  });
  useEffect(() => {
    if (!follow) placed.current = undefined;
    if (!follow || target === undefined || x === undefined || y === undefined) return;
    goTo(target, [x, y]);
  }, [follow, target, x, y, synced]);

  const leftPlayer = useEffectEvent((): boolean => {
    const view = map.getView();
    const centre = view.getCenter();
    const resolution = view.getResolution();
    if (target !== props.region || x === undefined || y === undefined) return false;
    if (centre === undefined || resolution === undefined || view.getAnimating()) return false;
    const [cx = 0, cy = 0] = centre;
    const [px = x, py = y] = placedCentre.current ?? [];
    return Math.hypot(cx - px, cy - py) / resolution > ON_PLAYER_PX;
  });
  useEffect(() => {
    if (!follow) return;
    const stop = () => {
      if (leftPlayer()) setFollow(false);
    };
    map.on("moveend", stop);
    return () => map.un("moveend", stop);
  }, [map, follow, setFollow]);

  const lastSelected = useRef(props.selected);
  useEffect(() => {
    const changed = lastSelected.current !== props.selected;
    lastSelected.current = props.selected;
    if (changed && props.selected !== undefined && follow) setFollow(false);
  }, [props.selected, follow, setFollow]);
  return null;
}

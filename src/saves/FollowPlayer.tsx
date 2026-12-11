import { useAtom, useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useEffectEvent, useRef } from "react";
import type { RegionId } from "../data/schema.ts";
import { useMap } from "../map/MapContext.ts";
import { moveAndZoomTo, moveTo } from "../map/motion.ts";
import { parseRegionSearch } from "../state/url.ts";
import { followPlayerAtom, shownSaveAtom } from "./save-view.ts";

// A centre within this many CSS px of the player still counts as on it: the view rounds the
// centre and may hold it inside the region's extent.
const ON_PLAYER_PX = 2;
// The first follow in a region zooms in to this level when the view is further out (docs/ui.md
// 6.26).
const FOLLOW_ZOOM = 2;

// Follow player (docs/ui.md 6.26): each new snapshot centres the map on the player at the current
// zoom, switching region when needed. A move that leaves the player, or a selection, turns it off;
// the zoom buttons zoom about the centre, so they keep it on.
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

  // The region the map has followed the player in since Follow went on.
  const placed = useRef<RegionId | undefined>(undefined);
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
    if (first && zoom !== undefined && zoom < into) moveAndZoomTo(view, centre, into);
    else moveTo(view, centre);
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
    return Math.hypot(cx - x, cy - y) / resolution > ON_PLAYER_PX;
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

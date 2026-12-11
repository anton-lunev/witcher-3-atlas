import { useAtom, useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useEffectEvent, useRef } from "react";
import type { RegionId } from "../data/schema.ts";
import { useMap } from "../map/MapContext.ts";
import { moveTo } from "../map/motion.ts";
import { parseRegionSearch } from "../state/url.ts";
import { followPlayerAtom, shownSaveAtom } from "./save-view.ts";

// A centre within this many CSS px of the player still counts as on it: the view rounds the
// centre and may hold it inside the region's extent.
const ON_PLAYER_PX = 2;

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

  const goTo = useEffectEvent((region: RegionId, centre: readonly [number, number]) => {
    const view = map.getView();
    if (region === props.region) {
      moveTo(view, centre);
      return;
    }
    void navigate({
      to: "/$region",
      params: { region },
      search: parseRegionSearch({ x: centre[0], y: centre[1], res: view.getResolution() }),
    });
  });
  useEffect(() => {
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

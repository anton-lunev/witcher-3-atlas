import type { ReactNode } from "react";
import type { RegionId } from "../data/schema.ts";
import { FollowPlayer } from "../saves/FollowPlayer.tsx";
import { PlayerMarker } from "../saves/PlayerMarker.tsx";

export function SaveMapLayers(props: {
  readonly region: RegionId;
  readonly selected: string | undefined;
}): ReactNode {
  return (
    <>
      <PlayerMarker region={props.region} />
      <FollowPlayer region={props.region} selected={props.selected} />
    </>
  );
}

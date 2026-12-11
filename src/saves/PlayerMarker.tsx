import { useAtomValue } from "@effect/atom-react";
import { Effect } from "effect";
import { Atom } from "effect/reactivity";
import { useEffect, useState } from "react";
import {
  atlasRuntime,
  MANIFEST_IDLE,
  pinSymbolsAtom,
  successOf,
  useOptionalDataAtom,
} from "../data/atlas-data.ts";
import type { RegionId } from "../data/schema.ts";
import { useMap } from "../map/MapContext.ts";
import { artFile, artScale, usePixelRatio } from "../ui/gameUi.tsx";
import { createPlayerLayer, type PlayerArt, setPlayer } from "./player-layer.ts";
import { shownSaveAtom } from "./save-view.ts";

const PLAYER_SYMBOL = "Player";

const playerArtAtom = Atom.family((scale: number) =>
  atlasRuntime
    .atom((get) =>
      Effect.gen(function* () {
        const file = yield* get.result(pinSymbolsAtom);
        const symbol = file?.symbols.find(({ id }) => id === PLAYER_SYMBOL);
        if (symbol === undefined) return undefined;
        const image = new Image();
        image.src = `${import.meta.env.BASE_URL}${artFile(symbol.map.files, scale)}`;
        yield* Effect.tryPromise(() => image.decode());
        const art: PlayerArt = { picture: symbol.map, image };
        return art;
      }).pipe(Effect.orElseSucceed(() => undefined)),
    )
    .pipe(Atom.setIdleTTL(MANIFEST_IDLE)),
);

// The chosen save's position, on the map of the region its world maps to (docs/ui.md 6.26).
export function PlayerMarker(props: { readonly region: RegionId }): null {
  const map = useMap();
  const player = useAtomValue(shownSaveAtom)?.player;
  const here = player !== undefined && player.region === props.region;
  const art = successOf(useOptionalDataAtom(here, playerArtAtom(artScale(usePixelRatio()))));
  const [layer] = useState(createPlayerLayer);
  useEffect(() => {
    map.addLayer(layer);
    return () => {
      map.removeLayer(layer);
    };
  }, [map, layer]);
  const x = here ? player.x : undefined;
  const y = here ? player.y : undefined;
  const yaw = here ? player.yaw : undefined;
  useEffect(() => {
    setPlayer(
      layer,
      x === undefined || y === undefined || yaw === undefined ? undefined : { x, y, yaw },
      art,
    );
  }, [layer, x, y, yaw, art]);
  return null;
}

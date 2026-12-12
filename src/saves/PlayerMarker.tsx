import { useAtomValue } from "@effect/atom-react";
import { Effect } from "effect";
import { AsyncResult, Atom } from "effect/reactivity";
import { useEffect, useState } from "react";
import {
  atlasRuntime,
  isSettledFailure,
  MANIFEST_IDLE,
  pinSymbolsAtom,
  successOf,
  useOptionalDataAtom,
} from "../data/atlas-data.ts";
import { useTranslation } from "react-i18next";
import type { RegionId } from "../data/schema.ts";
import { useMap } from "../map/MapContext.ts";
import { refreshWhenMapTokensReady } from "../map/tokens.ts";
import { artFile, artScale, usePixelRatio } from "../ui/gameUi.tsx";
import { createPlayerLayer, playerArt, setPlayer } from "./player-layer.ts";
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
        return playerArt(image, symbol.map);
      }).pipe(Effect.orElseSucceed(() => undefined)),
    )
    .pipe(Atom.setIdleTTL(MANIFEST_IDLE)),
);

// The chosen save's position, on the map of the region its world maps to (docs/ui.md 6.26).
export function PlayerMarker(props: { readonly region: RegionId }): null {
  const map = useMap();
  const { t } = useTranslation();
  const label = t("save.playerMarker");
  const player = useAtomValue(shownSaveAtom)?.player;
  const here = player !== undefined && player.region === props.region;
  const artResult = useOptionalDataAtom(here, playerArtAtom(artScale(usePixelRatio())));
  // Nothing until the art has loaded or failed, so the fallback triangle never flashes first.
  const settled = AsyncResult.isSuccess(artResult) || isSettledFailure(artResult);
  const art = successOf(artResult);
  const [layer] = useState(createPlayerLayer);
  useEffect(() => {
    map.addLayer(layer);
    return () => {
      map.removeLayer(layer);
    };
  }, [map, layer]);
  const drawn = here && settled;
  const x = drawn ? player.x : undefined;
  const y = drawn ? player.y : undefined;
  const yaw = drawn ? player.yaw : undefined;
  useEffect(() => {
    const spot =
      x === undefined || y === undefined || yaw === undefined ? undefined : { x, y, yaw };
    const draw = () => setPlayer(layer, spot, art, label);
    draw();
    if (spot !== undefined && document.fonts.status === "loading")
      return refreshWhenMapTokensReady(draw);
  }, [layer, x, y, yaw, art, label]);
  return null;
}

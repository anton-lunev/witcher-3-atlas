import { Effect } from "effect";
import { Atom } from "effect/reactivity";
import { AtlasData, MANIFEST_IDLE, atlasRuntime, fetchJson } from "../data/atlas-data.ts";
import { type Feature, GwentFile, type GwentPlayer } from "../data/schema.ts";

// No request, and undefined, when the entry names no Gwent file.
export const gwentAtom = atlasRuntime
  .atom(
    Effect.gen(function* () {
      const file = (yield* (yield* AtlasData).entry).gwent;
      return file === undefined
        ? undefined
        : yield* fetchJson(`${import.meta.env.BASE_URL}${file}`, GwentFile);
    }),
  )
  .pipe(Atom.setIdleTTL(MANIFEST_IDLE));

export function playerOfFeature(
  gwent: GwentFile | undefined,
  feature: Feature,
): GwentPlayer | undefined {
  return gwent?.players.find((player) => player.features.includes(feature.id));
}

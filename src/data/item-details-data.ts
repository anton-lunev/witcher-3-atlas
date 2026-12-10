import { Effect } from "effect";
import { Atom } from "effect/reactivity";
import { MANIFEST_IDLE, atlasRuntime, fetchJson } from "./atlas-data.ts";
import { ItemDetailsFile } from "./schema.ts";

// One tooltip shard, requested when a tooltip of one of its items opens.
export const itemDetailsAtom = Atom.family((path: string) =>
  atlasRuntime
    .atom(Effect.suspend(() => fetchJson(`${import.meta.env.BASE_URL}${path}`, ItemDetailsFile)))
    .pipe(Atom.setIdleTTL(MANIFEST_IDLE)),
);

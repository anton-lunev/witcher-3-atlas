import { Atom } from "effect/reactivity";
import type { InteriorId } from "../data/schema.ts";

// What indoor maps draw, for the map's layers: the level of each plan drawn at the current zoom,
// empty while indoor maps are off or zoomed out. A pin whose plan is drawn at another level is
// on a level the map does not show.
export const shownLevelsAtom = Atom.make<ReadonlyMap<InteriorId, number>>(new Map()).pipe(
  Atom.keepAlive,
);

// The plan under the view's centre while indoor maps draw it.
export const focusedPlanAtom = Atom.make<InteriorId | undefined>(undefined).pipe(Atom.keepAlive);

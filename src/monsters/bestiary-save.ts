import { Atom } from "effect/reactivity";
import type { BestiaryId } from "../data/schema.ts";

export interface BestiarySave {
  readonly known: ReadonlySet<BestiaryId>;
  readonly unlocked: ReadonlySet<string>;
  readonly upscaled?: ((entry: BestiaryId, level: number) => number | undefined) | undefined;
}

// Undefined leaves the save filter disabled. An empty set still represents a linked save.
export const bestiarySaveAtom = Atom.make<BestiarySave | undefined>(undefined);

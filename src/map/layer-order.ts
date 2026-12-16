// Pins sit at z 20, leaving room underneath; fast-travel names sit one above them and objective
// markers over both, so a hub's name that goes under a quest mark never hides it.
// Kept apart from the layers so one can sit relative to another without importing it.
// The art's blurred mirrors past the region's edges: under the artwork (docs/ui.md section 6.6).
export const MIRROR_LAYER_Z = -1;
// Indoor plans: over the artwork, under the pins.
export const INDOOR_LAYER_Z = 10;
// The `overlay` property of the indoor plans' layer, which the GL layer draws (gl/plans.ts).
export const INDOOR_OVERLAY = "indoor";
export const PIN_LAYER_Z = 20;
export const FAST_TRAVEL_LABEL_LAYER_Z = PIN_LAYER_Z + 1;
export const OBJECTIVE_LAYER_Z = FAST_TRAVEL_LABEL_LAYER_Z + 1;
// The `overlay` property of the quest marks' layer, which the pointer handling finds it by.
export const OBJECTIVE_OVERLAY = "objectives";
// The hovered or selected place name, over the quest marks so it always reads.
export const HIGHLIGHT_LABEL_LAYER_Z = OBJECTIVE_LAYER_Z + 1;
export const PLACE_LABEL_LAYER_Z = PIN_LAYER_Z - 1;
// GL draws base pins, both kinds of names, then highlight pins, below the canvas overlays.
export const GL_PIN_LAYER_Z = PLACE_LABEL_LAYER_Z - 0.5;
// The `overlay` property of the pin layers.
export const PIN_OVERLAY = "pins";
// Highlight pins cover fast-travel names on GL. On the canvas path they sit below them.
export const HIGHLIGHT_PIN_LAYER_Z = PIN_LAYER_Z + 0.5;
// The pin layers stack in the filter panel's order, earlier under later, whatever order their data
// arrives in, on GL and on the canvas alike (docs/ui.md 7.2); one selected spot's pin on top.
const PIN_STACK = ["map", "containers", "herbs", "monsters", "monsterPick", "catalogPick"] as const;
export type PinStack = (typeof PIN_STACK)[number] | "highlight";
export const pinStackZ = (stack: PinStack): number =>
  stack === "highlight" ? HIGHLIGHT_PIN_LAYER_Z : PIN_LAYER_Z + PIN_STACK.indexOf(stack) / 100;
// The save's player marker over every pin; in the names' overlap group, so drawn after them (docs/ui.md 6.26).
export const PLAYER_LAYER_Z = HIGHLIGHT_PIN_LAYER_Z + 0.25;
// The overlap group of the place names and the player marker, which names give way to.
export const NAME_DECLUTTER = "place-names";

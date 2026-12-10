// Pins sit at z 20, leaving room underneath; fast-travel names sit one above them and objective
// markers over both, so a hub's name that goes under a quest mark never hides it.
// Kept apart from the layers so one can sit relative to another without importing it.
// Indoor plans: over the artwork, under the pins.
export const INDOOR_LAYER_Z = 10;
export const PIN_LAYER_Z = 20;
export const FAST_TRAVEL_LABEL_LAYER_Z = PIN_LAYER_Z + 1;
export const OBJECTIVE_LAYER_Z = FAST_TRAVEL_LABEL_LAYER_Z + 1;
export const PLACE_LABEL_LAYER_Z = PIN_LAYER_Z - 1;

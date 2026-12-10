// Pins sit at z 20, leaving room underneath; objective markers sit one above them and fast-travel
// names over both.
// Kept apart from the layers so one can sit relative to another without importing it.
export const FOOTPRINT_LAYER_Z = 10;
// Indoor plans: over the artwork, under the footprints and the pins.
export const INDOOR_LAYER_Z = FOOTPRINT_LAYER_Z - 1;
export const PIN_LAYER_Z = 20;
export const OBJECTIVE_LAYER_Z = PIN_LAYER_Z + 1;
export const FAST_TRAVEL_LABEL_LAYER_Z = OBJECTIVE_LAYER_Z + 1;
export const PLACE_LABEL_LAYER_Z = PIN_LAYER_Z - 1;

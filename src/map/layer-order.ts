// The stacking order of the map's vector layers, kept apart from the layers so that one can be
// placed relative to another without loading its module.

/** The pin layer. */
export const PIN_LAYER_Z = 20;
/** The quest objective markers, drawn over the pins. */
export const OBJECTIVE_LAYER_Z = PIN_LAYER_Z + 1;

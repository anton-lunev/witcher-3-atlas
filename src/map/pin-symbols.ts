// The scales at which the game places its pin symbols (docs/ui.md section 7.1). The extractor
// writes each symbol's pictures at these scales (tools/extract/art.ts); the map reads the scale
// only to place the count box of a one-type cluster.

/** The pin sprite's placement in MapPinIco (86,686 / 65,536) times `UNSELECTED_PIN_SCALE` 1.5, section 7.1. */
export const MAP_SCALE = (1.5 * 86686) / 65536;
/** The filter list renderer's placement of the pin sprite, section 7.1. */
export const LEGEND_SCALE = 117964 / 65536;

/** Twips per stage pixel. */
export const TWIPS_PER_PIXEL = 20;

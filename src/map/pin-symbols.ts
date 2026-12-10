// docs/ui.md section 7.1: the game's placements of the pin sprite on the map and in the legend.
export const MAP_SCALE = (1.5 * 86686) / 65536;
export const LEGEND_SCALE = 117964 / 65536;

export const TWIPS_PER_PIXEL = 20;

// docs/ui.md section 7.1: the selection glow's room round each sprite, in CSS px.
export const GLOW_ROOM = 8;

// docs/ui.md section 12: the single-type cluster's count box starts this far right of the anchor.
export const COUNT_BOX_OFFSET = 5;

// docs/ui.md section 7.2.
export const FOUND_OPACITY = 0.45;

export const disabledPinType = (pinType: string): string =>
  `${pinType.replace(/_[1-3]$/, "")}Disabled`;

// Device px from the anchor up to the count box's centre: where the symbol's resting box begins.
export const countBoxAbove = (viewBoxTop: number, pixelRatio: number): number =>
  Math.ceil((-viewBoxTop * MAP_SCALE * pixelRatio) / TWIPS_PER_PIXEL) +
  Math.ceil(GLOW_ROOM * pixelRatio);

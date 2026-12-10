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

// docs/ui.md section 12: the level badge of an indoor pin, smaller than the count box and at the
// symbol's lower right, so it is not read as a count; the arrow before the number points from the
// floor drawn to the pin's.
export const LEVEL_BOX_HEIGHT = 18;
export const LEVEL_TEXT = 15;
export const LEVEL_BOX_INSET = 3;
export const LEVEL_ARROW_WIDTH = 8;
export const LEVEL_ARROW_HEIGHT = 11;
export const LEVEL_ARROW_HEAD = 5;
export const LEVEL_ARROW_SHAFT = 2;
export const LEVEL_ARROW_GAP = 2;

// The arrow's outline in CSS px from its box's top left: a shaft and a head pointing down or up.
export function levelArrowPoints(down: boolean): ReadonlyArray<readonly [number, number]> {
  const middle = LEVEL_ARROW_WIDTH / 2;
  const shaft = LEVEL_ARROW_SHAFT / 2;
  const tip = down ? LEVEL_ARROW_HEIGHT : 0;
  const tail = down ? 0 : LEVEL_ARROW_HEIGHT;
  const neck = down ? LEVEL_ARROW_HEIGHT - LEVEL_ARROW_HEAD : LEVEL_ARROW_HEAD;
  return [
    [middle - shaft, tail],
    [middle + shaft, tail],
    [middle + shaft, neck],
    [LEVEL_ARROW_WIDTH, neck],
    [middle, tip],
    [0, neck],
    [middle - shaft, neck],
  ];
}

export const disabledPinType = (pinType: string): string =>
  `${pinType.replace(/_[1-3]$/, "")}Disabled`;

// Device px from the anchor up to the count box's centre: where the symbol's resting box begins.
export const countBoxAbove = (viewBoxTop: number, pixelRatio: number): number =>
  Math.ceil((-viewBoxTop * MAP_SCALE * pixelRatio) / TWIPS_PER_PIXEL) +
  Math.ceil(GLOW_ROOM * pixelRatio);

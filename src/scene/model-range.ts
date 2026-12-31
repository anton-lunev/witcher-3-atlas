export const shown = (tier: number, distance: number): boolean =>
  !((tier === 2 && distance > 235) || (tier === 1 && distance > 550));

export const shadowSpan = (distance: number, size: number): number =>
  Math.min(size * 1.1, Math.max(192, 2 ** Math.ceil(Math.log2(distance * 3.3))));

// A shadow window can be reused down to this camera distance.
export const closestShadow = (span: number): number => span / 6.6;

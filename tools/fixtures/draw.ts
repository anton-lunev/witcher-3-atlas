/**
 * An image of the atlas's own drawing: `width × height` pixels of `background` with each
 * rectangle of `shapes` filled, later ones on top. Rectangles are `[x, y, width, height]`
 * in pixels; colours are R, G, B, A. Keep edges on multiples of 4 for a block-compressed texture.
 */
export function drawRects(
  width: number,
  height: number,
  background: readonly [number, number, number, number],
  shapes: ReadonlyArray<{
    readonly rect: readonly [number, number, number, number];
    readonly colour: readonly [number, number, number, number];
  }>,
): Uint8Array {
  const rgba = new Uint8Array(width * height * 4);
  for (let index = 0; index < width * height; index++) rgba.set(background, index * 4);
  for (const { rect, colour } of shapes) {
    const [left, top, across, down] = rect;
    for (let y = top; y < top + down; y++) {
      for (let x = left; x < left + across; x++) rgba.set(colour, (y * width + x) * 4);
    }
  }
  return rgba;
}

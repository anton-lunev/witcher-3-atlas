// Pixel reads the GL tests share, comparing a map drawn by the GL layer with one drawn on canvas.
import type OlMap from "ol/Map";

// The map's canvases composed as the page shows them, read in the task that drew them, since
// a WebGL canvas without preserveDrawingBuffer is cleared once the page composites it.
export const mapPixels = (
  map: OlMap,
  target: HTMLElement,
  width: number,
  height = width,
): Uint8ClampedArray => {
  map.renderSync();
  const out = new OffscreenCanvas(width, height).getContext("2d")!;
  for (const canvas of target.querySelectorAll("canvas")) {
    if (canvas.width === 0) continue;
    out.drawImage(canvas, 0, 0, width, height);
  }
  return out.getImageData(0, 0, width, height).data;
};

/** The pixels whose colour or alpha differ by more than 24 in any channel. */
export const differing = (one: Uint8ClampedArray, other: Uint8ClampedArray): number => {
  let count = 0;
  for (let i = 0; i < one.length; i += 4) {
    const d = Math.max(
      Math.abs(one[i]! - other[i]!),
      Math.abs(one[i + 1]! - other[i + 1]!),
      Math.abs(one[i + 2]! - other[i + 2]!),
      Math.abs(one[i + 3]! - other[i + 3]!),
    );
    if (d > 24) count += 1;
  }
  return count;
};

/** The pixels with any alpha. */
export const inked = (data: Uint8ClampedArray): number => {
  let count = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i]! > 0) count += 1;
  return count;
};

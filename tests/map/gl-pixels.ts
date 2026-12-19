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

// The pixels with any alpha.
export const inked = (data: Uint8ClampedArray): number => {
  let count = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i]! > 0) count += 1;
  return count;
};

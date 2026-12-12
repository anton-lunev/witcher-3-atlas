// Camera fits reserve whole sides. Names and keyboard stops also avoid smaller controls.
export const MAP_COVER = "[data-map-cover]";
export const LABEL_COVER = "[data-label-cover]";
export const COVERS = `${MAP_COVER}, ${LABEL_COVER}`;

export interface MapCover {
  readonly element: Element;
  readonly rect: DOMRect;
}

export function coverBoxes(
  target: HTMLElement,
): ReadonlyArray<readonly [number, number, number, number]> {
  const box = target.getBoundingClientRect();
  return coversOver(target, COVERS).map(({ rect }) => [
    rect.left - box.left,
    rect.top - box.top,
    rect.right - box.left,
    rect.bottom - box.top,
  ]);
}

// The panels matching `selector` that lie over `target`, in client px. A map cover counts only
// while it floats: in the phone's sheet and side panel the same panels lie in the page's flow.
export function coversOver(target: Element, selector: string): ReadonlyArray<MapCover> {
  const box = target.getBoundingClientRect();
  return [...document.querySelectorAll(selector)].flatMap((element) => {
    const rect = element.getBoundingClientRect();
    const floats =
      !element.matches(MAP_COVER) ||
      ["absolute", "fixed"].includes(getComputedStyle(element).position);
    const over =
      floats &&
      rect.width > 0 &&
      rect.height > 0 &&
      rect.right > box.left &&
      rect.left < box.right &&
      rect.bottom > box.top &&
      rect.top < box.bottom;
    return over ? [{ element, rect }] : [];
  });
}

// Panels that float over the map name the side they cover; controls that only names keep clear of
// are marked apart (docs/ui.md, 6.17 and 7.6).
export const MAP_COVER = "[data-map-cover]";
export const LABEL_COVER = "[data-label-cover]";

export interface MapCover {
  readonly element: Element;
  readonly rect: DOMRect;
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

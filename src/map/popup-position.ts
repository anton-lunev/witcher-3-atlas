// docs/ui.md section 12.
const CARD_OFFSET = 20;
type Popup = "cluster" | "tooltip";
type Size = { readonly width: number; readonly height: number };

export function cardPosition(
  point: { readonly x: number; readonly y: number },
  card: Size,
  area: Size,
  kind: Popup = "cluster",
): { readonly left: number; readonly top: number } {
  const right = point.x + CARD_OFFSET;
  const left = right + card.width > area.width ? point.x - CARD_OFFSET - card.width : right;
  const offset = kind === "tooltip" ? card.height / 2 : CARD_OFFSET;
  const top = Math.min(point.y - offset, area.height - card.height);
  return { left: Math.round(Math.max(left, 0)), top: Math.round(Math.max(top, 0)) };
}

export function positionPopup(element: HTMLElement | null, x: number, y: number, kind: Popup) {
  const area = element?.offsetParent;
  if (element === null || !(area instanceof HTMLElement)) return;
  const place = () => {
    const size =
      kind === "tooltip"
        ? element.getBoundingClientRect()
        : { width: element.offsetWidth, height: element.offsetHeight };
    const { left, top } = cardPosition(
      { x, y },
      size,
      { width: area.clientWidth, height: area.clientHeight },
      kind,
    );
    element.style.left = `${left}px`;
    element.style.top = `${top}px`;
  };
  place();
  const resized = new ResizeObserver(place);
  resized.observe(element);
  if (kind === "tooltip") resized.observe(area);
  return () => resized.disconnect();
}

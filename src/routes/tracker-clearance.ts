import { useEffect } from "react";

// A place card and the quest tracker both reach for the top right of a short window. Where their
// columns meet, the card is told where the tracker ends and its max-height keeps below it
// (docs/ui.md section 6.13). The tracker scrolls only when it runs out of room above the corner.
export const TRACKER_BOTTOM = "--tracker-bottom";

export function useTrackerClearance(tracker: HTMLElement | null, card: HTMLElement | null): void {
  useEffect(() => {
    if (card === null) return;
    const measure = () => {
      const rows = tracker === null ? [] : [...tracker.children];
      const boxes = rows.map((row) => row.getBoundingClientRect());
      const own = card.getBoundingClientRect();
      const left = Math.min(...boxes.map((box) => box.left));
      const right = Math.max(...boxes.map((box) => box.right));
      const shared = boxes.length > 0 && own.right > left && own.left < right;
      if (shared) {
        card.style.setProperty(TRACKER_BOTTOM, `${Math.max(...boxes.map((box) => box.bottom))}px`);
      } else card.style.removeProperty(TRACKER_BOTTOM);
    };
    // The card's height follows this value, so only its width and place may decide the overlap.
    const observer = new ResizeObserver(measure);
    observer.observe(card);
    observer.observe(document.documentElement);
    if (tracker !== null) observer.observe(tracker);
    measure();
    return () => {
      observer.disconnect();
      card.style.removeProperty(TRACKER_BOTTOM);
    };
  }, [tracker, card]);
}

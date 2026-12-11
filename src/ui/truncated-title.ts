import { useState } from "react";

// A native tooltip only while the text is cut, so an uncut label repeats nothing to a screen reader.
export function useTruncatedTitle(text: string): {
  readonly ref: (node: HTMLElement | null) => (() => void) | undefined;
  readonly title: string | undefined;
} {
  const [cut, setCut] = useState(false);
  // A new text re-attaches the ref, and `observe` measures once at once.
  const ref = (node: HTMLElement | null) => {
    if (node === null || text === "") return undefined;
    const observer = new ResizeObserver(() => setCut(node.scrollWidth > node.clientWidth));
    observer.observe(node);
    return () => observer.disconnect();
  };
  return { ref, title: cut ? text : undefined };
}

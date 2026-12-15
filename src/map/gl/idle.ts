// Cooperative deadline checked between batches (docs/performance.md, GL renderer).
export const SLICE_MS = 8;

// Browsers without requestIdleCallback get one short batch after a timer instead.
export function whenIdle(run: (left: () => number) => void): () => void {
  if (typeof requestIdleCallback === "function") {
    const id = requestIdleCallback((deadline) => {
      const start = performance.now();
      run(() => Math.min(deadline.timeRemaining(), SLICE_MS - (performance.now() - start)));
    });
    return () => cancelIdleCallback(id);
  }
  const id = setTimeout(() => {
    const start = performance.now();
    run(() => SLICE_MS - (performance.now() - start));
  }, 16);
  return () => clearTimeout(id);
}

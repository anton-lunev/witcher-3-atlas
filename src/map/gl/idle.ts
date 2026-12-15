// docs/performance.md, GL renderer: no slice of work ahead runs longer than this.
export const SLICE_MS = 8;

// Calls `run` in the browser's idle time with the ms it may use, at most SLICE_MS. Safari has no
// requestIdleCallback, so there a short timeout after the frame stands in for it. Returns a cancel.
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

interface Connection {
  readonly saveData?: boolean;
  readonly effectiveType?: string;
  readonly downlink?: number;
}

export function canPrefetch(
  network: Pick<Navigator, "onLine"> & { readonly connection?: Connection } = navigator,
): boolean {
  const { connection } = network;
  return (
    network.onLine &&
    !connection?.saveData &&
    (connection?.effectiveType === undefined || connection.effectiveType === "4g") &&
    (connection?.downlink === undefined || connection.downlink > 2)
  );
}

// One pending destination. Shared imports and atom reads already in flight also serve real visits.
let pending: { target: Element; timer: number } | undefined;
let nextStart = 0;

export function cancelIntent(): void {
  if (!pending) return;
  window.clearTimeout(pending.timer);
  document.removeEventListener("scroll", cancelIntent, true);
  pending = undefined;
}

export function queueIntent(target: Element, prepare: () => void): void {
  cancelIntent();
  if (!canPrefetch()) return;
  // docs/ui.md section 8.
  const timer = window.setTimeout(
    () => {
      cancelIntent();
      if (!target.isConnected || !canPrefetch()) return;
      nextStart = performance.now() + 500;
      prepare();
    },
    Math.max(100, nextStart - performance.now()),
  );
  pending = { target, timer };
  document.addEventListener("scroll", cancelIntent, { capture: true, passive: true });
}

export function onIntent(prepare: () => void) {
  const schedule = ({ currentTarget }: { currentTarget: Element }) => {
    queueIntent(currentTarget, prepare);
  };
  const leave = ({ currentTarget }: { currentTarget: Element }) => {
    if (pending?.target === currentTarget) cancelIntent();
  };
  // Scrolling can fire mouseenter under a stationary pointer. A touch is a tap only at click.
  return {
    onMouseMove: schedule,
    onMouseLeave: leave,
    onFocus: schedule,
    onBlur: leave,
    onClickCapture: () => {
      cancelIntent();
      if (canPrefetch()) prepare();
    },
  };
}

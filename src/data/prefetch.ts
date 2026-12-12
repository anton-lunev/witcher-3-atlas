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

export function onIntent(prepare: () => void) {
  const start = () => {
    if (canPrefetch()) prepare();
  };
  return { onMouseEnter: start, onFocus: start, onTouchStart: start };
}

// Anything with an id and a world position: a pin, or a quest's start.
export interface Stop {
  readonly id: string;
  readonly position: { readonly x: number; readonly y: number };
}

export function nearestPinOrder<T extends Stop>(
  pins: ReadonlyArray<T>,
  [startX = 0, startY = 0]: ReadonlyArray<number>,
): ReadonlyArray<T> {
  const remaining = new Set(pins);
  const order: Array<T> = [];
  let x = startX;
  let y = startY;
  while (remaining.size > 0) {
    let nearest: T | undefined;
    let best = Infinity;
    for (const pin of remaining) {
      const distance = (pin.position.x - x) ** 2 + (pin.position.y - y) ** 2;
      if (nearest === undefined || distance < best || (distance === best && pin.id < nearest.id)) {
        nearest = pin;
        best = distance;
      }
    }
    if (nearest === undefined) break;
    remaining.delete(nearest);
    order.push(nearest);
    ({ x, y } = nearest.position);
  }
  return order;
}

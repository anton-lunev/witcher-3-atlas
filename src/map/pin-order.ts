import type { Feature } from "../data/schema.ts";

export function nearestPinOrder(
  pins: ReadonlyArray<Feature>,
  [startX = 0, startY = 0]: ReadonlyArray<number>,
): ReadonlyArray<Feature> {
  const remaining = new Set(pins);
  const order: Array<Feature> = [];
  let x = startX;
  let y = startY;
  while (remaining.size > 0) {
    let nearest: Feature | undefined;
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

const side = 2049;
const reach = 56;

// The last row and column hold the height limit, which would stand as a wall around the region.
export function repairEdges(h) {
  const last = side - 1;
  for (let i = 0; i < side; i++)
    for (const k of [last - 1, last]) h[i * side + k] = h[i * side + last - 2];
  for (let i = 0; i < side; i++)
    for (const k of [last - 1, last]) h[k * side + i] = h[(last - 2) * side + i];
}

// The world is a mosaic of pasted height maps. Straight cliffs run along some joins, far from every
// place the player can reach. Each side is bent to meet the other, by less the farther from the join.
export function feather(h) {
  for (const [across, along] of [
    [1, side],
    [side, 1],
  ])
    for (let k = 3; k < side - 4; k++)
      for (const [from, to] of joins(h, k * across, across, along))
        bend(h, k * across, across, along, k, from, to);
}

function joins(h, start, across, along) {
  const found = [];
  let first = -1,
    last = -1;
  const close = () => {
    if (first >= 0 && last - first > 40) found.push([first, last]);
    first = -1;
  };
  for (let i = 0; i < side; i++) {
    const p = start + i * along;
    const step = Math.abs(h[p + across] - h[p]);
    const around = Math.abs(h[p] - h[p - across]) + Math.abs(h[p + 2 * across] - h[p + across]);
    if (step <= 6 || step <= 1.6 * around) continue;
    if (i - last > 12) close();
    if (first < 0) first = i;
    last = i;
  }
  close();
  return found;
}

function bend(h, start, across, along, k, from, to) {
  const a = Math.max(0, from - reach),
    b = Math.min(side - 1, to + reach);
  // Fade out past both ends of the join.
  const steps = Float64Array.from({ length: b - a + 1 }, (_, n) => {
    const i = a + n,
      p = start + i * along;
    const past = Math.max(0, from - i, i - to) / reach;
    return (h[p + across] - h[p]) * (1 - past);
  });
  const sums = new Float64Array(steps.length + 1);
  for (const [n, v] of steps.entries()) sums[n + 1] = sums[n] + v;
  for (let d = 0; d < reach; d++) {
    const t = 1 - d / reach;
    const weight = 0.5 * t * t * (3 - 2 * t);
    // Average over a wider stretch farther out, so ridges at the join do not smear into streaks.
    const spread = Math.ceil(d / 2);
    for (let n = 0; n < steps.length; n++) {
      const u = Math.max(0, n - spread),
        v = Math.min(steps.length, n + spread + 1);
      const shift = ((sums[v] - sums[u]) / (v - u)) * weight;
      const p = start + (a + n) * along;
      if (k - d >= 0) h[p - d * across] += shift;
      if (k + 1 + d < side) h[p + (1 + d) * across] -= shift;
    }
  }
}

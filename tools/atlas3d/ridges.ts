// A 4×4 patch costs 50 bytes of heights and 4 for its cell. Bound the extra data per region.
export function refineRelief(
  mask: Uint8Array,
  heights: Float32Array,
  split: number,
  budget = 14000,
): void {
  const size = Math.sqrt(mask.length);
  const side = size * split + 1;
  if (!Number.isInteger(size) || heights.length !== side ** 2) throw Error("Invalid relief grid");

  // Prefer visible relief close to mapped objects over distant backdrop mountains.
  const distance = Uint16Array.from(mask, (value) => (value ? 0 : size * 2));
  for (let i = 0; i < mask.length; i++) {
    if (i % size) distance[i] = Math.min(distance[i]!, distance[i - 1]! + 1);
    if (i >= size) distance[i] = Math.min(distance[i]!, distance[i - size]! + 1);
  }
  const candidates: number[] = [];
  const score = new Float32Array(mask.length);
  for (let i = mask.length - 1; i >= 0; i--) {
    if (mask[i]) continue;
    if ((i + 1) % size) distance[i] = Math.min(distance[i]!, distance[i + 1]! + 1);
    if (i + size < mask.length) distance[i] = Math.min(distance[i]!, distance[i + size]! + 1);
    const start = (Math.floor(i / size) * side + (i % size)) * split;
    const sw = heights[start]!;
    const se = heights[start + split]!;
    const nw = heights[start + side * split]!;
    const ne = heights[start + (side + 1) * split]!;
    let error = 0;
    let peak = -Infinity;
    let low = Infinity;
    for (let y = 0; y <= split; y++)
      for (let x = 0; x <= split; x++) {
        // Match the runtime's southwest-to-northeast diagonal, including shared edges.
        const actual = heights[start + y * side + x]!;
        const coarse =
          (sw * (split - Math.max(x, y)) +
            Math.abs(x - y) * (x > y ? se : nw) +
            ne * Math.min(x, y)) /
          split;
        peak = Math.max(peak, actual);
        low = Math.min(low, actual);
        error = Math.max(error, Math.abs(actual - coarse));
      }
    // A few map borders jump to the world's height limit, outside signed centimetre offsets.
    if (peak <= 0 || error < 0.75 || peak - sw > 327 || sw - low > 327) continue;
    score[i] = error / (1 + distance[i]! / 16);
    candidates.push(i);
  }
  candidates.sort((a, b) => score[b]! - score[a]!);
  for (const cell of candidates.slice(0, budget)) mask[cell] = 1;
}

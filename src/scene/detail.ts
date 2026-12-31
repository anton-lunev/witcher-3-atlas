// Reuse one scratch table while building the levels of a region. Each vertex can occupy one slot.
let slots = new Uint32Array();
let keys = new Float64Array();
let mapped = new Uint16Array();
let textured = new Uint16Array();

// Index-only levels share the original vertex buffer, materials and full-resolution texture sheets.
export function distantIndices(
  vertices: Int16Array,
  indices: Uint16Array,
  step: number,
): Uint16Array {
  const count = vertices.length / 6;
  const capacity = 1 << Math.ceil(Math.log2(Math.max(2, count * 2)));
  if (capacity > slots.length) {
    slots = new Uint32Array(capacity);
    keys = new Float64Array(capacity / 2);
    mapped = new Uint16Array(capacity / 2);
    textured = new Uint16Array(capacity / 2);
  } else slots.fill(0, 0, capacity);
  const mask = capacity - 1;
  for (let i = 0; i < count; i++) {
    const at = i * 6;
    const x = Math.round(vertices[at]! / step),
      y = Math.round(vertices[at + 1]! / step),
      z = Math.round(vertices[at + 2]! / step);
    const material = vertices[at + 5]!;
    const key = (x * 65536 + y) * 65536 + z;
    keys[i] = key;
    // Linear probing with the exact cell key keeps adjacent materials and UV seams distinct.
    let slot =
      (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791) ^ material) & mask;
    while (slots[slot]) {
      const other = slots[slot]! - 1;
      if (keys[other] === key && vertices[other * 6 + 5] === material) break;
      slot = (slot + 1) & mask;
    }
    if (!slots[slot]) slots[slot] = i + 1;
    mapped[i] = slots[slot]! - 1;
    // Coincident corners often have different UVs on the two sides of a roof ridge.
    const from = mapped[i]! * 6;
    textured[i] =
      vertices[from] === vertices[at] &&
      vertices[from + 1] === vertices[at + 1] &&
      vertices[from + 2] === vertices[at + 2]
        ? i
        : mapped[i]!;
  }
  const out = new Uint16Array(indices.length);
  let n = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = mapped[indices[i]!]!,
      b = mapped[indices[i + 1]!]!,
      c = mapped[indices[i + 2]!]!;
    if (a === b || b === c || c === a) continue;
    out[n++] = textured[indices[i]!]!;
    out[n++] = textured[indices[i + 1]!]!;
    out[n++] = textured[indices[i + 2]!]!;
  }
  return out.subarray(0, n);
}

let faces = new Float64Array();

// The two-sided pass only needs the first copy of a collapsed face, in its original order.
function uniqueFaces(indices: Uint16Array): Uint16Array {
  const capacity = 1 << Math.ceil(Math.log2((indices.length / 3) * 2));
  if (faces.length < capacity) faces = new Float64Array(capacity);
  else faces.fill(0, 0, capacity);
  const mask = capacity - 1;
  let used = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i]!,
      b = indices[i + 1]!,
      c = indices[i + 2]!;
    const low = Math.min(a, b, c),
      high = Math.max(a, b, c),
      mid = a + b + c - low - high;
    // Three distinct 16-bit indices fit exactly in a number and never encode the empty slot.
    const key = (low * 65536 + mid) * 65536 + high;
    let slot =
      (Math.imul(low, 73856093) ^ Math.imul(mid, 19349663) ^ Math.imul(high, 83492791)) & mask;
    while (faces[slot] && faces[slot] !== key) slot = (slot + 1) & mask;
    if (faces[slot]) continue;
    faces[slot] = key;
    indices[used++] = a;
    indices[used++] = b;
    indices[used++] = c;
  }
  return indices.subarray(0, used);
}

interface Detail {
  readonly step: number;
  readonly count: number;
  readonly offset: number;
}

export function meshLevels(
  vertices: Int16Array,
  indices: Uint16Array,
  wet: number,
  enabled: boolean,
) {
  const levels: Array<Detail> = [{ step: 0, count: indices.length - wet, offset: 2 * wet }];
  if (!enabled || wet > 0 || indices.length < 180) return { indices, levels };
  const parts = [indices];
  let total = indices.length;
  let previous = total;
  for (const step of [12, 20, 28, 36, 46, 60, 80, 115, 170]) {
    const raw = distantIndices(vertices, indices, step);
    if (raw.length < 12 || raw.length >= previous * 0.85) continue;
    // Keep the same zoom thresholds regardless of how many duplicate faces collapse.
    previous = raw.length;
    const reduced = uniqueFaces(raw);
    levels.push({ step, count: reduced.length, offset: 2 * total });
    total += reduced.length;
    parts.push(reduced);
  }
  if (parts.length === 1) return { indices, levels };
  const joined = new Uint16Array(total);
  let start = 0;
  for (const part of parts) {
    joined.set(part, start);
    start += part.length;
  }
  return { indices: joined, levels };
}

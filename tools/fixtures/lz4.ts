// An LZ4 block writer for fixtures: it encodes the operations it is given and searches for nothing,
// so a test places every literal run and match by hand.
export type Lz4Op =
  | { readonly _tag: "Literals"; readonly bytes: Uint8Array }
  | { readonly _tag: "Match"; readonly offset: number; readonly length: number };

export const literals = (bytes: Uint8Array | ReadonlyArray<number>): Lz4Op => ({
  _tag: "Literals",
  bytes: Uint8Array.from(bytes),
});

export const match = (offset: number, length: number): Lz4Op => ({ _tag: "Match", offset, length });

// A length nibble of 15 continues in bytes of 255 and ends with a byte under 255.
function pushLength(out: Array<number>, extra: number): void {
  let rest = extra;
  while (rest >= 255) {
    out.push(255);
    rest -= 255;
  }
  out.push(rest);
}

function pushSequence(
  out: Array<number>,
  run: ReadonlyArray<number>,
  copy: Lz4Op | undefined,
): void {
  const matchLength = copy?._tag === "Match" ? copy.length - 4 : 0;
  out.push((Math.min(run.length, 15) << 4) | Math.min(matchLength, 15));
  if (run.length >= 15) pushLength(out, run.length - 15);
  for (const byte of run) out.push(byte);
  if (copy?._tag !== "Match") return;
  out.push(copy.offset & 0xff, copy.offset >>> 8);
  if (matchLength >= 15) pushLength(out, matchLength - 15);
}

// Literal runs next to each other join into one; a match closes a sequence, and literals after
// the last match end the block as a sequence of their own.
export function encodeLz4(ops: ReadonlyArray<Lz4Op>): Uint8Array {
  const out: Array<number> = [];
  let run: Array<number> = [];
  let pending = false;
  for (const op of ops) {
    if (op._tag === "Literals") {
      for (const byte of op.bytes) run.push(byte);
      pending = true;
      continue;
    }
    if (op.length < 4 || op.offset < 0 || op.offset > 0xffff) {
      throw new Error(`an LZ4 match needs a length of 4 or more and an offset under 65,536`);
    }
    pushSequence(out, run, op);
    run = [];
    pending = false;
  }
  if (pending || out.length === 0) pushSequence(out, run, undefined);
  return Uint8Array.from(out);
}

// What `ops` decode to, written byte by byte from the LZ4 description.
export function expandLz4(ops: ReadonlyArray<Lz4Op>): Uint8Array {
  const out: Array<number> = [];
  for (const op of ops) {
    if (op._tag === "Literals") {
      for (const byte of op.bytes) out.push(byte);
      continue;
    }
    for (let index = 0; index < op.length; index++) out.push(out[out.length - op.offset] ?? 0);
  }
  return Uint8Array.from(out);
}

// Fixture saves pad their bodies with runs of one byte: each run of 16 or more becomes one literal
// and a match at offset 1, so a two-chunk save stays a few kilobytes.
export function compressLz4(bytes: Uint8Array): Uint8Array {
  const ops: Array<Lz4Op> = [];
  let start = 0;
  let at = 0;
  while (at < bytes.length) {
    let end = at + 1;
    while (end < bytes.length && bytes[end] === bytes[at]) end++;
    if (end - at >= 16) {
      ops.push(literals(bytes.subarray(start, at + 1)), match(1, end - at - 1));
      start = end;
    }
    at = end;
  }
  if (start < bytes.length || ops.length === 0) ops.push(literals(bytes.subarray(start)));
  return encodeLz4(ops);
}
